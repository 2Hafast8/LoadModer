import { describe, it, expect, beforeEach, afterEach } from "vitest";
import path from "node:path";
import os from "node:os";
import { mkdir, rm, writeFile } from "node:fs/promises";
import {
  detectContainerProfileType,
  setContainerProfileType,
  isTLModsModpackFolder,
} from "../src/core/modpack/tlauncher/tlauncherStrategy.js";
import { getLauncherCapabilities } from "../src/core/instance/capabilities.js";

describe("Container Profile Type Detection Engine", () => {
  let tempBase: string;

  beforeEach(async () => {
    tempBase = path.join(os.tmpdir(), `lm-detect-test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    await mkdir(tempBase, { recursive: true });
  });

  afterEach(async () => {
    await rm(tempBase, { recursive: true, force: true }).catch(() => {});
  });

  it("Tier 1: prioritizes explicit user override in .loadmoder/container.json", async () => {
    const cDir = path.join(tempBase, "CustomContainer");
    await mkdir(cDir, { recursive: true });

    await setContainerProfileType(cDir, "loadmoder");
    let diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("loadmoder");
    expect(diag.source).toBe("user_override");
    expect(await isTLModsModpackFolder(cDir)).toBe(false);

    await setContainerProfileType(cDir, "tlmods");
    diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("tlmods");
    expect(diag.source).toBe("user_override");
    expect(await isTLModsModpackFolder(cDir)).toBe(true);
  });

  it("Tier 2: detects multi-profile container as LoadModer (> 1 profile)", async () => {
    const cDir = path.join(tempBase, "SomeModpackFolder");
    const profilesDir = path.join(cDir, ".loadmoder", "profiles");
    await mkdir(path.join(profilesDir, "cobblemon-pack"), { recursive: true });
    await mkdir(path.join(profilesDir, "better-mc"), { recursive: true });

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("loadmoder");
    expect(diag.source).toBe("multi_profile");
    expect(diag.reason).toContain("2 profil modpack");
    expect(await isTLModsModpackFolder(cDir)).toBe(false);
  });

  it("Tier 2: detects single non-tlmods profile as LoadModer", async () => {
    const cDir = path.join(tempBase, "SomeModpackFolder");
    const profilesDir = path.join(cDir, ".loadmoder", "profiles");
    await mkdir(path.join(profilesDir, "fabulously-optimized"), { recursive: true });

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("loadmoder");
    expect(diag.source).toBe("loadmoder_artifact");
    expect(await isTLModsModpackFolder(cDir)).toBe(false);
  });

  it("Tier 3: detects genuine TL-Mods metadata with numeric modpack.id and version.id", async () => {
    const cDir = path.join(tempBase, "RealisticSurvival");
    await mkdir(cDir, { recursive: true });

    const tlModsJson = {
      modpack: {
        id: 12948,
        name: "Realistic Survival",
        author: "TLauncher Team",
        version: {
          id: 48921,
          name: "1.2.0",
          gameVersionDTO: { name: "1.20.1" },
        },
      },
    };
    await writeFile(path.join(cDir, "TLauncherAdditional.json"), JSON.stringify(tlModsJson), "utf8");

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("tlmods");
    expect(diag.source).toBe("tlmods_metadata");
    expect(await isTLModsModpackFolder(cDir)).toBe(true);
  });

  it("Tier 4: detects LoadModer lockfile as LoadModer container", async () => {
    const cDir = path.join(tempBase, "CustomVersionWithoutPrefix");
    await mkdir(cDir, { recursive: true });
    await writeFile(path.join(cDir, "loadmoder.lock.json"), JSON.stringify({ version: "1.0.0" }), "utf8");

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("loadmoder");
    expect(diag.source).toBe("loadmoder_artifact");
    expect(diag.reason).toContain("loadmoder.lock.json");
    expect(await isTLModsModpackFolder(cDir)).toBe(false);
  });

  it("Tier 4: detects LoadModer baseline directory", async () => {
    const cDir = path.join(tempBase, "MyIsolatedGame");
    await mkdir(path.join(cDir, ".loadmoder", "baseline"), { recursive: true });

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("loadmoder");
    expect(diag.source).toBe("loadmoder_artifact");
    expect(diag.reason).toContain("baseline");
    expect(await isTLModsModpackFolder(cDir)).toBe(false);
  });

  it("Tier 4: detects Modrinth downloads in .loadmoder/downloads/", async () => {
    const cDir = path.join(tempBase, "CleanGame");
    const dlDir = path.join(cDir, ".loadmoder", "downloads");
    await mkdir(dlDir, { recursive: true });
    await writeFile(path.join(dlDir, "all-the-mods-9.mrpack"), "dummy-content", "utf8");

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("loadmoder");
    expect(diag.source).toBe("loadmoder_artifact");
    expect(diag.reason).toContain("downloads");
    expect(await isTLModsModpackFolder(cDir)).toBe(false);
  });

  it("Tier 5: fallback heuristic - mypack prefix is LoadModer", async () => {
    const cDir = path.join(tempBase, "mypack(fabric-1.21)");
    await mkdir(cDir, { recursive: true });

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("loadmoder");
    expect(diag.source).toBe("name_heuristic");
    expect(await isTLModsModpackFolder(cDir)).toBe(false);
  });

  it("Tier 5: fallback heuristic - non-mypack folder with mods/ is TL-Mods", async () => {
    const cDir = path.join(tempBase, "Forge 1.20.1");
    await mkdir(path.join(cDir, "mods"), { recursive: true });

    const diag = await detectContainerProfileType(cDir);
    expect(diag.type).toBe("tlmods");
    expect(diag.source).toBe("fallback");
    expect(await isTLModsModpackFolder(cDir)).toBe(true);
  });

  it("capabilities integration: honors explicit isTLMods flag in getLauncherCapabilities", () => {
    const capsTLMods = getLauncherCapabilities("TLauncher", {
      rootDir: "C:/fake/.minecraft/versions/MyContainer",
      mode: "modpack",
      activeContainer: "MyContainer",
      isTLMods: true,
    });
    expect(capsTLMods.supportsModpack).toBe(false);
    expect(capsTLMods.isTLMods).toBe(true);

    const capsLoadModer = getLauncherCapabilities("TLauncher", {
      rootDir: "C:/fake/.minecraft/versions/MyContainer",
      mode: "modpack",
      activeContainer: "MyContainer",
      isTLMods: false,
    });
    expect(capsLoadModer.supportsModpack).toBe(true);
    expect(capsLoadModer.isTLMods).toBe(false);
  });
});
