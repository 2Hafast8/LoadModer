import path from "node:path";
import {mkdir, readdir, readFile, stat} from "node:fs/promises";
import writeFileAtomic from "write-file-atomic";
import {isTLauncherPreservedEngineItem} from "./preservedItems.js";
import {isLoadModerModpackContainerName} from "../../instance/capabilities.js";
import type {ClientContainerInfo, ResolvedContainer} from "../profileManager.js";

export {isTLauncherPreservedEngineItem, isLoadModerModpackContainerName as isLoadModerModpackContainer};

export interface ContainerTypeDiagnosis {
  type: "loadmoder" | "tlmods";
  reason: string;
  source: "user_override" | "multi_profile" | "tlmods_metadata" | "loadmoder_artifact" | "name_heuristic" | "fallback";
}

/**
 * Deteksi mendalam untuk membedakan antara Wadah LoadModer (multi-profile modpack)
 * dan Wadah TL-Mods (single modpack TLauncher) berbasis berkas dan metadata.
 */
export async function detectContainerProfileType(containerDir: string): Promise<ContainerTypeDiagnosis> {
  const cName = path.basename(containerDir);
  const storageDir = path.join(containerDir, ".loadmoder");
  const containerConfigFile = path.join(storageDir, "container.json");

  try {
    const raw = await readFile(containerConfigFile, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed?.type === "loadmoder") {
      return {
        type: "loadmoder",
        reason: "Ditetapkan manual oleh pengguna sebagai Wadah LoadModer",
        source: "user_override",
      };
    }
    if (parsed?.type === "tlmods") {
      return {
        type: "tlmods",
        reason: "Ditetapkan manual oleh pengguna sebagai Wadah TL-Mods",
        source: "user_override",
      };
    }
  } catch {}

  const profilesDir = path.join(storageDir, "profiles");
  try {
    const pEntries = await readdir(profilesDir, {withFileTypes: true});
    const profileDirs = pEntries.filter((e) => e.isDirectory());
    // LoadModer containers support multi-profile switching; TL-Mods containers only hold a single profile
    if (profileDirs.length > 1) {
      return {
        type: "loadmoder",
        reason: `Memiliki ${profileDirs.length} profil modpack tersimpan (Karakteristik multi-profile LoadModer)`,
        source: "multi_profile",
      };
    }
    if (profileDirs.length === 1) {
      const pId = profileDirs[0].name.toLowerCase();
      if (!pId.startsWith("tlmods-")) {
        return {
          type: "loadmoder",
          reason: `Profil "${profileDirs[0].name}" berasal dari instalasi Modrinth/LoadModer`,
          source: "loadmoder_artifact",
        };
      }
    }
  } catch {}

  const tlJsonPath = path.join(containerDir, "TLauncherAdditional.json");
  try {
    const raw = await readFile(tlJsonPath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed?.modpack) {
      const hasTlId = parsed.modpack.id !== undefined && parsed.modpack.id !== null && String(parsed.modpack.id).trim() !== "";
      const hasTlVerId = parsed.modpack.version?.id !== undefined && parsed.modpack.version?.id !== null && String(parsed.modpack.version?.id).trim() !== "";
      const hasTlAuthor = Boolean(parsed.modpack.author || parsed.modpack.memory || parsed.modpack.type);

      if (hasTlId || hasTlVerId || hasTlAuthor) {
        return {
          type: "tlmods",
          reason: "Memiliki metadata modpack resmi TLauncher (modpack.id / version.id)",
          source: "tlmods_metadata",
        };
      }
    }
  } catch {}

  try {
    const lockStat = await stat(path.join(containerDir, "loadmoder.lock.json"));
    if (lockStat.isFile()) {
      return {
        type: "loadmoder",
        reason: "Memiliki berkas lockfile loadmoder.lock.json",
        source: "loadmoder_artifact",
      };
    }
  } catch {}

  try {
    const baseStat = await stat(path.join(storageDir, "baseline"));
    if (baseStat.isDirectory()) {
      return {
        type: "loadmoder",
        reason: "Memiliki direktori snapshot baseline LoadModer (.loadmoder/baseline/)",
        source: "loadmoder_artifact",
      };
    }
  } catch {}

  try {
    const dEntries = await readdir(path.join(storageDir, "downloads"));
    const hasMrpacks = dEntries.some((f) => f.toLowerCase().endsWith(".mrpack"));
    if (hasMrpacks) {
      return {
        type: "loadmoder",
        reason: "Memiliki arsip modpack Modrinth di .loadmoder/downloads/",
        source: "loadmoder_artifact",
      };
    }
  } catch {}

  const lowerName = cName.toLowerCase();
  if (lowerName.startsWith("mypack")) {
    return {
      type: "loadmoder",
      reason: "Nama wadah diawali dengan pola standar 'mypack'",
      source: "name_heuristic",
    };
  }

  try {
    const mStat = await stat(path.join(containerDir, "mods"));
    if (mStat.isDirectory()) {
      return {
        type: "tlmods",
        reason: "Wadah versi TLauncher dengan folder mods/ (Single-Profile TL-Mods)",
        source: "fallback",
      };
    }
  } catch {}

  return {
    type: "loadmoder",
    reason: "Wadah profil default LoadModer",
    source: "fallback",
  };
}

export async function setContainerProfileType(
  containerDir: string,
  type: "loadmoder" | "tlmods",
): Promise<void> {
  const storageDir = path.join(containerDir, ".loadmoder");
  await mkdir(storageDir, {recursive: true});
  const containerConfigFile = path.join(storageDir, "container.json");
  const data = {
    type,
    updatedAt: new Date().toISOString(),
    source: "user_override",
  };
  await writeFileAtomic(containerConfigFile, JSON.stringify(data, null, 2), "utf8");
}

/**
 * Memeriksa apakah folder merupakan modpack bawaan TL-Mods TLauncher (bukan wadah buatan LoadModer).
 */
export async function isTLModsModpackFolder(containerDir: string): Promise<boolean> {
  const diag = await detectContainerProfileType(containerDir);
  return diag.type === "tlmods";
}

/**
 * Menemukan seluruh wadah versi client TLauncher di folder versions (.minecraft/versions).
 */
export async function discoverTLauncherContainers(
  baseDir?: string,
  syncProfilesFromDownloads?: (containerDir: string) => Promise<unknown>,
  listProfiles?: (containerDir: string) => Promise<unknown[]>,
  getActiveProfile?: (containerDir: string) => Promise<{name?: string; activeProfile?: string | null} | null>,
  ensureTLModsProfile?: (containerDir: string) => Promise<unknown>,
): Promise<ClientContainerInfo[]> {
  let versionsDir: string | null = null;
  if (baseDir) {
    if (path.basename(path.dirname(baseDir)).toLowerCase() === "versions") {
      versionsDir = path.dirname(baseDir);
    } else if (path.basename(baseDir).toLowerCase() === "versions") {
      versionsDir = baseDir;
    } else {
      const candidate = path.join(baseDir, "versions");
      try {
        const s = await stat(candidate);
        if (s.isDirectory()) versionsDir = candidate;
      } catch {}
    }
  }

  if (!versionsDir) {
    const appData =
      process.env.APPDATA ?? path.join(process.env.USERPROFILE ?? "", "AppData", "Roaming");
    const defaultVersions = path.join(appData, ".minecraft", "versions");
    try {
      const s = await stat(defaultVersions);
      if (s.isDirectory()) versionsDir = defaultVersions;
    } catch {}
  }

  if (!versionsDir) return [];

  const containers: ClientContainerInfo[] = [];
  try {
    const entries = await readdir(versionsDir, {withFileTypes: true});
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const cName = entry.name;
      const lower = cName.toLowerCase();

      const cDir = path.join(versionsDir, cName);
      const tlJsonPath = path.join(cDir, "TLauncherAdditional.json");
      let isCandidate = lower.startsWith("mypack");
      let loader: "fabric" | "forge" | "neoforge" | "quilt" = lower.includes("fabric")
        ? "fabric"
        : lower.includes("neoforge")
        ? "neoforge"
        : lower.includes("quilt")
        ? "quilt"
        : "forge";

      let gameVersion = "1.20.1";

      let hasModsDir = false;
      try {
        const ms = await stat(path.join(cDir, "mods"));
        if (ms.isDirectory()) hasModsDir = true;
      } catch {}

      try {
        const raw = await readFile(tlJsonPath, "utf8");
        const tlJson = JSON.parse(raw);
        if (tlJson?.modpack) {
          isCandidate = true;
          if (tlJson.modpack.version?.gameVersionDTO?.name) {
            gameVersion = tlJson.modpack.version.gameVersionDTO.name;
          }
          const loaderTypes = tlJson.modpack.version?.minecraftVersionTypes;
          if (Array.isArray(loaderTypes)) {
            for (const lt of loaderTypes) {
              const name = lt.name?.toLowerCase() ?? "";
              if (name.includes("fabric")) loader = "fabric";
              else if (name.includes("neoforge")) loader = "neoforge";
              else if (name.includes("forge")) loader = "forge";
              else if (name.includes("quilt")) loader = "quilt";
            }
          }
        }
      } catch {}

      if (hasModsDir) {
        isCandidate = true;
      }

      try {
        const lmStat = await stat(path.join(cDir, ".loadmoder"));
        if (lmStat.isDirectory()) isCandidate = true;
      } catch {}

      if (!isCandidate) continue;

      const diagnosis = await detectContainerProfileType(cDir);
      const isTLMods = diagnosis.type === "tlmods";

      if (gameVersion === "1.20.1") {
        try {
          const verRaw = await readFile(path.join(cDir, `${cName}.json`), "utf8");
          const verJson = JSON.parse(verRaw);
          if (verJson?.inheritsFrom) {
            gameVersion = verJson.inheritsFrom;
          }
          const mainClass = verJson?.mainClass ?? "";
          if (mainClass.includes("fabricmc") || lower.includes("fabric")) loader = "fabric";
          else if (mainClass.includes("neoforged") || lower.includes("neoforge")) loader = "neoforge";
          else if (mainClass.includes("minecraftforge") || lower.includes("forge")) loader = "forge";
          else if (mainClass.includes("quiltmc") || lower.includes("quilt")) loader = "quilt";
        } catch {}

        if (gameVersion === "1.20.1") {
          const stdMatch = cName.match(/(1\.\d+(?:\.\d+)?)/);
          if (stdMatch) gameVersion = stdMatch[1];
        }
      }

      if (isCandidate) {
        if (isTLMods && ensureTLModsProfile) {
          await ensureTLModsProfile(cDir);
        }
        if (syncProfilesFromDownloads) {
          await syncProfilesFromDownloads(cDir);
        }
        const profiles = listProfiles ? await listProfiles(cDir) : [];
        const activeInfo = getActiveProfile ? await getActiveProfile(cDir) : null;

        containers.push({
          containerName: cName,
          containerDir: cDir,
          loader,
          gameVersion,
          profilesCount: profiles.length,
          activeProfileName: activeInfo?.name ?? activeInfo?.activeProfile ?? null,
          isLoadModerContainer: !isTLMods,
          isTLMods,
          containerTypeReason: diagnosis.reason,
        });
      }
    }
  } catch {}

  return containers.sort(
    (a, b) =>
      a.loader.localeCompare(b.loader) ||
      a.gameVersion.localeCompare(b.gameVersion) ||
      a.containerName.localeCompare(b.containerName),
  );
}

/**
 * Mencari atau memetakan wadah versi TLauncher (mypack) yang cocok untuk loader dan versi game.
 */
export async function resolveTLauncherContainerForLoader(
  baseInstanceDir: string,
  loader?: string,
  gameVersion?: string,
): Promise<ResolvedContainer> {
  const normLoader = (loader ?? "").toLowerCase();
  let matchedLoader: "fabric" | "forge" | "neoforge" | "quilt" = "fabric";
  if (normLoader.includes("neoforge")) matchedLoader = "neoforge";
  else if (normLoader.includes("quilt")) matchedLoader = "quilt";
  else if (normLoader.includes("fabric")) matchedLoader = "fabric";
  else if (normLoader.includes("forge")) matchedLoader = "forge";

  let versionsDir: string;
  const parentDir = path.dirname(baseInstanceDir);
  if (path.basename(parentDir).toLowerCase() === "versions") {
    versionsDir = parentDir;
  } else {
    versionsDir = path.join(baseInstanceDir, "versions");
    await mkdir(versionsDir, {recursive: true});
  }

  let entries: string[] = [];
  try {
    const dirEntries = await readdir(versionsDir, {withFileTypes: true});
    entries = dirEntries.filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {}

  let chosenContainerName: string | null = null;

  if (matchedLoader === "neoforge") {
    const versionCandidate = gameVersion
      ? entries.find((e) => {
          const lower = e.toLowerCase();
          return lower.includes("mypack") && lower.includes("neoforge") && lower.includes(gameVersion.toLowerCase());
        })
      : null;
    const baseCandidate = entries.find((e) => e.toLowerCase().includes("mypack") && e.toLowerCase().includes("neoforge"));
    const cand = versionCandidate ?? baseCandidate;
    if (cand) {
      chosenContainerName = cand;
    } else {
      const usesParens = entries.some((e) => e.toLowerCase().includes("mypack("));
      const verSuffix = gameVersion && gameVersion !== "1.20.1" ? `-${gameVersion}` : "";
      chosenContainerName = usesParens ? `mypack(neoforge${verSuffix})` : `mypack-neoforge${verSuffix}`;
    }
  } else if (matchedLoader === "quilt") {
    const versionCandidate = gameVersion
      ? entries.find((e) => {
          const lower = e.toLowerCase();
          return lower.includes("mypack") && (lower.includes("quilt") || lower.includes("fabric")) && lower.includes(gameVersion.toLowerCase());
        })
      : null;
    const baseCandidate = entries.find((e) => e.toLowerCase().includes("mypack") && (e.toLowerCase().includes("quilt") || e.toLowerCase().includes("fabric")));
    const cand = versionCandidate ?? baseCandidate;
    if (cand) {
      chosenContainerName = cand;
    } else {
      const usesParens = entries.some((e) => e.toLowerCase().includes("mypack("));
      const verSuffix = gameVersion && gameVersion !== "1.20.1" ? `-${gameVersion}` : "";
      chosenContainerName = usesParens ? `mypack(quilt${verSuffix})` : `mypack-quilt${verSuffix}`;
    }
  } else if (matchedLoader === "fabric") {
    const versionCandidate = gameVersion
      ? entries.find((e) => {
          const lower = e.toLowerCase();
          return (
            lower.includes("mypack") &&
            lower.includes("fabric") &&
            lower.includes(gameVersion.toLowerCase())
          );
        })
      : null;

    const baseCandidate = !gameVersion || gameVersion === "1.20.1"
      ? entries.find((e) => {
          const lower = e.toLowerCase();
          return lower.includes("mypack") && lower.includes("fabric") && !/\d+\.\d+/.test(lower);
        })
      : null;

    const fabricCandidate = versionCandidate ?? baseCandidate;

    if (fabricCandidate) {
      chosenContainerName = fabricCandidate;
    } else {
      const usesParens = entries.some((e) => e.toLowerCase().includes("mypack("));
      const verSuffix = gameVersion && gameVersion !== "1.20.1" ? `-${gameVersion}` : "";
      chosenContainerName = usesParens ? `mypack(fabric${verSuffix})` : `mypack-fabric${verSuffix}`;
    }
  } else {
    const versionCandidate = gameVersion
      ? entries.find((e) => {
          const lower = e.toLowerCase();
          return (
            lower.includes("mypack") &&
            !lower.includes("neoforge") &&
            (lower.includes("forge") || lower === "mypack") &&
            lower.includes(gameVersion.toLowerCase())
          );
        })
      : null;

    const baseCandidate = !gameVersion || gameVersion === "1.20.1"
      ? entries.find((e) => {
          const lower = e.toLowerCase();
          return (
            lower.includes("mypack") &&
            !lower.includes("neoforge") &&
            (lower.includes("forge") || lower === "mypack") &&
            !/\d+\.\d+/.test(lower)
          );
        })
      : null;

    const forgeCandidate = versionCandidate ?? baseCandidate;

    if (forgeCandidate) {
      chosenContainerName = forgeCandidate;
    } else {
      const usesParens = entries.some((e) => e.toLowerCase().includes("mypack("));
      const verSuffix = gameVersion && gameVersion !== "1.20.1" ? `-${gameVersion}` : "";
      chosenContainerName = usesParens ? `mypack(forge${verSuffix})` : `mypack${verSuffix}`;
    }
  }

  const targetContainerDir = path.join(versionsDir, chosenContainerName);
  await mkdir(targetContainerDir, {recursive: true});

  const tlJsonPath = path.join(targetContainerDir, "TLauncherAdditional.json");
  try {
    await stat(tlJsonPath);
  } catch {
    const defaultTlAdditional = {
      modpack: {
        name: chosenContainerName,
        version: {
          gameVersionDTO: {
            name: gameVersion ?? "1.20.1",
          },
          minecraftVersionTypes: [
            {
              name: matchedLoader,
            },
          ],
        },
      },
    };
    await writeFileAtomic(tlJsonPath, JSON.stringify(defaultTlAdditional, null, 2), "utf8");
  }

  const verJsonPath = path.join(targetContainerDir, `${chosenContainerName}.json`);
  try {
    await stat(verJsonPath);
  } catch {
    const defaultVerJson = {
      id: chosenContainerName,
      inheritsFrom: gameVersion ?? "1.20.1",
      type: "custom",
    };
    await writeFileAtomic(verJsonPath, JSON.stringify(defaultVerJson, null, 2), "utf8");
  }

  return {
    containerDir: targetContainerDir,
    containerName: chosenContainerName,
    matchedLoader,
  };
}

