import path from "node:path";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import pLimit from "p-limit";
import writeFileAtomic from "write-file-atomic";
import { modrinthClient } from "../../api/client.js";
import { hashFile } from "../../utils/crypto.js";
import { DependencyGraph } from "../dependency/graph.js";
import { buildJarSlugCandidates, extractJarMetadata, type JarMetadata } from "./jarMetadata.js";
import { scanModFiles } from "./modScanner.js";
import type { SavedInstanceConfig } from "../../types/instance.js";

export interface InstalledModStatus {
  isInstalled: boolean;
  version?: string;
  versionId?: string;
  filename?: string;
  isDisabled?: boolean;
  assetType?: "mod" | "shader" | "resourcepack";
}

export interface InstalledIndexLoadOptions {
  resolveRemoteHashes?: boolean;
}

interface AssetHashCacheEntry {
  size: number;
  mtimeMs: number;
  sha1: string;
  projectId: string | null;
  slug?: string;
  versionId?: string;
  versionNumber?: string;
  checkedAt: number;
  jarMeta?: JarMetadata | null;
}

type AssetHashCache = Record<string, AssetHashCacheEntry>;

const UNKNOWN_HASH_TTL_MS = 24 * 60 * 60 * 1000;

function stripDisabledExt(filename: string): string {
  return filename.replace(/\.disabled$/i, "");
}

function isJarFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.endsWith(".jar") || lower.endsWith(".jar.disabled");
}

function isZipFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower.endsWith(".zip") || lower.endsWith(".zip.disabled");
}

export class InstalledAssetsIndex {
  private slugMap = new Map<string, InstalledModStatus>();
  private idMap = new Map<string, InstalledModStatus>();

  static async load(
    instance?: SavedInstanceConfig,
    options?: InstalledIndexLoadOptions,
  ): Promise<InstalledAssetsIndex> {
    const index = new InstalledAssetsIndex();
    if (!instance?.modsDir) return index;

    const isModpackMode = instance.mode === "modpack" && Boolean(instance.modsDir);
    const primaryInstanceDir = isModpackMode
      ? path.dirname(instance.modsDir)
      : (instance.rootDir ?? path.dirname(instance.modsDir));

    const scannedDiskMods = await scanModFiles(instance.modsDir, { includeSubfolders: true });
    const diskFileSet = new Set<string>();
    for (const m of scannedDiskMods) {
      diskFileSet.add(m.fileName.toLowerCase());
      diskFileSet.add(m.relativePath.toLowerCase());
    }

    const resolvedDiskModFiles = new Set<string>();
    const resolvedDiskPackFiles = new Set<string>();

    const registerLockEntries = (graph: DependencyGraph, requireDiskPresence: boolean) => {
      for (const [slug, entry] of Object.entries(graph.data.mods)) {
        const lowerName = entry.filename.toLowerCase();
        const cleanLower = stripDisabledExt(lowerName);
        const onDisk =
          diskFileSet.has(lowerName) ||
          diskFileSet.has(`${cleanLower}.disabled`) ||
          diskFileSet.has(cleanLower);

        if (requireDiskPresence && !onDisk) continue;

        const isDisabled =
          diskFileSet.has(`${cleanLower}.disabled`) ||
          (!diskFileSet.has(cleanLower) && lowerName.endsWith(".disabled"));
        const actualFilename =
          isDisabled && !lowerName.endsWith(".disabled")
            ? `${entry.filename}.disabled`
            : entry.filename;

        const info: InstalledModStatus = {
          isInstalled: true,
          version: entry.versionNumber,
          versionId: entry.versionId,
          filename: actualFilename,
          isDisabled,
          assetType: "mod",
        };
        index.slugMap.set(slug.toLowerCase().trim(), info);

        const cleanSlug = slug.toLowerCase().trim();
        const cleanPid = entry.projectId?.toLowerCase().trim();
        if (cleanPid) {
          index.idMap.set(cleanPid, info);
          // Placeholder lock entries from legacy .mrpack installs used filename stem as projectId;
          // keep those eligible for hash resolution so real Modrinth IDs/slugs can still be discovered.
          if (cleanPid !== cleanSlug) {
            resolvedDiskModFiles.add(cleanLower);
          }
        }
      }

      for (const [slug, entry] of Object.entries(graph.data.resourcepacks)) {
        const info: InstalledModStatus = {
          isInstalled: true,
          filename: entry.filename,
          isDisabled: entry.filename.toLowerCase().endsWith(".disabled"),
          assetType: "resourcepack",
        };
        index.slugMap.set(slug.toLowerCase().trim(), info);
      }

      for (const [slug, entry] of Object.entries(graph.data.shaderpacks)) {
        const info: InstalledModStatus = {
          isInstalled: true,
          filename: entry.filename,
          isDisabled: entry.filename.toLowerCase().endsWith(".disabled"),
          assetType: "shader",
        };
        index.slugMap.set(slug.toLowerCase().trim(), info);
      }
    };

    try {
      const primaryGraph = new DependencyGraph(primaryInstanceDir);
      await primaryGraph.load();
      registerLockEntries(primaryGraph, false);
    } catch {}

    if (
      isModpackMode &&
      instance.rootDir &&
      path.resolve(instance.rootDir) !== path.resolve(primaryInstanceDir)
    ) {
      try {
        const rootGraph = new DependencyGraph(instance.rootDir);
        await rootGraph.load();
        registerLockEntries(rootGraph, true);
      } catch {}
    }

    const shaderDir = isModpackMode
      ? path.join(primaryInstanceDir, "shaderpacks")
      : (instance.shaderpacksDir || path.join(primaryInstanceDir, "shaderpacks"));
    const rpDir = isModpackMode
      ? path.join(primaryInstanceDir, "resourcepacks")
      : (instance.resourcepacksDir || path.join(primaryInstanceDir, "resourcepacks"));

    const packTargets: Array<{
      dir: string;
      assetType: "shader" | "resourcepack";
      files: string[];
    }> = [];

    for (const target of [
      { dir: shaderDir, assetType: "shader" as const },
      { dir: rpDir, assetType: "resourcepack" as const },
    ]) {
      const zipCandidates: string[] = [];
      try {
        const entries = await readdir(target.dir, { withFileTypes: true });
        for (const entry of entries) {
          const name = entry.name;
          if (entry.isDirectory()) {
            const clean = name.toLowerCase().replace(/\.disabled$/i, "").trim();
            if (clean && !index.slugMap.has(clean)) {
              index.slugMap.set(clean, {
                isInstalled: true,
                filename: name,
                isDisabled: name.toLowerCase().endsWith(".disabled"),
                assetType: target.assetType,
              });
            }
            continue;
          }
          if (isZipFile(name)) {
            zipCandidates.push(name);
            const clean = stripDisabledExt(name.toLowerCase()).replace(/\.zip$/i, "").trim();
            const isDisabled = name.toLowerCase().endsWith(".disabled");
            const existing = index.slugMap.get(clean);
            index.slugMap.set(clean, {
              ...existing,
              isInstalled: true,
              filename: name,
              isDisabled,
              assetType: target.assetType,
            });
          }
        }
      } catch {}
      packTargets.push({ ...target, files: zipCandidates });
    }

    const cacheFilePath = path.join(primaryInstanceDir, ".loadmoder", "asset-hash-cache.json");
    let hashCache: AssetHashCache = {};
    let cacheDirty = false;

    if (options?.resolveRemoteHashes || scannedDiskMods.length > 0) {
      try {
        const rawCache = await readFile(cacheFilePath, "utf8");
        const parsed = JSON.parse(rawCache);
        if (parsed && typeof parsed === "object") {
          hashCache = parsed as AssetHashCache;
        }
      } catch {}
    }

    interface ScannedAssetFile {
      cacheKey: string;
      filePath: string;
      filename: string;
      relativePath: string;
      isDisabled: boolean;
      assetType: "mod" | "shader" | "resourcepack";
      size: number;
      mtimeMs: number;
      sha1?: string;
      jarMeta?: JarMetadata | null;
      cached?: AssetHashCacheEntry;
    }

    const limit = pLimit(8);
    const scannedMods: ScannedAssetFile[] = await Promise.all(
      scannedDiskMods.map((modEntry) =>
        limit(async () => {
          const filePath = modEntry.fullPath;
          const cleanLower = stripDisabledExt(modEntry.fileName.toLowerCase());
          const cleanRelLower = stripDisabledExt(modEntry.relativePath.toLowerCase());
          const cacheKey = `mod:${cleanRelLower}`;
          let size = 0;
          let mtimeMs = 0;
          try {
            const st = await stat(filePath);
            size = st.size;
            mtimeMs = st.mtimeMs;
          } catch {}

          const cached = hashCache[cacheKey];
          const isCacheFresh = Boolean(
            cached && cached.size === size && Math.abs(cached.mtimeMs - mtimeMs) < 1,
          );

          let jarMeta = isCacheFresh ? cached.jarMeta : undefined;
          if (jarMeta === undefined && !resolvedDiskModFiles.has(cleanLower)) {
            jarMeta = await extractJarMetadata(filePath);
            if (isCacheFresh && cached) {
              cached.jarMeta = jarMeta;
              cacheDirty = true;
            }
          }

          return {
            cacheKey,
            filePath,
            filename: modEntry.fileName,
            relativePath: modEntry.relativePath,
            isDisabled: !modEntry.enabled,
            assetType: "mod" as const,
            size,
            mtimeMs,
            sha1: isCacheFresh ? cached.sha1 : undefined,
            jarMeta,
            cached: isCacheFresh ? cached : undefined,
          };
        }),
      ),
    );

    const scannedPacks: ScannedAssetFile[] = [];
    if (options?.resolveRemoteHashes) {
      for (const target of packTargets) {
        const items = await Promise.all(
          target.files.map((file) =>
            limit(async () => {
              const filePath = path.join(target.dir, file);
              const cleanLower = stripDisabledExt(file.toLowerCase());
              const cacheKey = `${target.assetType}:${cleanLower}`;
              let size = 0;
              let mtimeMs = 0;
              try {
                const st = await stat(filePath);
                size = st.size;
                mtimeMs = st.mtimeMs;
              } catch {}

              const cached = hashCache[cacheKey];
              const isCacheFresh = Boolean(
                cached && cached.size === size && Math.abs(cached.mtimeMs - mtimeMs) < 1,
              );

              return {
                cacheKey,
                filePath,
                filename: file,
                relativePath: file,
                isDisabled: file.toLowerCase().endsWith(".disabled"),
                assetType: target.assetType,
                size,
                mtimeMs,
                sha1: isCacheFresh ? cached.sha1 : undefined,
                cached: isCacheFresh ? cached : undefined,
              };
            }),
          ),
        );
        scannedPacks.push(...items);
      }
    }

    if (options?.resolveRemoteHashes) {
      const now = Date.now();
      const candidates = [...scannedMods, ...scannedPacks].filter((item) => {
        const cleanLower = stripDisabledExt(item.filename.toLowerCase());
        if (item.assetType === "mod" && resolvedDiskModFiles.has(cleanLower)) {
          return false;
        }
        if (item.assetType !== "mod" && resolvedDiskPackFiles.has(cleanLower)) {
          return false;
        }
        if (!item.cached) return true;
        if (item.cached.projectId && !item.cached.slug) return true;
        if (item.cached.projectId === null && now - item.cached.checkedAt > UNKNOWN_HASH_TTL_MS) {
          return true;
        }
        return false;
      });

      if (candidates.length > 0) {
        await Promise.all(
          candidates.map((item) =>
            limit(async () => {
              if (!item.sha1) {
                try {
                  item.sha1 = await hashFile(item.filePath, "sha1");
                } catch {}
              }
            }),
          ),
        );

        const needVersionLookup = candidates.filter(
          (c) => c.sha1 && (!c.cached || c.cached.projectId === null),
        );
        const sha1List = Array.from(
          new Set(needVersionLookup.map((c) => c.sha1!).filter(Boolean)),
        );

        let versionByHash: Record<string, any> = {};
        let versionLookupSucceeded = sha1List.length === 0;
        if (sha1List.length > 0) {
          try {
            versionByHash = await modrinthClient.getVersionsByHashes(sha1List, {
              maxRetries: 0,
              timeoutMs: 4000,
            });
            versionLookupSucceeded = true;
          } catch {}
        }

        const projectIdsToFetch = new Set<string>();
        for (const item of candidates) {
          if (item.cached?.projectId && !item.cached.slug) {
            projectIdsToFetch.add(item.cached.projectId);
          } else if (item.sha1 && versionByHash[item.sha1]?.project_id) {
            projectIdsToFetch.add(versionByHash[item.sha1].project_id);
          }
        }

        const slugByProjectId = new Map<string, string>();
        if (projectIdsToFetch.size > 0) {
          try {
            const projects = await modrinthClient.getProjects(Array.from(projectIdsToFetch), {
              maxRetries: 0,
              timeoutMs: 4000,
            });
            for (const proj of projects) {
              if (proj?.id && proj?.slug) {
                slugByProjectId.set(proj.id.toLowerCase(), proj.slug.toLowerCase());
              }
            }
          } catch {}
        }

        for (const item of candidates) {
          if (!item.sha1) continue;
          const ver = versionByHash[item.sha1];
          if (ver?.project_id) {
            const resolvedSlug = slugByProjectId.get(ver.project_id.toLowerCase());
            const entry: AssetHashCacheEntry = {
              size: item.size,
              mtimeMs: item.mtimeMs,
              sha1: item.sha1,
              projectId: ver.project_id,
              slug: resolvedSlug ?? item.cached?.slug,
              versionId: ver.id,
              versionNumber: ver.version_number,
              checkedAt: now,
              jarMeta: item.jarMeta,
            };
            hashCache[item.cacheKey] = entry;
            item.cached = entry;
            cacheDirty = true;
          } else if (item.cached?.projectId) {
            const resolvedSlug = slugByProjectId.get(item.cached.projectId.toLowerCase());
            if (resolvedSlug && resolvedSlug !== item.cached.slug) {
              item.cached.slug = resolvedSlug;
              hashCache[item.cacheKey] = item.cached;
              cacheDirty = true;
            }
          } else if (versionLookupSucceeded) {
            // Only cache negative lookup when Modrinth responded cleanly to the batch
            const entry: AssetHashCacheEntry = {
              size: item.size,
              mtimeMs: item.mtimeMs,
              sha1: item.sha1,
              projectId: null,
              checkedAt: now,
              jarMeta: item.jarMeta,
            };
            hashCache[item.cacheKey] = entry;
            item.cached = entry;
            cacheDirty = true;
          }
        }
      }
    }

    if (cacheDirty) {
      try {
        await mkdir(path.dirname(cacheFilePath), { recursive: true });
        await writeFileAtomic(cacheFilePath, JSON.stringify(hashCache), "utf8");
      } catch {}
    }

    for (const item of [...scannedMods, ...scannedPacks]) {
      const cached = item.cached;
      if (cached?.projectId) {
        const resolvedInfo: InstalledModStatus = {
          isInstalled: true,
          version: cached.versionNumber ?? item.jarMeta?.version,
          versionId: cached.versionId,
          filename: item.filename,
          isDisabled: item.isDisabled,
          assetType: item.assetType,
        };
        index.idMap.set(cached.projectId.toLowerCase().trim(), resolvedInfo);
        if (cached.slug) {
          index.slugMap.set(cached.slug.toLowerCase().trim(), resolvedInfo);
        }
      }

      if (item.assetType === "mod") {
        const cleanFile = stripDisabledExt(item.filename.toLowerCase());
        const rawName = cleanFile.replace(/\.jar$/i, "").trim();
        const candidateSlugs = buildJarSlugCandidates(rawName, item.jarMeta);
        const diskInfo: InstalledModStatus = {
          isInstalled: true,
          version: cached?.versionNumber ?? item.jarMeta?.version,
          versionId: cached?.versionId,
          filename: item.filename,
          isDisabled: item.isDisabled,
          assetType: "mod",
        };

        for (const candidate of candidateSlugs) {
          if (candidate && !index.slugMap.has(candidate)) {
            index.slugMap.set(candidate, diskInfo);
          }
        }
      }
    }

    return index;
  }

  isInstalled(slugOrId: string): boolean {
    if (!slugOrId) return false;
    const clean = slugOrId.toLowerCase().trim();
    return this.slugMap.has(clean) || this.idMap.has(clean);
  }

  getStatus(slugOrId: string): InstalledModStatus | undefined {
    if (!slugOrId) return undefined;
    const clean = slugOrId.toLowerCase().trim();
    return this.slugMap.get(clean) ?? this.idMap.get(clean);
  }

  getSummary(): {
    projectIds: string[];
    slugs: string[];
    filenames: string[];
    versionMap: Record<string, string>;
    versionIdMap: Record<string, string>;
  } {
    const projectIds = Array.from(this.idMap.keys());
    const slugs = Array.from(this.slugMap.keys());
    const filenames: string[] = [];
    const versionMap: Record<string, string> = {};
    const versionIdMap: Record<string, string> = {};

    for (const [key, val] of this.slugMap.entries()) {
      if (val.filename && !filenames.includes(val.filename)) {
        filenames.push(val.filename);
      }
      if (val.version) {
        versionMap[key] = val.version;
      }
      if (val.versionId) {
        versionIdMap[key] = val.versionId;
      }
    }
    for (const [key, val] of this.idMap.entries()) {
      if (val.filename && !filenames.includes(val.filename)) {
        filenames.push(val.filename);
      }
      if (val.version) {
        versionMap[key] = val.version;
      }
      if (val.versionId) {
        versionIdMap[key] = val.versionId;
      }
    }

    return { projectIds, slugs, filenames, versionMap, versionIdMap };
  }
}
