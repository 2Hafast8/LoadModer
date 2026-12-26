import { existsSync } from "node:fs";
import { lstat, readdir, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import unzipper from "unzipper";
import { readZipBufferEntries } from "./zipReader.js";
import type {
  FlashbackConfigSnapshot,
  FlashbackMode,
  FlashbackReplayEntry,
  FlashbackStateSnapshot,
} from "./protocol.js";

const MAX_REPLAY_CACHE_ENTRIES = 200;
const MAX_METADATA_BYTES = 512 * 1024;
const MAX_ICON_BYTES = 256 * 1024;
const MAX_FALLBACK_BUFFER_ZIP_BYTES = 32 * 1024 * 1024;

const replayCache = new Map<string, FlashbackReplayEntry>();

export const DEFAULT_FLASHBACK_CONFIG: FlashbackConfigSnapshot = {
  automaticallyStart: false,
  automaticallyFinish: false,
  showRecordingToasts: true,
  quicksave: false,
  markDimensionChanges: true,
  recordFirstPerson: false,
  recordVoiceChat: true,
  useSystemFFmpeg: false,
  hasSimpleVoiceChat: false,
};

export function createDefaultFlashbackState(): FlashbackStateSnapshot {
  return {
    installed: false,
    mode: "idle",
    inWorld: false,
    recordedTicks: 0,
    chunkCount: 0,
    markerCount: 0,
    markers: [],
    worldName: "",
    replayTick: 0,
    replayTotalTicks: 0,
    replayPaused: false,
    replayTickRate: 20,
    exportProgress: 0,
    exportTotal: 0,
    exportWidth: 0,
    exportHeight: 0,
    replayFolder: "",
    supportsDistantHorizons: false,
    isBobbyLoaded: false,
    incompatibleMods: [],
    config: { ...DEFAULT_FLASHBACK_CONFIG },
  };
}

export function normalizeFlashbackMode(raw: unknown): FlashbackMode {
  return raw === "recording" ||
    raw === "paused" ||
    raw === "in-replay" ||
    raw === "exporting"
    ? raw
    : "idle";
}

export function resolveFlashbackReplaysDir(
  gameRoot: string | null | undefined,
  reportedReplayFolder?: string | null,
): string | null {
  if (typeof reportedReplayFolder === "string") {
    const trimmed = reportedReplayFolder.trim();
    if (trimmed && path.isAbsolute(trimmed)) {
      const resolved = path.resolve(trimmed);
      if (existsSync(resolved) || existsSync(path.dirname(resolved))) {
        return resolved;
      }
    }
  }
  if (typeof gameRoot === "string") {
    const trimmedRoot = gameRoot.trim();
    if (trimmedRoot) {
      return path.join(path.resolve(trimmedRoot), "flashback", "replays");
    }
  }
  return null;
}

export function resolveSafeReplayPath(replaysDir: string, fileName: string): string | null {
  if (!replaysDir || typeof replaysDir !== "string") return null;
  if (!fileName || typeof fileName !== "string") return null;
  if (
    fileName.includes("\0") ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    fileName.includes(":") ||
    path.basename(fileName) !== fileName
  ) {
    return null;
  }
  if (!fileName.toLowerCase().endsWith(".zip")) {
    return null;
  }
  const root = path.resolve(replaysDir);
  const resolved = path.resolve(root, fileName);
  const rel = path.relative(root, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.includes(path.sep)) {
    return null;
  }
  return resolved;
}

function normalizeEntryName(name: string): string {
  return name.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "").toLowerCase();
}

function cacheSet(key: string, value: FlashbackReplayEntry): void {
  if (replayCache.has(key)) {
    replayCache.delete(key);
  } else if (replayCache.size >= MAX_REPLAY_CACHE_ENTRIES) {
    const oldestKey = replayCache.keys().next().value;
    if (oldestKey !== undefined) {
      replayCache.delete(oldestKey);
    }
  }
  replayCache.set(key, value);
}

function evictCacheForPath(fullPath: string): void {
  const prefix = `${fullPath}|`;
  for (const key of replayCache.keys()) {
    if (key.startsWith(prefix)) {
      replayCache.delete(key);
    }
  }
}

async function readUnzipperEntryCapped(
  entry: unzipper.File,
  maxBytes: number,
): Promise<Buffer | null> {
  if (typeof entry.uncompressedSize === "number" && entry.uncompressedSize > maxBytes) {
    return null;
  }
  return await new Promise<Buffer | null>((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const stream = entry.stream();

    const finish = (result: Buffer | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    stream.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        stream.destroy();
        finish(null);
        return;
      }
      chunks.push(buf);
    });
    stream.on("end", () => finish(Buffer.concat(chunks, total)));
    stream.on("error", () => finish(null));
    stream.on("close", () => finish(null));
  });
}

async function readReplayZipAssets(
  fullPath: string,
  sizeBytes: number,
): Promise<{ metadataBuf: Buffer | null; iconBuf: Buffer | null }> {
  let metadataBuf: Buffer | null = null;
  let iconBuf: Buffer | null = null;

  try {
    const directory = await unzipper.Open.file(fullPath);
    for (const file of directory.files) {
      if (file.type !== "File") continue;
      const lower = normalizeEntryName(file.path);
      if (lower === "metadata.json" && !metadataBuf) {
        metadataBuf = await readUnzipperEntryCapped(file, MAX_METADATA_BYTES);
      } else if (lower === "icon.png" && !iconBuf) {
        iconBuf = await readUnzipperEntryCapped(file, MAX_ICON_BYTES);
      }
      if (metadataBuf && iconBuf) break;
    }
    return { metadataBuf, iconBuf };
  } catch {
    if (sizeBytes > MAX_FALLBACK_BUFFER_ZIP_BYTES) {
      return { metadataBuf: null, iconBuf: null };
    }
  }

  try {
    const rawZip = await readFile(fullPath);
    const entries = readZipBufferEntries(
      rawZip,
      (meta) => {
        const lower = normalizeEntryName(meta.name);
        return lower === "metadata.json" || lower === "icon.png";
      },
      { maxEntries: 2, maxUncompressedBytes: MAX_METADATA_BYTES },
    );
    for (const entry of entries) {
      const lower = normalizeEntryName(entry.name);
      if (lower === "metadata.json" && !metadataBuf && entry.data.length <= MAX_METADATA_BYTES) {
        metadataBuf = entry.data;
      } else if (lower === "icon.png" && !iconBuf && entry.data.length <= MAX_ICON_BYTES) {
        iconBuf = entry.data;
      }
    }
  } catch {
    // Corrupt or unreadable archive; return filename-only fallback entry
  }

  return { metadataBuf, iconBuf };
}

function parseReplayMetadata(
  rawBuf: Buffer,
  fallbackName: string,
): Pick<
  FlashbackReplayEntry,
  "uuid" | "name" | "worldName" | "versionString" | "totalTicks" | "durationSec" | "markerCount" | "chunkCount"
> {
  const empty = {
    uuid: "",
    name: fallbackName,
    worldName: "",
    versionString: "",
    totalTicks: 0,
    durationSec: 0,
    markerCount: 0,
    chunkCount: 0,
  };
  try {
    const parsed = JSON.parse(rawBuf.toString("utf8")) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return empty;

    const totalTicksRaw = Number(parsed.total_ticks ?? parsed.totalTicks ?? 0);
    const totalTicks = Number.isFinite(totalTicksRaw) && totalTicksRaw > 0 ? Math.round(totalTicksRaw) : 0;

    const explicitMarkers = parsed.marker_count ?? parsed.markerCount;
    let markerCount = 0;
    if (typeof explicitMarkers === "number" && Number.isFinite(explicitMarkers) && explicitMarkers > 0) {
      markerCount = Math.round(explicitMarkers);
    } else if (Array.isArray(parsed.markers)) {
      markerCount = parsed.markers.length;
    } else if (parsed.markers && typeof parsed.markers === "object") {
      markerCount = Object.keys(parsed.markers as Record<string, unknown>).length;
    }

    const explicitChunks = parsed.chunk_count ?? parsed.chunkCount;
    let chunkCount = 0;
    if (typeof explicitChunks === "number" && Number.isFinite(explicitChunks) && explicitChunks > 0) {
      chunkCount = Math.round(explicitChunks);
    } else if (Array.isArray(parsed.chunks)) {
      chunkCount = parsed.chunks.length;
    } else if (parsed.chunks && typeof parsed.chunks === "object") {
      chunkCount = Object.keys(parsed.chunks as Record<string, unknown>).length;
    }

    const rawName = typeof parsed.name === "string" ? parsed.name.trim() : "";
    const rawWorld = typeof (parsed.world_name ?? parsed.worldName) === "string"
      ? String(parsed.world_name ?? parsed.worldName).trim()
      : "";
    const rawVersion = typeof (parsed.version_string ?? parsed.versionString) === "string"
      ? String(parsed.version_string ?? parsed.versionString).trim()
      : "";

    return {
      uuid: typeof parsed.uuid === "string" ? parsed.uuid.trim() : "",
      name: rawName || fallbackName,
      worldName: rawWorld,
      versionString: rawVersion,
      totalTicks,
      durationSec: totalTicks > 0 ? Math.round((totalTicks / 20) * 10) / 10 : 0,
      markerCount,
      chunkCount,
    };
  } catch {
    return empty;
  }
}

export async function listFlashbackReplays(replaysDir: string): Promise<FlashbackReplayEntry[]> {
  if (!replaysDir || typeof replaysDir !== "string") return [];

  let dirents;
  try {
    dirents = await readdir(replaysDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const root = path.resolve(replaysDir);
  const results: FlashbackReplayEntry[] = [];

  for (const dirent of dirents) {
    if (!dirent.isFile() || !dirent.name.toLowerCase().endsWith(".zip")) continue;
    const fullPath = resolveSafeReplayPath(root, dirent.name);
    if (!fullPath) continue;

    let st;
    try {
      st = await stat(fullPath);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;

    const cacheKey = `${fullPath}|${st.mtimeMs}|${st.size}`;
    const cached = replayCache.get(cacheKey);
    if (cached) {
      // Refresh insertion order for LRU eviction
      replayCache.delete(cacheKey);
      replayCache.set(cacheKey, cached);
      results.push(cached);
      continue;
    }

    const fallbackName = dirent.name.replace(/\.zip$/i, "");
    const { metadataBuf, iconBuf } = await readReplayZipAssets(fullPath, st.size);
    const meta = metadataBuf
      ? parseReplayMetadata(metadataBuf, fallbackName)
      : {
          uuid: "",
          name: fallbackName,
          worldName: "",
          versionString: "",
          totalTicks: 0,
          durationSec: 0,
          markerCount: 0,
          chunkCount: 0,
        };

    const iconDataUrl =
      iconBuf && iconBuf.length > 0 && iconBuf.length <= MAX_ICON_BYTES
        ? `data:image/png;base64,${iconBuf.toString("base64")}`
        : null;

    const entry: FlashbackReplayEntry = {
      fileName: dirent.name,
      uuid: meta.uuid,
      name: meta.name,
      worldName: meta.worldName,
      versionString: meta.versionString,
      totalTicks: meta.totalTicks,
      durationSec: meta.durationSec,
      markerCount: meta.markerCount,
      chunkCount: meta.chunkCount,
      sizeBytes: st.size,
      modifiedAtMs: st.mtimeMs,
      iconDataUrl,
    };

    evictCacheForPath(fullPath);
    cacheSet(cacheKey, entry);
    results.push(entry);
  }

  results.sort((a, b) => b.modifiedAtMs - a.modifiedAtMs);
  return results;
}

export async function deleteFlashbackReplay(
  replaysDir: string,
  fileName: string,
): Promise<{ success: boolean; error?: string }> {
  const safePath = resolveSafeReplayPath(replaysDir, fileName);
  if (!safePath) {
    return { success: false, error: "Invalid replay file name" };
  }
  try {
    const st = await lstat(safePath);
    if (!st.isFile()) {
      return { success: false, error: "Not a regular file" };
    }
    await unlink(safePath);
    evictCacheForPath(safePath);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete replay file" };
  }
}

export function clearFlashbackReplayCache(): void {
  replayCache.clear();
}
