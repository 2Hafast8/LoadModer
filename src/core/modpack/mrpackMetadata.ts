import path from "node:path";
import type { DependencyGraph } from "../dependency/graph.js";
import type { MrpackIndex } from "../../types/mrpack.js";

/**
 * Mengekstrak projectId dan versionId Modrinth dari URL CDN pada entri .mrpack.
 */
export function extractModrinthIdsFromUrl(urlStr?: string): {
  projectId?: string;
  versionId?: string;
} {
  if (!urlStr) return {};
  try {
    const parsed = new URL(urlStr);
    if (!parsed.hostname.toLowerCase().includes("modrinth.com")) {
      return {};
    }
    const match = parsed.pathname.match(/\/data\/([^/]+)\/versions\/([^/]+)\//i);
    if (!match) return {};
    return {
      projectId: match[1],
      versionId: match[2],
    };
  } catch {
    return {};
  }
}

/**
 * Mendaftarkan seluruh aset mod, shader, dan resource pack dari index .mrpack ke DependencyGraph.
 */
export function registerMrpackFilesToGraph(
  graph: DependencyGraph,
  index: MrpackIndex,
  options?: { modsOnly?: boolean },
): void {
  const modsOnly = options?.modsOnly ?? false;

  for (const file of index.files) {
    if (modsOnly && !file.path.startsWith("mods/") && !file.path.toLowerCase().endsWith(".jar")) {
      continue;
    }

    const basename = path.basename(file.path);
    const baseSlug = basename.replace(/\.(jar|zip|mrpack)$/i, "").toLowerCase();
    const { projectId, versionId } = extractModrinthIdsFromUrl(file.downloads?.[0]);

    if (file.path.startsWith("shaderpacks/") || file.path.includes("/shaderpacks/")) {
      graph.registerAsset("shader", baseSlug, {
        filename: basename,
        sha512: file.hashes.sha512,
      });
    } else if (file.path.startsWith("resourcepacks/") || file.path.includes("/resourcepacks/")) {
      graph.registerAsset("resourcepack", baseSlug, {
        filename: basename,
        sha512: file.hashes.sha512,
      });
    } else if (file.path.toLowerCase().endsWith(".jar") || file.path.startsWith("mods/")) {
      graph.registerMod(baseSlug, {
        projectId: projectId ?? baseSlug,
        versionId: versionId ?? index.versionId,
        versionNumber: index.versionId,
        filename: basename,
        sha512: file.hashes.sha512,
        isRoot: true,
        dependencies: [],
      });
    }
  }
}
