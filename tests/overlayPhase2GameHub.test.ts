import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { waitForCondition } from "./helpers/waitFor.js";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import http from "node:http";
import crypto from "node:crypto";
import type net from "node:net";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";

import {
  detectConfigFormat,
  resolveSafeConfigPath,
  listModConfigFiles,
  validateConfigContent,
  readModConfigFile,
  saveModConfigFileAtomic,
  restoreModConfigBackup,
} from "../src/desktop/overlay/modConfigService.js";
import { resolveShaderPackBadgeState } from "../src/desktop/overlay/protocol.js";
import {
  clearShaderParseCache,
  detectActiveShaderProfile,
  detectShaderStackFromDisk,
  parseShaderMetadataSources,
  parseShaderPackOptions,
  readActiveShaderState,
  saveShaderSettingsAtomic,
} from "../src/desktop/overlay/shaderSettingsService.js";
import { createOnDemandVoxel3dRenderer } from "../src/desktop/renderer/src/overlay/components/voxelWebglRenderer.js";
import { readZipBufferEntries } from "../src/desktop/overlay/zipReader.js";
import { extractIconsFromModJarBuffer } from "../src/desktop/overlay/modIconService.js";
import {
  parseOptionsResourcePacks,
  listResourcePacksOffline,
  saveResourcePacksOfflineAtomic,
} from "../src/desktop/overlay/resourcePackService.js";
import {
  clearSchematicCache,
  formatMaterialStacks,
  parseSchematicBuffer,
  resolveSafeSchematicPath,
  listSchematicsInInstance,
  loadParsedSchematic,
  loadSchematicChecklist,
  saveSchematicChecklistAtomic,
} from "../src/desktop/overlay/schematicService.js";
import {
  analyzeKeybindConflicts,
  filterKeybindEntries,
  readKeybindsOffline,
} from "../src/desktop/overlay/keybindService.js";
import { OverlayBridgeServer } from "../src/desktop/overlay/bridgeServer.js";
import { normalizeStreamChatSettings } from "../src/desktop/main/desktopSettings.js";
import type { RuntimeKeybindEntry } from "../src/desktop/overlay/protocol.js";

// Tiny big-endian NBT binary builder for synthetic .litematic / .schem / .schematic fixtures
class NbtWriter {
  private readonly chunks: Buffer[] = [];

  writeByte(v: number) {
    const b = Buffer.alloc(1);
    b.writeInt8(v, 0);
    this.chunks.push(b);
  }
  writeShort(v: number) {
    const b = Buffer.alloc(2);
    b.writeInt16BE(v, 0);
    this.chunks.push(b);
  }
  writeInt(v: number) {
    const b = Buffer.alloc(4);
    b.writeInt32BE(v, 0);
    this.chunks.push(b);
  }
  writeLong(v: bigint) {
    const b = Buffer.alloc(8);
    b.writeBigInt64BE(v, 0);
    this.chunks.push(b);
  }
  writeString(str: string) {
    const raw = Buffer.from(str, "utf8");
    this.writeShort(raw.length);
    this.chunks.push(raw);
  }
  writeTagHeader(tagType: number, name: string) {
    this.writeByte(tagType);
    this.writeString(name);
  }
  writeEnd() {
    this.writeByte(0);
  }
  writeBytes(buf: Buffer) {
    this.chunks.push(buf);
  }
  toBuffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

function buildSyntheticLitematicGzip(): Buffer {
  // 2x2x2 region: palette = [air, oak_planks, stone_bricks]
  // bitsPerEntry = max(2, ceil(log2(3))) = 2 bits per block
  // Block index order: (y * length + z) * width + x
  // Fill 4 oak_planks (idx 1) + 2 stone_bricks (idx 2) + 2 air (idx 0)
  const indices = [1, 1, 2, 0, 1, 2, 1, 0];
  let packed = 0n;
  for (let i = 0; i < indices.length; i++) {
    packed |= BigInt(indices[i]) << BigInt(i * 2);
  }

  const w = new NbtWriter();
  w.writeTagHeader(10, ""); // Root compound

  // Metadata
  w.writeTagHeader(10, "Metadata");
  w.writeTagHeader(8, "Name");
  w.writeString("Mini Cabin");
  w.writeTagHeader(8, "Author");
  w.writeString("LoadModer");
  w.writeEnd();

  // Regions
  w.writeTagHeader(10, "Regions");
  w.writeTagHeader(10, "Main");

  // Size
  w.writeTagHeader(10, "Size");
  w.writeTagHeader(3, "x");
  w.writeInt(2);
  w.writeTagHeader(3, "y");
  w.writeInt(2);
  w.writeTagHeader(3, "z");
  w.writeInt(2);
  w.writeEnd();

  // BlockStatePalette (Tag_List = 9, elemType = 10 Compound, count = 3)
  w.writeTagHeader(9, "BlockStatePalette");
  w.writeByte(10);
  w.writeInt(3);
  for (const name of ["minecraft:air", "minecraft:oak_planks", "minecraft:stone_bricks"]) {
    w.writeTagHeader(8, "Name");
    w.writeString(name);
    w.writeEnd();
  }

  // BlockStates (Tag_Long_Array = 12, count = 1)
  w.writeTagHeader(12, "BlockStates");
  w.writeInt(1);
  w.writeLong(packed);

  w.writeEnd(); // End Main region
  w.writeEnd(); // End Regions
  w.writeEnd(); // End Root

  return zlib.gzipSync(w.toBuffer());
}

function buildSyntheticSpongeSchemGzip(): Buffer {
  const w = new NbtWriter();
  w.writeTagHeader(10, "Schematic");
  w.writeTagHeader(2, "Width");
  w.writeShort(2);
  w.writeTagHeader(2, "Height");
  w.writeShort(1);
  w.writeTagHeader(2, "Length");
  w.writeShort(2);

  w.writeTagHeader(10, "Palette");
  w.writeTagHeader(3, "minecraft:air");
  w.writeInt(0);
  w.writeTagHeader(3, "minecraft:emerald_block");
  w.writeInt(1);
  w.writeTagHeader(3, "minecraft:glass[waterlogged=false]");
  w.writeInt(2);
  w.writeEnd();

  // BlockData (Tag_Byte_Array = 7): 4 varint entries -> [1, 1, 2, 0]
  w.writeTagHeader(7, "BlockData");
  w.writeInt(4);
  w.writeBytes(Buffer.from([1, 1, 2, 0]));

  w.writeEnd();
  return zlib.gzipSync(w.toBuffer());
}

function buildSyntheticLegacySchematicGzip(): Buffer {
  const w = new NbtWriter();
  w.writeTagHeader(10, "Schematic");
  w.writeTagHeader(2, "Width");
  w.writeShort(2);
  w.writeTagHeader(2, "Height");
  w.writeShort(1);
  w.writeTagHeader(2, "Length");
  w.writeShort(1);
  // Blocks (Tag_Byte_Array = 7): [1 (stone), 5 (oak_planks)]
  w.writeTagHeader(7, "Blocks");
  w.writeInt(2);
  w.writeBytes(Buffer.from([1, 5]));
  w.writeEnd();
  return zlib.gzipSync(w.toBuffer());
}

describe("Fase 2 Game Hub Services", () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "lm-phase2-"));
    clearShaderParseCache();
    clearSchematicCache();
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  describe("2.1 Mod Config Service", () => {
    it("blocks path traversal and unsupported extensions", () => {
      expect(detectConfigFormat("sodium-options.json")).toBe("json");
      expect(detectConfigFormat("iris.properties")).toBe("properties");
      expect(detectConfigFormat("create-client.toml")).toBe("toml");
      expect(detectConfigFormat("modmenu.json5")).toBe("json5");

      expect(() => resolveSafeConfigPath(tempRoot, "../options.txt")).toThrow();
      expect(() => resolveSafeConfigPath(tempRoot, "evil.exe")).toThrow();
      expect(resolveSafeConfigPath(tempRoot, "sodium/options.json")).toBe(
        path.resolve(tempRoot, "config", "sodium", "options.json"),
      );
    });

    it("validates JSON, JSON5, TOML, and properties cleanly", () => {
      expect(validateConfigContent("json", '{"a": 1}').valid).toBe(true);
      expect(validateConfigContent("json", '{"a": }').valid).toBe(false);

      expect(validateConfigContent("json5", '{\n // comment\n foo: "bar",\n}').valid).toBe(true);
      expect(validateConfigContent("json5", "{ broken: [1, 2").valid).toBe(false);

      expect(validateConfigContent("toml", '[general]\n# comment\nenabled = true\ncount = 4\n').valid).toBe(true);
      expect(validateConfigContent("toml", '[unclosed\nkey = 1').valid).toBe(false);
      expect(validateConfigContent("toml", "bad line without equals").valid).toBe(false);

      expect(validateConfigContent("properties", "# header\nenableShaders=true\n").valid).toBe(true);
      expect(validateConfigContent("properties", "missingSeparatorLine").valid).toBe(false);
    });

    it("lists, saves atomically with backup, and restores previous content", async () => {
      const cfgDir = path.join(tempRoot, "config");
      await mkdir(cfgDir, { recursive: true });
      await writeFile(path.join(cfgDir, "sodium-options.json"), '{"quality": "high"}\n', "utf8");
      await writeFile(path.join(cfgDir, "iris.properties"), "enableShaders=true\n", "utf8");

      const allFiles = await listModConfigFiles(tempRoot);
      expect(allFiles.length).toBe(2);
      const sodiumFiles = await listModConfigFiles(tempRoot, "sodium");
      expect(sodiumFiles.length).toBe(1);
      expect(sodiumFiles[0].fileName).toBe("sodium-options.json");

      const badSave = await saveModConfigFileAtomic(tempRoot, "sodium-options.json", "{ invalid json");
      expect(badSave.success).toBe(false);

      const okSave = await saveModConfigFileAtomic(tempRoot, "sodium-options.json", '{"quality": "medium"}\n');
      expect(okSave.success).toBe(true);
      expect(okSave.hasBackup).toBe(true);

      const loaded = await readModConfigFile(tempRoot, "sodium-options.json");
      expect(loaded.content).toContain('"medium"');
      expect(loaded.hasBackup).toBe(true);

      const restored = await restoreModConfigBackup(tempRoot, "sodium-options.json");
      expect(restored.success).toBe(true);
      expect(restored.content).toContain('"high"');
    });
  });

  describe("2.2 Shader Settings Service", () => {
    it("parses shaders.properties profiles, sliders, en_us.lang labels, and GLSL defines", () => {
      const parsed = parseShaderMetadataSources({
        shadersProperties: [
          "profile.LOW=SHADOW_QUALITY=0 !BLOOM",
          "profile.HIGH=SHADOW_QUALITY=2 BLOOM",
          "sliders=SHADOW_QUALITY",
          "screen=SHADOW_QUALITY BLOOM",
        ].join("\n"),
        enUsLang: [
          "profile.LOW=Low (Eco)",
          "profile.HIGH=High",
          "option.SHADOW_QUALITY=Shadow Quality",
          "option.SHADOW_QUALITY.comment=Controls shadow map resolution",
          "option.BLOOM=Bloom Glow",
        ].join("\n"),
        shaderCodeSnippets: [
          "#define SHADOW_QUALITY 1 // [0 1 2]",
          "//#define BLOOM // Adds soft bloom",
        ],
      });

      expect(parsed.profiles.map((p) => p.id)).toEqual(["LOW", "HIGH"]);
      expect(parsed.profiles[0].label).toBe("Low (Eco)");
      expect(parsed.profiles[0].overrides).toEqual({ SHADOW_QUALITY: "0", BLOOM: "false" });

      const shadowOpt = parsed.options.find((o) => o.key === "SHADOW_QUALITY");
      expect(shadowOpt).toBeDefined();
      expect(shadowOpt?.type).toBe("slider");
      expect(shadowOpt?.label).toBe("Shadow Quality");
      expect(shadowOpt?.values).toEqual(["0", "1", "2"]);

      const bloomOpt = parsed.options.find((o) => o.key === "BLOOM");
      expect(bloomOpt?.type).toBe("boolean");
      expect(bloomOpt?.defaultValue).toBe("false");
    });

    it("scans folder shaderpack, reads active Iris state, and saves overrides atomically", async () => {
      const packDir = path.join(tempRoot, "shaderpacks", "TestPack", "shaders");
      await mkdir(path.join(packDir, "lang"), { recursive: true });
      await mkdir(path.join(tempRoot, "config"), { recursive: true });
      await writeFile(path.join(tempRoot, "config", "iris.properties"), "shaderPack=TestPack\nenableShaders=true\n");
      await writeFile(path.join(packDir, "shaders.properties"), "screen=BLOOM\n");
      await writeFile(path.join(packDir, "lang", "en_us.lang"), "option.BLOOM=Bloom\n");
      await writeFile(path.join(packDir, "settings.glsl"), "#define BLOOM\n");

      expect(detectShaderStackFromDisk(tempRoot)).toBe("iris");
      const active = await readActiveShaderState(tempRoot);
      expect(active.stack).toBe("iris");
      expect(active.activePack).toBe("TestPack");
      expect(active.enabled).toBe(true);
      expect(active.packs.map((p) => p.name)).toContain("TestPack");

      await saveShaderSettingsAtomic(tempRoot, {
        stack: "iris",
        activePack: "TestPack",
        enabled: true,
        packName: "TestPack",
        overrides: { BLOOM: "false" },
      });

      const details = await parseShaderPackOptions(tempRoot, "TestPack");
      const bloom = details.options.find((o) => o.key === "BLOOM");
      expect(bloom?.value).toBe("false");
      expect(details.rawOverrides.BLOOM).toBe("false");
    });

    it("resolves colon syntax (KEY:VALUE), chained profile inheritance, and clean replaceOverrides without corruption", async () => {
      const sdvProps = [
        "profile.POTATO = \\",
        "    ANTI_ALIASING:1 !SHARPEN_FILTER !BLOOM \\",
        "    shadowDistance:128.0 CLOUD_TYPE:0 PBR_MODE:0",
        "profile.LOW = \\",
        "    profile.POTATO \\",
        "    BLOOM shadowMapResolution:512 CLOUD_TYPE:1 PBR_MODE:1",
        "profile.HIGH = \\",
        "    profile.LOW \\",
        "    ANTI_ALIASING:2 shadowMapResolution:2048 PBR_MODE:2",
      ].join("\n");

      const parsed = parseShaderMetadataSources({
        shadersProperties: sdvProps,
        shaderCodeSnippets: [
          "#define ANTI_ALIASING 2 // [0 1 2]",
          "#define BLOOM",
          "#define SHARPEN_FILTER",
          "const int shadowMapResolution = 1024; // [512 1024 2048 4096]",
          "const float shadowDistance = 128.0; // [64.0 128.0 256.0]",
        ],
      });

      const high = parsed.profiles.find((p) => p.id === "HIGH");
      expect(high).toBeDefined();
      expect(high?.overrides).toEqual({
        ANTI_ALIASING: "2",
        SHARPEN_FILTER: "false",
        BLOOM: "true",
        shadowDistance: "128.0",
        CLOUD_TYPE: "1",
        PBR_MODE: "2",
        shadowMapResolution: "2048",
      });
      // Must NEVER produce corrupted "ANTI_ALIASING:1": "true" keys
      expect(Object.keys(high?.overrides ?? {}).some((k) => k.includes(":"))).toBe(false);

      // Save preset cleanly with replaceOverrides=true over stale/corrupted .txt
      const packDir = path.join(tempRoot, "shaderpacks", "SDVTest", "shaders");
      await mkdir(packDir, { recursive: true });
      await writeFile(path.join(packDir, "shaders.properties"), sdvProps, "utf8");
      await writeFile(
        path.join(tempRoot, "shaderpacks", "SDVTest.txt"),
        "ANTI_ALIASING=1\\=true\nSTALE_OLD_OPTION=99\n",
        "utf8",
      );

      await saveShaderSettingsAtomic(tempRoot, {
        stack: "iris",
        activePack: "SDVTest",
        enabled: true,
        packName: "SDVTest",
        overrides: high!.overrides,
        replaceOverrides: true,
      });

      const savedTxt = await readFile(path.join(tempRoot, "shaderpacks", "SDVTest.txt"), "utf8");
      expect(savedTxt).toContain("ANTI_ALIASING=2");
      expect(savedTxt).toContain("shadowMapResolution=2048");
      expect(savedTxt).toContain("BLOOM=true");
      expect(savedTxt).not.toContain("STALE_OLD_OPTION");
      expect(savedTxt).not.toContain("1=true");
      expect(savedTxt).not.toContain("1\\=true");
      expect(savedTxt).not.toContain("2048\\=true");

      const reloaded = await parseShaderPackOptions(tempRoot, "SDVTest");
      expect(reloaded.activeProfileId).toBe("HIGH");
      expect(
        detectActiveShaderProfile(reloaded.profiles, reloaded.options, {
          ...reloaded.rawOverrides,
          BLOOM: "false",
        }),
      ).toBeNull();
    });

    it("never marks previously saved BSL active when clicking superDuperVanilla while shaders are OFF", () => {
      // Exact bug regression: iris.properties has BSL_v10.1.9.zip with enableShaders=false,
      // user clicks superDuperVanilla.zip -> draftEnabled flips to true, but appliedEnabled is still false.
      const draftState = {
        appliedPack: "BSL_v10.1.9.zip",
        appliedEnabled: false,
        selectedPack: "superDuperVanilla.zip",
        draftEnabled: true,
      };
      const bslBadge = resolveShaderPackBadgeState("BSL_v10.1.9.zip", draftState);
      const sdvBadge = resolveShaderPackBadgeState("superDuperVanilla.zip", draftState);
      const offBadge = resolveShaderPackBadgeState("", draftState);

      expect(bslBadge).toEqual({ isRunning: false, isSelected: false, isPendingApply: false });
      expect(sdvBadge).toEqual({ isRunning: false, isSelected: true, isPendingApply: true });
      expect(offBadge.isRunning).toBe(true);

      // After applying superDuperVanilla.zip live:
      const appliedState = {
        appliedPack: "superDuperVanilla.zip",
        appliedEnabled: true,
        selectedPack: "superDuperVanilla.zip",
        draftEnabled: true,
      };
      expect(resolveShaderPackBadgeState("superDuperVanilla.zip", appliedState)).toEqual({
        isRunning: true,
        isSelected: true,
        isPendingApply: false,
      });
      expect(resolveShaderPackBadgeState("BSL_v10.1.9.zip", appliedState).isRunning).toBe(false);
    });

    it("keeps ShaderSettingsPanel free of Node.js runtime imports from overlay/protocol.ts", async () => {
      const panelSrc = await readFile(
        path.resolve("src/desktop/renderer/src/overlay/components/ShaderSettingsPanel.tsx"),
        "utf8"
      );
      const badgeSrc = await readFile(
        path.resolve("src/desktop/renderer/src/overlay/shaderBadgeState.ts"),
        "utf8"
      );
      expect(panelSrc).not.toMatch(/import\s+\{[^}]+\}\s+from\s+['"][^'"]*protocol\.js['"]/);
      expect(badgeSrc).not.toContain("Buffer.");
    });
  });

  describe("2.3 Resource Pack Service", () => {
    it("parses options.txt resourcePacks, scans disk offline, and preserves vanilla on save", async () => {
      expect(parseOptionsResourcePacks('fov:0.0\nresourcePacks:["vanilla","file/Faithful.zip"]\n')).toEqual([
        "vanilla",
        "file/Faithful.zip",
      ]);

      await mkdir(path.join(tempRoot, "resourcepacks"), { recursive: true });
      await writeFile(path.join(tempRoot, "resourcepacks", "Faithful.zip"), "zip");
      await writeFile(path.join(tempRoot, "resourcepacks", "BareBones.zip"), "zip");
      await writeFile(
        path.join(tempRoot, "options.txt"),
        'resourcePacks:["vanilla","file/Faithful.zip"]\n',
        "utf8",
      );

      const packs = await listResourcePacksOffline(tempRoot);
      expect(packs.find((p) => p.id === "vanilla")?.required).toBe(true);
      expect(packs.find((p) => p.id === "file/Faithful.zip")?.selected).toBe(true);
      expect(packs.find((p) => p.id === "file/BareBones.zip")?.selected).toBe(false);

      await saveResourcePacksOfflineAtomic(tempRoot, ["file/BareBones.zip", "file/Faithful.zip"]);
      const updated = await readFile(path.join(tempRoot, "options.txt"), "utf8");
      expect(parseOptionsResourcePacks(updated)).toEqual([
        "vanilla",
        "file/BareBones.zip",
        "file/Faithful.zip",
      ]);
    });
  });

  describe("2.4 Litematica Schematic Service", () => {
    it("formats Shulker / Stack / Remainder counts accurately", () => {
      expect(formatMaterialStacks(0)).toEqual({ shulkers: 0, stacks: 0, remainder: 0 });
      expect(formatMaterialStacks(1728 + 128 + 5)).toEqual({ shulkers: 1, stacks: 2, remainder: 5 });
    });

    it("parses .litematic, .schem (Sponge v2), and legacy .schematic GZip NBT buffers", async () => {
      const litematic = await parseSchematicBuffer(buildSyntheticLitematicGzip(), {
        fileName: "cabin.litematic",
        relPath: "cabin.litematic",
        format: "litematic",
      });
      expect(litematic.name).toBe("Mini Cabin");
      expect(litematic.author).toBe("LoadModer");
      expect(litematic.width).toBe(2);
      expect(litematic.height).toBe(2);
      expect(litematic.length).toBe(2);
      expect(litematic.nonAirBlocks).toBe(6);
      expect(litematic.materials[0].blockId).toBe("minecraft:oak_planks");
      expect(litematic.materials[0].count).toBe(4);
      expect(litematic.materials[1].blockId).toBe("minecraft:stone_bricks");
      expect(litematic.materials[1].count).toBe(2);

      const schem = await parseSchematicBuffer(buildSyntheticSpongeSchemGzip(), {
        fileName: "pad.schem",
        relPath: "pad.schem",
        format: "schem",
      });
      expect(schem.nonAirBlocks).toBe(3);
      expect(schem.materials.find((m) => m.blockId === "minecraft:emerald_block")?.count).toBe(2);
      expect(schem.materials.find((m) => m.blockId === "minecraft:glass")?.count).toBe(1);

      const legacy = await parseSchematicBuffer(buildSyntheticLegacySchematicGzip(), {
        fileName: "old.schematic",
        relPath: "old.schematic",
        format: "schematic",
      });
      expect(legacy.nonAirBlocks).toBe(2);
      expect(legacy.materials.map((m) => m.blockId).sort()).toEqual([
        "minecraft:oak_planks",
        "minecraft:stone",
      ]);
    });

    it("scans instance schematics, blocks traversal, and persists checklists atomically", async () => {
      const schemDir = path.join(tempRoot, "schematics");
      await mkdir(schemDir, { recursive: true });
      await writeFile(path.join(schemDir, "cabin.litematic"), buildSyntheticLitematicGzip());

      expect(() => resolveSafeSchematicPath(tempRoot, "../secret.litematic")).toThrow();
      const listed = await listSchematicsInInstance(tempRoot);
      expect(listed.length).toBe(1);
      expect(listed[0].fileName).toBe("cabin.litematic");

      const parsed = await loadParsedSchematic(tempRoot, "cabin.litematic");
      expect(parsed.nonAirBlocks).toBe(6);

      const storePath = path.join(tempRoot, "checklists.json");
      await saveSchematicChecklistAtomic("cabin.litematic", { "minecraft:oak_planks": true }, storePath);
      const loaded = await loadSchematicChecklist("cabin.litematic", storePath);
      expect(loaded["minecraft:oak_planks"]).toBe(true);
    });

    it("falls back seamlessly to software Canvas2D 3D renderer when WebGL is unavailable", () => {
      let drawCalls = 0;
      const fakeCtx2d = {
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        fillRect: () => {},
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        closePath: () => {},
        fill: () => {
          drawCalls++;
        },
        stroke: () => {},
      };
      const fakeCanvas = {
        width: 360,
        height: 260,
        getContext: (id: string) => (id === "2d" ? fakeCtx2d : null),
      } as unknown as HTMLCanvasElement;

      const renderer = createOnDemandVoxel3dRenderer(fakeCanvas);
      expect(renderer.backend).toBe("canvas2d");
      renderer.setVolume({
        width: 2,
        height: 2,
        length: 2,
        palette: [{ color: [168, 130, 82] }],
        voxels: [1, 1, 1, 1, 1, 0, 0, 1],
      });
      expect(drawCalls).toBeGreaterThan(0);
      renderer.yaw += 0.4;
      renderer.render();
      renderer.dispose();
    });
  });

  describe("2.5 Keybind Conflict Service", () => {
    it("detects true conflicts while separating combo binds (Shift+Tab vs Tab) and supports @/# filters", async () => {
      const entries: RuntimeKeybindEntry[] = [
        {
          name: "key.playerlist",
          label: "List Players",
          category: "key.categories.multiplayer",
          categoryLabel: "Multiplayer",
          keyName: "key.keyboard.tab",
          keyLabel: "Tab",
          keyCode: 258,
          defaultKeyName: "key.keyboard.tab",
          unbound: false,
          isDefault: true,
        },
        {
          name: "key.loadmoder.toggle_overlay",
          label: "Toggle LoadModer Overlay",
          category: "key.categories.loadmoder",
          categoryLabel: "LoadModer",
          keyName: "key.keyboard.tab",
          keyLabel: "Shift + Tab",
          keyCode: 258,
          defaultKeyName: "key.keyboard.tab",
          unbound: false,
          isDefault: true,
          isCombo: true,
          shift: true,
          ctrl: false,
          alt: false,
        },
        {
          name: "key.iris.shaderpack",
          label: "Shader Packs",
          category: "key.categories.iris",
          categoryLabel: "Iris",
          keyName: "key.keyboard.o",
          keyLabel: "O",
          keyCode: 79,
          defaultKeyName: "key.keyboard.o",
          unbound: false,
          isDefault: true,
        },
        {
          name: "key.litematica.open_gui",
          label: "Open Litematica",
          category: "key.categories.litematica",
          categoryLabel: "Litematica",
          keyName: "key.keyboard.o",
          keyLabel: "O",
          keyCode: 79,
          defaultKeyName: "key.keyboard.m",
          unbound: false,
          isDefault: false,
        },
        {
          name: "key.saveToolbarActivator",
          label: "Save Hotbar",
          category: "key.categories.creative",
          categoryLabel: "Creative",
          keyName: "key.keyboard.unknown",
          keyLabel: "Not Bound",
          keyCode: -1,
          defaultKeyName: "key.keyboard.c",
          unbound: true,
          isDefault: false,
        },
      ];

      const report = analyzeKeybindConflicts(entries);
      expect(report.conflictGroupCount).toBe(1);
      expect(report.conflictingEntriesCount).toBe(2);
      expect(report.unboundCount).toBe(1);

      // Shift+Tab must NOT conflict with plain Tab
      const overlayBind = report.entries.find((e) => e.name === "key.loadmoder.toggle_overlay");
      expect(overlayBind?.conflictCount).toBe(0);

      // Controlling/Searchables style filters
      expect(filterKeybindEntries(report.entries, { mode: "conflicts" }).length).toBe(2);
      expect(filterKeybindEntries(report.entries, { mode: "unbound" }).length).toBe(1);
      expect(filterKeybindEntries(report.entries, { query: "@iris" }).length).toBe(1);
      expect(filterKeybindEntries(report.entries, { query: "#tab" }).length).toBe(2);

      // Offline options.txt fallback
      await writeFile(
        path.join(tempRoot, "options.txt"),
        "key_key.jump:key.keyboard.space\nkey_key.sneak:key.keyboard.unknown\n",
        "utf8",
      );
      const offline = await readKeybindsOffline(tempRoot);
      expect(offline.length).toBe(2);
      expect(offline.find((k) => k.name === "key.sneak")?.unbound).toBe(true);
    });
  });

  describe("Correlated WS RPC (OverlayBridgeServer.sendRequest)", () => {
    it("correlates requestId responses from Companion Mod cleanly", async () => {
      const server = new OverlayBridgeServer({
        bridgeInfoPath: path.join(tempRoot, "overlay-bridge.json"),
      });
      const info = await server.start();

      // Zero-dependency minimal RFC6455 client for Node 20+ parity
      const sendMaskedText = (socket: net.Socket, text: string) => {
        const payload = Buffer.from(text, "utf8");
        const mask = crypto.randomBytes(4);
        const header =
          payload.length < 126
            ? Buffer.from([0x81, 0x80 | payload.length])
            : Buffer.from([0x81, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
        const masked = Buffer.allocUnsafe(payload.length);
        for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
        socket.write(Buffer.concat([header, mask, masked]));
      };

      const socket = await new Promise<net.Socket>((resolve, reject) => {
        const req = http.request({
          hostname: info.host,
          port: info.port,
          path: "/",
          method: "GET",
          headers: {
            Connection: "Upgrade",
            Upgrade: "websocket",
            "Sec-WebSocket-Version": "13",
            "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
          },
        });
        req.on("upgrade", (_res, sock) => resolve(sock));
        req.on("error", reject);
        req.end();
      });

      try {
        let rxBuf = Buffer.alloc(0);
        await new Promise<void>((resolve) => {
          socket.on("data", (chunk: Buffer) => {
            rxBuf = Buffer.concat([rxBuf, chunk]);
            while (rxBuf.length >= 2) {
              let len = rxBuf[1] & 0x7f;
              let off = 2;
              if (len === 126) {
                if (rxBuf.length < 4) break;
                len = rxBuf.readUInt16BE(2);
                off = 4;
              }
              if (rxBuf.length < off + len) break;
              const body = rxBuf.subarray(off, off + len).toString("utf8");
              rxBuf = rxBuf.subarray(off + len);
              const msg = JSON.parse(body);
              if (msg.type === "auth:ok") {
                resolve();
              } else if (msg.type === "graphics:status-request") {
                sendMaskedText(
                  socket,
                  JSON.stringify({
                    type: "graphics:status",
                    requestId: msg.requestId,
                    stack: {
                      sodium: true,
                      embeddium: false,
                      rubidium: false,
                      iris: true,
                      oculus: false,
                      optifine: false,
                      vulkanMod: false,
                      modMenu: true,
                      litematica: true,
                      controlling: false,
                      searchables: false,
                      summaryLabel: "Sodium + Iris",
                    },
                  }),
                );
              }
            }
          });
          sendMaskedText(
            socket,
            JSON.stringify({ type: "auth", token: info.token, mcVersion: "1.21.4", loader: "fabric" }),
          );
        });

        const res = await server.sendRequest<{ iris: boolean; litematica: boolean }>(
          (requestId) => ({ type: "graphics:status-request", requestId }),
          3000,
        );
        expect(res.iris).toBe(true);
        expect(res.litematica).toBe(true);
      } finally {
        socket.destroy();
        await server.stop();
      }
    });

    it("reassembles multi-fragment RFC 6455 text frames (>32 KB mods:runtime-list) with interleaved ping", async () => {
      const server = new OverlayBridgeServer({
        bridgeInfoPath: path.join(tempRoot, "overlay-bridge-frag.json"),
      });
      const info = await server.start();

      const sendRawFrame = (socket: net.Socket, fin: boolean, opcode: number, payload: Buffer) => {
        const mask = crypto.randomBytes(4);
        const firstByte = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
        let header: Buffer;
        if (payload.length < 126) {
          header = Buffer.from([firstByte, 0x80 | payload.length]);
        } else {
          header = Buffer.from([firstByte, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
        }
        const masked = Buffer.allocUnsafe(payload.length);
        for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
        socket.write(Buffer.concat([header, mask, masked]));
      };

      const socket = await new Promise<net.Socket>((resolve, reject) => {
        const req = http.request({
          hostname: info.host,
          port: info.port,
          path: "/",
          method: "GET",
          headers: {
            Connection: "Upgrade",
            Upgrade: "websocket",
            "Sec-WebSocket-Version": "13",
            "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
          },
        });
        req.on("upgrade", (_res, sock) => resolve(sock));
        req.on("error", reject);
        req.end();
      });

      try {
        let rxBuf = Buffer.alloc(0);
        await new Promise<void>((resolve) => {
          socket.on("data", (chunk: Buffer) => {
            rxBuf = Buffer.concat([rxBuf, chunk]);
            while (rxBuf.length >= 2) {
              const op = rxBuf[0] & 0x0f;
              let len = rxBuf[1] & 0x7f;
              let off = 2;
              if (len === 126) {
                if (rxBuf.length < 4) break;
                len = rxBuf.readUInt16BE(2);
                off = 4;
              }
              if (rxBuf.length < off + len) break;
              const body = rxBuf.subarray(off, off + len);
              rxBuf = rxBuf.subarray(off + len);
              if (op !== 0x1) continue;
              const msg = JSON.parse(body.toString("utf8"));
              if (msg.type === "auth:ok") {
                resolve();
              } else if (msg.type === "mods:list-request") {
                const bigMods = Array.from({ length: 120 }, (_, i) => ({
                  id: `mod_${i}`,
                  name: `Sample Mod ${i}`,
                  version: "1.0.0",
                  description: "A".repeat(260),
                  authors: ["Author"],
                  hasConfigScreen: i % 2 === 0,
                  isLibrary: false,
                  isBuiltin: false,
                }));
                const fullBuf = Buffer.from(
                  JSON.stringify({
                    type: "mods:runtime-list",
                    requestId: msg.requestId,
                    modMenuInstalled: true,
                    mods: bigMods,
                  }),
                  "utf8",
                );
                const cut1 = Math.floor(fullBuf.length / 3);
                const cut2 = Math.floor((fullBuf.length * 2) / 3);
                // Fragment 1 (FIN=0, opcode=0x1)
                sendRawFrame(socket, false, 0x1, fullBuf.subarray(0, cut1));
                // Interleaved Ping control frame (FIN=1, opcode=0x9)
                sendRawFrame(socket, true, 0x9, Buffer.from("hi"));
                // Fragment 2 (FIN=0, opcode=0x0)
                sendRawFrame(socket, false, 0x0, fullBuf.subarray(cut1, cut2));
                // Fragment 3 (FIN=1, opcode=0x0)
                sendRawFrame(socket, true, 0x0, fullBuf.subarray(cut2));
              }
            }
          });
          sendRawFrame(
            socket,
            true,
            0x1,
            Buffer.from(
              JSON.stringify({ type: "auth", token: info.token, mcVersion: "26.3", loader: "fabric" }),
              "utf8",
            ),
          );
        });

        const res = await server.sendRequest<{ modMenuInstalled: boolean; mods: Array<{ id: string }> }>(
          (requestId) => ({ type: "mods:list-request", requestId }),
          3000,
        );
        expect(res.modMenuInstalled).toBe(true);
        expect(res.mods.length).toBe(120);
        expect(res.mods[119].id).toBe("mod_119");
      } finally {
        socket.destroy();
        await server.stop();
      }
    });

    it("enforces zero-tax idle when Stream Chat HUD is unpinned and streams messages when pinned", async () => {
      const norm = normalizeStreamChatSettings({
        twitchChannel: "#notch",
        pinned: true,
        position: "top-right",
        compact: false,
        maxMessages: 8,
      });
      expect(norm).toEqual({
        twitchChannel: "notch",
        youtubeVideoId: "",
        pinned: true,
        position: "top-right",
        compact: false,
        maxMessages: 8,
      });
      // Out-of-range maxMessages falls back safely
      expect(normalizeStreamChatSettings({ maxMessages: 99 }).maxMessages).toBe(6);

      const server = new OverlayBridgeServer({
        bridgeInfoPath: path.join(tempRoot, "overlay-bridge-sc.json"),
      });
      const info = await server.start();

      const received: any[] = [];
      const sendMaskedText = (socket: net.Socket, text: string) => {
        const payload = Buffer.from(text, "utf8");
        const mask = crypto.randomBytes(4);
        const header =
          payload.length < 126
            ? Buffer.from([0x81, 0x80 | payload.length])
            : Buffer.from([0x81, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
        const masked = Buffer.allocUnsafe(payload.length);
        for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
        socket.write(Buffer.concat([header, mask, masked]));
      };

      const socket = await new Promise<net.Socket>((resolve, reject) => {
        const req = http.request({
          hostname: info.host,
          port: info.port,
          path: "/",
          method: "GET",
          headers: {
            Connection: "Upgrade",
            Upgrade: "websocket",
            "Sec-WebSocket-Version": "13",
            "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
          },
        });
        req.on("upgrade", (_res, sock) => resolve(sock));
        req.on("error", reject);
        req.end();
      });

      try {
        let rxBuf = Buffer.alloc(0);
        await new Promise<void>((resolve) => {
          socket.on("data", (chunk: Buffer) => {
            rxBuf = Buffer.concat([rxBuf, chunk]);
            while (rxBuf.length >= 2) {
              let len = rxBuf[1] & 0x7f;
              let off = 2;
              if (len === 126) {
                if (rxBuf.length < 4) break;
                len = rxBuf.readUInt16BE(2);
                off = 4;
              }
              if (rxBuf.length < off + len) break;
              const body = rxBuf.subarray(off, off + len).toString("utf8");
              rxBuf = rxBuf.subarray(off + len);
              const msg = JSON.parse(body);
              received.push(msg);
              if (msg.type === "auth:ok") resolve();
            }
          });
          sendMaskedText(
            socket,
            JSON.stringify({ type: "auth", token: info.token, mcVersion: "26.3", loader: "fabric" }),
          );
        });

        // Unpinned by default -> pushing a chat message MUST NOT transmit anything (Zero-Tax Idle)
        server.pushStreamChatMessage({
          id: "m1",
          platform: "twitch",
          author: "Steve",
          color: "#34D399",
          text: "Ignored while unpinned",
        });
        await new Promise((r) => setTimeout(r, 60));
        expect(received.some((m) => m.type === "streamchat:message")).toBe(false);

        // Pin to top-right -> sends config + live message
        server.setStreamChatHudConfig({ pinned: true, position: "top-right", compact: true, maxMessages: 6 });
        server.pushStreamChatMessage({
          id: "m2",
          platform: "youtube",
          author: "Alex",
          color: "#F87171",
          text: "Hello Minecraft HUD!",
        });
        await waitForCondition(
          () =>
            received.some((m) => m.type === "overlay:stream-chat-config" && m.config?.pinned === true) &&
            received.some((m) => m.type === "streamchat:message" && m.message?.text === "Hello Minecraft HUD!"),
          2000,
          5,
          "streamchat config and message",
        );

        expect(received.some((m) => m.type === "overlay:stream-chat-config" && m.config?.pinned === true)).toBe(true);
        expect(
          received.some((m) => m.type === "streamchat:message" && m.message?.text === "Hello Minecraft HUD!"),
        ).toBe(true);
      } finally {
        socket.destroy();
        await server.stop();
      }
    });
  });

  describe("Fase 2 Polish — Pure-Node ZIP Reader & Mod JAR Icon Extractor", () => {
    function buildSyntheticZip(
      entries: Array<{ name: string; data: Buffer; compress?: boolean }>,
      archiveComment = "",
    ): Buffer {
      const localParts: Buffer[] = [];
      const centralParts: Buffer[] = [];
      let offset = 0;

      for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, "utf8");
        const method = entry.compress ? 8 : 0;
        const payload = entry.compress ? zlib.deflateRawSync(entry.data) : entry.data;

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0, 6);
        localHeader.writeUInt16LE(method, 8);
        localHeader.writeUInt32LE(0, 14);
        localHeader.writeUInt32LE(payload.length, 18);
        localHeader.writeUInt32LE(entry.data.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localParts.push(localHeader, nameBuf, payload);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0, 8);
        centralHeader.writeUInt16LE(method, 10);
        centralHeader.writeUInt32LE(0, 16);
        centralHeader.writeUInt32LE(payload.length, 20);
        centralHeader.writeUInt32LE(entry.data.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt32LE(offset, 42);
        centralParts.push(centralHeader, nameBuf);

        offset += localHeader.length + nameBuf.length + payload.length;
      }

      const centralDir = Buffer.concat(centralParts);
      const commentBuf = Buffer.from(archiveComment, "utf8");
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(0, 4);
      eocd.writeUInt16LE(0, 6);
      eocd.writeUInt16LE(entries.length, 8);
      eocd.writeUInt16LE(entries.length, 10);
      eocd.writeUInt32LE(centralDir.length, 12);
      eocd.writeUInt32LE(offset, 16);
      eocd.writeUInt16LE(commentBuf.length, 20);

      return Buffer.concat([...localParts, centralDir, eocd, commentBuf]);
    }

    it("reads Store and Deflate ZIP entries even with trailing archive comments", () => {
      const zip = buildSyntheticZip(
        [
          { name: "shaders/shaders.properties", data: Buffer.from("profile.LOW=SHADOW_RES:512\n"), compress: true },
          { name: "shaders/lang/en_US.lang", data: Buffer.from("profile.LOW=Low\n"), compress: false },
        ],
        "BSL Shaderpack custom trailing comment",
      );
      const entries = readZipBufferEntries(zip, (m) => m.name.startsWith("shaders/"));
      const map = new Map(entries.map((e) => [e.name, e.data]));
      expect(map.get("shaders/shaders.properties")?.toString("utf8")).toContain("SHADOW_RES:512");
      expect(map.get("shaders/lang/en_US.lang")?.toString("utf8")).toContain("profile.LOW=Low");
    });

    it("extracts Fabric & NeoForge mod icon thumbnails as data URIs from JAR buffers", () => {
      const tinyPng = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      ]);
      const fabricJar = buildSyntheticZip([
        {
          name: "fabric.mod.json",
          data: Buffer.from(JSON.stringify({ id: "demo_mod", icon: "assets/demo_mod/icon.png" })),
          compress: true,
        },
        { name: "assets/demo_mod/icon.png", data: tinyPng, compress: false },
      ]);
      const fabricIcons = extractIconsFromModJarBuffer(fabricJar);
      expect(fabricIcons.demo_mod).toMatch(/^data:image\/png;base64,/);

      const neoJar = buildSyntheticZip([
        {
          name: "META-INF/neoforge.mods.toml",
          data: Buffer.from('[[mods]]\nmodId="neo_demo"\nlogoFile="logo.png"\n'),
          compress: true,
        },
        { name: "logo.png", data: tinyPng, compress: true },
      ]);
      const neoIcons = extractIconsFromModJarBuffer(neoJar);
      expect(neoIcons.neo_demo).toMatch(/^data:image\/png;base64,/);
    });
  });
});
