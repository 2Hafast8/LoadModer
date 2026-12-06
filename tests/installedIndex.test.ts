import {describe, it, expect, beforeEach, afterEach, vi} from "vitest";
import path from "node:path";
import os from "node:os";
import {createWriteStream} from "node:fs";
import {mkdtemp, rm, mkdir, writeFile, readFile} from "node:fs/promises";
import {ZipArchive} from "archiver";
import {InstalledAssetsIndex} from "../src/core/instance/installedIndex.js";
import {DependencyGraph} from "../src/core/dependency/graph.js";
import {extractModrinthIdsFromUrl, registerMrpackFilesToGraph} from "../src/core/modpack/mrpackMetadata.js";
import {modrinthClient} from "../src/api/client.js";
import {hashFile} from "../src/utils/crypto.js";
import type {SavedInstanceConfig} from "../src/types/instance.js";

async function createZipFile(destPath: string, entries: Record<string, string>): Promise<void> {
  const out = createWriteStream(destPath);
  const archive = new ZipArchive({zlib: {level: 1}});
  const done = new Promise<void>((resolve, reject) => {
    out.on("close", () => resolve());
    out.on("error", reject);
    archive.on("error", reject);
  });
  archive.pipe(out);
  for (const [name, content] of Object.entries(entries)) {
    archive.append(content, {name});
  }
  await archive.finalize();
  await done;
}

describe("InstalledAssetsIndex", () => {
  let tmpDir: string;
  let modsDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "lm-inst-idx-test-"));
    modsDir = path.join(tmpDir, "mods");
    await mkdir(modsDir, {recursive: true});
  });

  afterEach(async () => {
    await rm(tmpDir, {recursive: true, force: true});
  });

  it("mengembalikan index kosong jika instance undefined atau tanpa modsDir", async () => {
    const idx = await InstalledAssetsIndex.load(undefined);
    expect(idx.isInstalled("sodium")).toBe(false);
    expect(idx.getStatus("sodium")).toBeUndefined();
  });

  it("mendeteksi mod dari loadmoder.lock.json via slug dan project ID", async () => {
    const lockfilePath = path.join(tmpDir, "loadmoder.lock.json");
    const lockData = {
      $schema: "https://loadmoder.dev/schema/v1/lock.json",
      version: 1,
      gameVersion: "1.20.1",
      loader: "fabric",
      updatedAt: new Date().toISOString(),
      mods: {
        sodium: {
          projectId: "AANobbMI",
          versionId: "v1",
          versionNumber: "0.5.8",
          filename: "sodium-fabric-0.5.8.jar",
          sha512: "abc",
          dependencies: [],
          dependedBy: [],
          isRoot: true,
          installedAt: new Date().toISOString(),
        },
      },
      resourcepacks: {
        "faithful-32x": {
          filename: "faithful.zip",
          sha512: "hash-faithful",
          installedAt: new Date().toISOString(),
        },
      },
      shaderpacks: {
        complementary: {
          filename: "complementary.zip",
          sha512: "hash-comp",
          installedAt: new Date().toISOString(),
        },
      },
    };

    await writeFile(lockfilePath, JSON.stringify(lockData), "utf8");

    const instance: SavedInstanceConfig = {
      name: "Test Inst",
      launcher: "Vanilla",
      rootDir: tmpDir,
      modsDir,
    };

    const idx = await InstalledAssetsIndex.load(instance);

    // Cek slug
    expect(idx.isInstalled("sodium")).toBe(true);
    expect(idx.getStatus("sodium")?.version).toBe("0.5.8");
    expect(idx.getStatus("sodium")?.assetType).toBe("mod");

    // Cek project ID
    expect(idx.isInstalled("AANobbMI")).toBe(true);
    expect(idx.getStatus("AANobbMI")?.isInstalled).toBe(true);

    // Cek resourcepack & shaderpack
    expect(idx.isInstalled("faithful-32x")).toBe(true);
    expect(idx.isInstalled("complementary")).toBe(true);

    // Cek yang belum terpasang
    expect(idx.isInstalled("iris")).toBe(false);
  });

  it("mendeteksi berkas .jar dan .jar.disabled langsung dari disk", async () => {
    await writeFile(path.join(modsDir, "lithium-fabric-0.11.2.jar"), "dummy");
    await writeFile(path.join(modsDir, "ferritecore-fabric.jar.disabled"), "dummy");

    const instance: SavedInstanceConfig = {
      name: "Test Disk",
      launcher: "Custom",
      rootDir: tmpDir,
      modsDir,
    };

    const idx = await InstalledAssetsIndex.load(instance);

    expect(idx.isInstalled("lithium")).toBe(true);
    expect(idx.getStatus("lithium")?.isDisabled).toBe(false);

    expect(idx.isInstalled("ferritecore")).toBe(true);
    expect(idx.getStatus("ferritecore")?.isDisabled).toBe(true);
  });

  it("mendeteksi slug multi-part dari nama berkas disk (misal fabric-api)", async () => {
    await writeFile(path.join(modsDir, "fabric-api-0.92.2+1.20.1.jar"), "dummy");

    const instance: SavedInstanceConfig = {
      name: "Test Multipart",
      launcher: "Custom",
      rootDir: tmpDir,
      modsDir,
    };

    const idx = await InstalledAssetsIndex.load(instance);

    expect(idx.isInstalled("fabric-api")).toBe(true);
    expect(idx.isInstalled("fabric-api-0.92.2+1.20.1")).toBe(true);
    expect(idx.getStatus("fabric-api")?.isInstalled).toBe(true);
  });

  it("menandai isDisabled = true jika berkas lockfile memiliki ekstensi .disabled pada disk", async () => {
    const lockfilePath = path.join(tmpDir, "loadmoder.lock.json");
    const lockData = {
      $schema: "https://loadmoder.dev/schema/v1/lock.json",
      version: 1,
      gameVersion: "1.20.1",
      loader: "fabric",
      updatedAt: new Date().toISOString(),
      mods: {
        sodium: {
          projectId: "AANobbMI",
          versionId: "v1",
          versionNumber: "0.5.8",
          filename: "sodium-fabric-0.5.8.jar",
          sha512: "abc",
          dependencies: [],
          dependedBy: [],
          isRoot: true,
          installedAt: new Date().toISOString(),
        },
      },
    };

    await writeFile(lockfilePath, JSON.stringify(lockData), "utf8");
    // Buat file sodium dengan suffix .disabled di disk
    await writeFile(path.join(modsDir, "sodium-fabric-0.5.8.jar.disabled"), "dummy");

    const instance: SavedInstanceConfig = {
      name: "Test Lockfile Disabled",
      launcher: "Vanilla",
      rootDir: tmpDir,
      modsDir,
    };

    const idx = await InstalledAssetsIndex.load(instance);

    expect(idx.isInstalled("sodium")).toBe(true);
    expect(idx.getStatus("sodium")?.isDisabled).toBe(true);
    expect(idx.getStatus("sodium")?.filename).toBe("sodium-fabric-0.5.8.jar.disabled");
  });

  it("membaca lockfile dan packs dari containerDir pada mode modpack, bukan rootDir", async () => {
    const containerDir = path.join(tmpDir, "versions", "mypack(fabric-1.20.1)");
    const containerMods = path.join(containerDir, "mods");
    const containerShaders = path.join(containerDir, "shaderpacks");
    await mkdir(containerMods, {recursive: true});
    await mkdir(containerShaders, {recursive: true});

    await writeFile(
      path.join(containerDir, "loadmoder.lock.json"),
      JSON.stringify({
        version: 1,
        gameVersion: "1.20.1",
        loader: "fabric",
        updatedAt: new Date().toISOString(),
        mods: {
          iris: {
            projectId: "YL57xq9U",
            versionId: "iris-old-ver",
            versionNumber: "1.6.11",
            filename: "iris-mc1.20.1-1.6.11.jar",
            sha512: "h1",
            isRoot: true,
            dependencies: [],
            dependedBy: [],
            installedAt: new Date().toISOString(),
          },
        },
      }),
      "utf8",
    );
    await writeFile(path.join(containerMods, "iris-mc1.20.1-1.6.11.jar"), "dummy");
    await writeFile(path.join(containerShaders, "bsl-shaders.zip.disabled"), "dummy");

    const instance: SavedInstanceConfig = {
      name: "TLauncher Modpack",
      launcher: "TLauncher",
      rootDir: tmpDir,
      modsDir: containerMods,
      mode: "modpack",
      activeContainer: "mypack(fabric-1.20.1)",
    };

    const idx = await InstalledAssetsIndex.load(instance);
    expect(idx.isInstalled("YL57xq9U")).toBe(true);
    expect(idx.isInstalled("iris")).toBe(true);
    expect(idx.getStatus("iris")?.version).toBe("1.6.11");
    expect(idx.getStatus("iris")?.versionId).toBe("iris-old-ver");
    expect(idx.isInstalled("bsl-shaders")).toBe(true);
    expect(idx.getStatus("bsl-shaders")?.isDisabled).toBe(true);
    expect(idx.getSummary().versionIdMap["iris"]).toBe("iris-old-ver");
  });

  it("membaca metadata internal .jar (fabric.mod.json & mods.toml) untuk nama file non-standar", async () => {
    const fabricJar = path.join(modsDir, "custom-old-build.JAR");
    await createZipFile(fabricJar, {
      "fabric.mod.json": JSON.stringify({
        id: "entity_texture_features",
        name: "Entity Texture Features",
        version: "4.6.0",
      }),
    });

    const forgeJar = path.join(modsDir, "legacy-forge-pack.jar");
    await createZipFile(forgeJar, {
      "META-INF/mods.toml": [
        "[[mods]]",
        'modId="yet_another_config_lib_v3"',
        'version="${file.jarVersion}"',
        'displayName="YetAnotherConfigLib"',
      ].join("\n"),
      "META-INF/MANIFEST.MF": "Implementation-Version: 3.1.1+1.20.1\n",
    });

    const instance: SavedInstanceConfig = {
      name: "Test Jar Meta",
      launcher: "Custom",
      rootDir: tmpDir,
      modsDir,
    };

    const idx = await InstalledAssetsIndex.load(instance);
    expect(idx.isInstalled("entity-texture-features")).toBe(true);
    expect(idx.getStatus("entity-texture-features")?.version).toBe("4.6.0");
    expect(idx.isInstalled("yetanotherconfiglib")).toBe(true);
    expect(idx.getStatus("yetanotherconfiglib")?.version).toBe("3.1.1+1.20.1");
  });

  it("menyelesaikan mod versi lama via SHA-1 hash lookup dan menyimpannya ke cache lokal", async () => {
    const oldJar = path.join(modsDir, "renamed-legacy-mod-v0.5.3.jar");
    await writeFile(oldJar, "unique-binary-payload-v0.5.3");
    const sha1 = await hashFile(oldJar, "sha1");

    const hashSpy = vi.spyOn(modrinthClient, "getVersionsByHashes").mockResolvedValue({
      [sha1]: {
        id: "ver_old_053",
        project_id: "AANobbMI",
        version_number: "0.5.3",
        files: [],
        dependencies: [],
        game_versions: ["1.20.1"],
        loaders: ["fabric"],
        version_type: "release",
        author_id: "u1",
        featured: false,
        name: "Sodium 0.5.3",
        date_published: "2024-01-01T00:00:00Z",
        downloads: 100,
      },
    });
    const projSpy = vi.spyOn(modrinthClient, "getProjects").mockResolvedValue([
      {
        id: "AANobbMI",
        slug: "sodium",
        project_type: "mod",
        title: "Sodium",
        description: "Renderer",
        categories: [],
        downloads: 1000,
        followers: 100,
        versions: [],
      },
    ]);

    const instance: SavedInstanceConfig = {
      name: "Test Hash",
      launcher: "Vanilla",
      rootDir: tmpDir,
      modsDir,
    };

    try {
      const idx1 = await InstalledAssetsIndex.load(instance, {resolveRemoteHashes: true});
      expect(idx1.isInstalled("AANobbMI")).toBe(true);
      expect(idx1.isInstalled("sodium")).toBe(true);
      expect(idx1.getStatus("sodium")?.version).toBe("0.5.3");
      expect(idx1.getStatus("sodium")?.versionId).toBe("ver_old_053");
      expect(idx1.getSummary().versionIdMap["sodium"]).toBe("ver_old_053");
      expect(hashSpy).toHaveBeenCalledTimes(1);
      expect(projSpy).toHaveBeenCalledTimes(1);

      const cacheRaw = await readFile(path.join(tmpDir, ".loadmoder", "asset-hash-cache.json"), "utf8");
      expect(cacheRaw).toContain("AANobbMI");

      // Second load with unchanged file must use local cache without calling API again
      const idx2 = await InstalledAssetsIndex.load(instance, {resolveRemoteHashes: true});
      expect(idx2.isInstalled("sodium")).toBe(true);
      expect(idx2.isInstalled("AANobbMI")).toBe(true);
      expect(hashSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("mengekstrak projectId dan versionId asli dari URL CDN Modrinth saat registrasi .mrpack", async () => {
    const ids = extractModrinthIdsFromUrl(
      "https://cdn.modrinth.com/data/AANobbMI/versions/rAfhHfow/sodium-fabric-0.5.8.jar",
    );
    expect(ids).toEqual({projectId: "AANobbMI", versionId: "rAfhHfow"});

    const graph = new DependencyGraph(tmpDir, "1.20.1", "fabric");
    registerMrpackFilesToGraph(graph, {
      formatVersion: 1,
      game: "minecraft",
      versionId: "1.0.0",
      name: "Test Pack",
      dependencies: {minecraft: "1.20.1"},
      files: [
        {
          path: "mods/sodium-fabric-0.5.8.jar",
          hashes: {sha1: "abc", sha512: "def"},
          downloads: [
            "https://cdn.modrinth.com/data/AANobbMI/versions/rAfhHfow/sodium-fabric-0.5.8.jar",
          ],
          fileSize: 1234,
        },
      ],
    });

    const mod = graph.findMod("AANobbMI");
    expect(mod?.entry.projectId).toBe("AANobbMI");
    expect(mod?.entry.versionId).toBe("rAfhHfow");
  });
});
