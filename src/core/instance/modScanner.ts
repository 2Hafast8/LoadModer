import path from "node:path";
import { readdir } from "node:fs/promises";

export interface ScannedModFile {
  relativePath: string;
  fileName: string;
  subfolder: string;
  fullPath: string;
  enabled: boolean;
}

export interface ScanModFilesOptions {
  includeSubfolders?: boolean;
  maxDepth?: number;
}

function toPosixPath(p: string): string {
  return p.split(path.sep).join("/");
}

/**
 * Resolves a mod file path relative to modsDir while blocking path traversal attempts.
 */
export function resolveModPathSafe(modsDir: string, relativeOrFilename: string): string {
  const rootModsDir = path.resolve(modsDir);
  const normalizedInput = relativeOrFilename.replace(/\\/g, "/").replace(/^\/+/, "");
  const resolved = path.resolve(rootModsDir, normalizedInput);
  if (!resolved.startsWith(rootModsDir + path.sep)) {
    throw new Error(`Nama berkas tidak aman (path traversal): ${relativeOrFilename}`);
  }
  return resolved;
}

/**
 * Scans modsDir for .jar and .jar.disabled files, optionally descending into subfolders.
 */
export async function scanModFiles(
  modsDir: string,
  options?: ScanModFilesOptions,
): Promise<ScannedModFile[]> {
  const includeSubfolders = options?.includeSubfolders ?? false;
  const maxDepth = options?.maxDepth ?? 6;
  const results: ScannedModFile[] = [];

  async function walk(currentDir: string, relSubfolder: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;

      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (includeSubfolders && depth < maxDepth) {
          const nextSub = relSubfolder ? `${relSubfolder}/${entry.name}` : entry.name;
          await walk(fullPath, nextSub, depth + 1);
        }
        continue;
      }

      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith(".jar") && !lower.endsWith(".jar.disabled")) continue;

      const relativePath = relSubfolder ? `${relSubfolder}/${entry.name}` : entry.name;
      results.push({
        relativePath: toPosixPath(relativePath),
        fileName: entry.name,
        subfolder: relSubfolder,
        fullPath,
        enabled: !lower.endsWith(".disabled"),
      });
    }
  }

  await walk(modsDir, "", 0);
  results.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return results;
}
