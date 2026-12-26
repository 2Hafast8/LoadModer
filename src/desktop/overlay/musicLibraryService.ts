import path from "node:path";
import { existsSync, realpathSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";

export interface LocalAudioTrack {
  id: string;
  filePath: string;
  fileName: string;
  title: string;
  artist: string;
  ext: string;
  sizeBytes: number;
  folderName: string;
}

export const AUDIO_MIME_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
};

export function resolveAudioMimeType(filePath: string): string | null {
  const ext = path.extname(filePath).toLowerCase();
  return AUDIO_MIME_TYPES[ext] ?? null;
}

export function isSafeMusicPath(targetPath: string, allowedFolders: string[]): boolean {
  if (!targetPath || targetPath.includes("\0") || !Array.isArray(allowedFolders) || allowedFolders.length === 0) {
    return false;
  }
  if (!resolveAudioMimeType(targetPath)) {
    return false;
  }
  const resolveCanonical = (p: string): string => {
    const abs = path.resolve(p);
    if (existsSync(abs)) {
      try {
        return realpathSync(abs);
      } catch {}
    }
    return abs;
  };
  const normalizedTarget = resolveCanonical(targetPath);
  const targetCmp = process.platform === "win32" ? normalizedTarget.toLowerCase() : normalizedTarget;

  for (const folder of allowedFolders) {
    if (!folder || folder.includes("\0")) continue;
    const normalizedFolder = resolveCanonical(folder);
    const folderCmp =
      process.platform === "win32" ? normalizedFolder.toLowerCase() : normalizedFolder;
    const prefix = folderCmp.endsWith(path.sep) ? folderCmp : folderCmp + path.sep;
    if (targetCmp.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

/**
 * Lightweight zero-RAM filename parser ("Artist - Title.mp3" or "01. Title.flac").
 */
export function parseLightAudioTitle(filePath: string): { title: string; artist: string } {
  const base = path.basename(filePath, path.extname(filePath)).trim();
  const cleaned = base.replace(/^\d{1,3}[\s._-]+/, "").trim() || base;
  const dashIdx = cleaned.indexOf(" - ");
  if (dashIdx > 0 && dashIdx + 3 < cleaned.length) {
    return {
      artist: cleaned.slice(0, dashIdx).trim(),
      title: cleaned.slice(dashIdx + 3).trim(),
    };
  }
  return {
    title: cleaned,
    artist: "Local Audio",
  };
}

let cachedScanKey = "";
let cachedTracks: LocalAudioTrack[] = [];

export function clearMusicLibraryCache(): void {
  cachedScanKey = "";
  cachedTracks = [];
}

/**
 * Scans user-configured local music folders (up to depth 4, max 1000 tracks) without loading audio bytes into RAM.
 */
export async function scanMusicFolders(
  folders: string[],
  forceRefresh = false,
): Promise<LocalAudioTrack[]> {
  const cleanFolders = Array.from(
    new Set(folders.filter((f) => typeof f === "string" && f.trim().length > 0).map((f) => path.resolve(f))),
  );
  const scanKey = cleanFolders.join("|");
  if (!forceRefresh && scanKey === cachedScanKey && cachedTracks.length > 0) {
    return cachedTracks;
  }
  if (cleanFolders.length === 0) {
    cachedScanKey = "";
    cachedTracks = [];
    return [];
  }

  const tracks: LocalAudioTrack[] = [];
  const seenPaths = new Set<string>();
  const MAX_TRACKS = 1000;
  const MAX_DEPTH = 4;

  async function walk(dir: string, rootLabel: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || tracks.length >= MAX_TRACKS) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (tracks.length >= MAX_TRACKS) break;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, rootLabel, depth + 1);
      } else if (entry.isFile()) {
        const mime = resolveAudioMimeType(fullPath);
        if (!mime) continue;
        const key = process.platform === "win32" ? fullPath.toLowerCase() : fullPath;
        if (seenPaths.has(key)) continue;
        seenPaths.add(key);
        let sizeBytes = 0;
        try {
          const st = await stat(fullPath);
          sizeBytes = st.size;
        } catch {}
        const meta = parseLightAudioTitle(fullPath);
        tracks.push({
          id: Buffer.from(fullPath, "utf8").toString("base64url"),
          filePath: fullPath,
          fileName: entry.name,
          title: meta.title,
          artist: meta.artist,
          ext: path.extname(entry.name).toLowerCase().slice(1),
          sizeBytes,
          folderName: rootLabel,
        });
      }
    }
  }

  for (const folder of cleanFolders) {
    await walk(folder, path.basename(folder) || folder, 0);
  }

  tracks.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
  cachedScanKey = scanKey;
  cachedTracks = tracks;
  return tracks;
}
