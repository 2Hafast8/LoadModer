import { describe, it, expect, beforeEach, afterEach } from "vitest";
import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, rm, writeFile, access } from "node:fs/promises";
import { scanModFiles, resolveModPathSafe } from "../src/core/instance/modScanner.js";
import { toggleModFile } from "../src/core/instance/modToggle.js";
import { InstalledAssetsIndex } from "../src/core/instance/installedIndex.js";
import type { SavedInstanceConfig } from "../src/types/instance.js";

describe("Mod Subfolder Scanner & Safe Path Resolution", () => {
  let tmpDir: string;
  let modsDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "lm-mod-scan-"));
    modsDir = path.join(tmpDir, "mods");
    await mkdir(path.join(modsDir, "1.20.1", "client"), { recursive: true });
    await mkdir(path.join(modsDir, ".hidden"), { recursive: true });

    await writeFile(path.join(modsDir, "sodium-0.5.8.jar"), "root-jar");
    await writeFile(path.join(modsDir, "1.20.1", "iris-1.6.17.jar"), "sub-jar");
    await writeFile(path.join(modsDir, "1.20.1", "client", "modmenu-7.2.2.jar.disabled"), "nested-jar");
    await writeFile(path.join(modsDir, ".hidden", "ignored.jar"), "hidden-jar");
    await writeFile(path.join(modsDir, "1.20.1", "readme.txt"), "not-a-mod");
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("hanya memindai root modsDir saat includeSubfolders = false", async () => {
    const rootOnly = await scanModFiles(modsDir, { includeSubfolders: false });
    expect(rootOnly.map((m) => m.relativePath)).toEqual(["sodium-0.5.8.jar"]);
  });

  it("memindai mod di subfolder secara rekursif saat includeSubfolders = true dan mengabaikan folder tersembunyi", async () => {
    const allMods = await scanModFiles(modsDir, { includeSubfolders: true });
    expect(allMods.map((m) => m.relativePath)).toEqual([
      "1.20.1/client/modmenu-7.2.2.jar.disabled",
      "1.20.1/iris-1.6.17.jar",
      "sodium-0.5.8.jar",
    ]);
    expect(allMods[0].subfolder).toBe("1.20.1/client");
    expect(allMods[0].enabled).toBe(false);
    expect(allMods[1].subfolder).toBe("1.20.1");
    expect(allMods[1].enabled).toBe(true);
  });

  it("memblokir path traversal pada resolveModPathSafe", () => {
    expect(() => resolveModPathSafe(modsDir, "../evil.jar")).toThrow(/path traversal/i);
    expect(() => resolveModPathSafe(modsDir, "1.20.1/../../evil.jar")).toThrow(/path traversal/i);
    const valid = resolveModPathSafe(modsDir, "1.20.1/iris-1.6.17.jar");
    expect(valid).toBe(path.resolve(modsDir, "1.20.1", "iris-1.6.17.jar"));
  });

  it("toggleModFile mempertahankan posisi subfolder mod saat aktif/nonaktif", async () => {
    const disabledRel = await toggleModFile(modsDir, "1.20.1/iris-1.6.17.jar", false);
    expect(disabledRel).toBe("1.20.1/iris-1.6.17.jar.disabled");
    await access(path.join(modsDir, "1.20.1", "iris-1.6.17.jar.disabled"));

    const enabledRel = await toggleModFile(modsDir, "1.20.1/iris-1.6.17.jar.disabled", true);
    expect(enabledRel).toBe("1.20.1/iris-1.6.17.jar");
    await access(path.join(modsDir, "1.20.1", "iris-1.6.17.jar"));
  });

  it("InstalledAssetsIndex mendeteksi mod di dalam subfolder mods/", async () => {
    const inst: SavedInstanceConfig = {
      name: "Test Subfolders",
      launcher: "Vanilla",
      rootDir: tmpDir,
      modsDir,
    };

    const idx = await InstalledAssetsIndex.load(inst);
    expect(idx.isInstalled("sodium")).toBe(true);
    expect(idx.isInstalled("iris")).toBe(true);
    expect(idx.isInstalled("modmenu")).toBe(true);
    expect(idx.getStatus("modmenu")?.isDisabled).toBe(true);
  });
});
