import path from "node:path";
import { rename } from "node:fs/promises";
import { assertMinecraftNotRunning } from "./processGuard.js";
import { scanModFiles } from "./modScanner.js";

export async function toggleModFile(
  modsDir: string,
  modQuery: string,
  enable: boolean,
  options?: { skipProcessGuard?: boolean }
): Promise<string> {
  if (!options?.skipProcessGuard) {
    await assertMinecraftNotRunning("mengubah status aktif/nonaktif mod");
  }

  const files = await scanModFiles(modsDir, { includeSubfolders: true });
  const targetSuffix = enable ? ".jar.disabled" : ".jar";
  const replaceSuffix = enable ? ".jar" : ".jar.disabled";
  const normalizedQuery = modQuery.replace(/\\/g, "/").toLowerCase();

  const candidates = files.filter((f) => f.fileName.toLowerCase().endsWith(targetSuffix));
  const match =
    candidates.find((f) => f.relativePath.toLowerCase() === normalizedQuery) ??
    candidates.find((f) => f.fileName.toLowerCase() === normalizedQuery) ??
    candidates.find((f) => f.relativePath.toLowerCase().includes(normalizedQuery));

  if (!match) {
    throw new Error(`Berkas "${modQuery}" dengan status ${enable ? "nonaktif" : "aktif"} tidak ditemukan.`);
  }

  const newFileName = match.fileName.replace(new RegExp(`\\${targetSuffix}$`, "i"), replaceSuffix);
  const newPath = path.join(path.dirname(match.fullPath), newFileName);

  await rename(match.fullPath, newPath);
  return match.subfolder ? `${match.subfolder}/${newFileName}` : newFileName;
}
