import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { mkdir, open, rename, writeFile, unlink, type FileHandle } from "node:fs/promises";
import { desktopCapturer } from "electron";

export interface CaptureSourceOption {
  id: string;
  name: string;
  type: "window" | "screen";
  isMinecraft: boolean;
  isPrimaryDisplay: boolean;
  thumbnailDataUrl: string;
}

export interface RecorderRuntimeSnapshot {
  mode: "idle" | "recording" | "clipping";
  recording: boolean;
  clipping: boolean;
  elapsedSec: number;
  clipDurationSec: number;
  activeSourceId: string;
}

export interface RecorderCommandPayload {
  type: "start-record" | "quick-clip" | "stop";
  sourceId?: string;
  fps?: number;
  bitrateMbps?: number;
  format?: "webm" | "mp4";
  captureSystemAudio?: boolean;
  captureMic?: boolean;
  cleanCapture?: boolean;
  restoreFullscreenAfterRecord?: boolean;
  durationSec?: number;
  outputDir?: string;
}

export interface RecorderResultPayload {
  kind: "recording" | "clip";
  success: boolean;
  fileName?: string;
  filePath?: string;
  sizeBytes?: number;
  error?: string;
}

const DEFAULT_RECORDER_RUNTIME_STATE: RecorderRuntimeSnapshot = {
  mode: "idle",
  recording: false,
  clipping: false,
  elapsedSec: 0,
  clipDurationSec: 0,
  activeSourceId: "",
};

let recorderRuntimeState: RecorderRuntimeSnapshot = { ...DEFAULT_RECORDER_RUNTIME_STATE };

export function getRecorderRuntimeState(): RecorderRuntimeSnapshot {
  return { ...recorderRuntimeState };
}

export function setRecorderRuntimeState(next: Partial<RecorderRuntimeSnapshot>): RecorderRuntimeSnapshot {
  const mode = next.mode ?? recorderRuntimeState.mode;
  recorderRuntimeState = {
    mode,
    recording: mode === "recording",
    clipping: mode === "clipping",
    elapsedSec: Math.max(0, Math.floor(next.elapsedSec ?? recorderRuntimeState.elapsedSec)),
    clipDurationSec: Math.max(0, Math.floor(next.clipDurationSec ?? recorderRuntimeState.clipDurationSec)),
    activeSourceId: next.activeSourceId ?? recorderRuntimeState.activeSourceId,
  };
  return { ...recorderRuntimeState };
}

export function resetRecorderRuntimeState(): RecorderRuntimeSnapshot {
  recorderRuntimeState = { ...DEFAULT_RECORDER_RUNTIME_STATE };
  return { ...recorderRuntimeState };
}

const SOURCES_CACHE_TTL_MS = 5000;
let cachedSources: { items: CaptureSourceOption[]; fetchedAt: number } | null = null;
let inflightSourcesPromise: Promise<CaptureSourceOption[]> | null = null;

interface ActiveMediaStream {
  streamId: string;
  handle: FileHandle;
  tempPath: string;
  finalPath: string;
  fileName: string;
  bytesWritten: number;
  writeChain: Promise<void>;
  closed: boolean;
}

const activeStreams = new Map<string, ActiveMediaStream>();

export function getDefaultRecordingsDir(): string {
  return path.join(os.homedir(), "Videos", "LoadModer");
}

export function clearCaptureSourcesCache(): void {
  cachedSources = null;
  inflightSourcesPromise = null;
}

export function sanitizeRecordingName(
  prefix: "recording" | "replay" | "clip",
  ext: "webm" | "mp4",
  unique = false
): string {
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
  const safeExt = ext === "mp4" ? "mp4" : "webm";
  if (!unique) {
    return `LoadModer_${prefix}_${stamp}.${safeExt}`;
  }
  const ms = String(now.getMilliseconds()).padStart(3, "0");
  const suffix = crypto.randomBytes(2).toString("hex");
  return `LoadModer_${prefix}_${stamp}-${ms}_${suffix}.${safeExt}`;
}

// Prioritize screen: (DXGI Desktop Duplication) so OpenGL Minecraft stays smooth and WDA_EXCLUDEFROMCAPTURE hides Clean Capture.
export async function listCaptureSources(options?: {
  forceRefresh?: boolean;
}): Promise<CaptureSourceOption[]> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedSources && now - cachedSources.fetchedAt < SOURCES_CACHE_TTL_MS) {
    return cachedSources.items;
  }

  if (inflightSourcesPromise) {
    return inflightSourcesPromise;
  }

  inflightSourcesPromise = (async () => {
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false,
    });

    let seenScreen = false;
    const mapped: CaptureSourceOption[] = sources.map((src) => {
      const isScreen = src.id.startsWith("screen:");
      const isMinecraft = !isScreen && /minecraft/i.test(src.name);
      const isPrimaryDisplay = isScreen && !seenScreen;
      if (isScreen) seenScreen = true;
      return {
        id: src.id,
        name: src.name,
        type: isScreen ? "screen" : "window",
        isMinecraft,
        isPrimaryDisplay,
        thumbnailDataUrl: "",
      };
    });

    mapped.sort((a, b) => {
      if (a.type !== b.type) return a.type === "screen" ? -1 : 1;
      if (a.isPrimaryDisplay !== b.isPrimaryDisplay) return a.isPrimaryDisplay ? -1 : 1;
      if (a.isMinecraft !== b.isMinecraft) return a.isMinecraft ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    cachedSources = { items: mapped, fetchedAt: Date.now() };
    return mapped;
  })();

  try {
    return await inflightSourcesPromise;
  } finally {
    inflightSourcesPromise = null;
  }
}

export async function startMediaFileStream(options: {
  kind: "recording" | "replay" | "clip";
  format: "webm" | "mp4";
  outputDir?: string;
}): Promise<{ streamId: string; fileName: string; filePath: string }> {
  const targetDir =
    options.outputDir && options.outputDir.trim()
      ? path.resolve(options.outputDir.trim())
      : getDefaultRecordingsDir();
  await mkdir(targetDir, { recursive: true });

  const fileName = sanitizeRecordingName(options.kind, options.format, true);
  const finalPath = path.join(targetDir, fileName);
  const streamId = crypto.randomUUID();
  const tempPath = `${finalPath}.${streamId.slice(0, 8)}.part`;

  const handle = await open(tempPath, "w");
  activeStreams.set(streamId, {
    streamId,
    handle,
    tempPath,
    finalPath,
    fileName,
    bytesWritten: 0,
    writeChain: Promise.resolve(),
    closed: false,
  });

  return { streamId, fileName, filePath: finalPath };
}

export async function appendMediaFileChunk(
  streamId: string,
  bytes: Uint8Array,
): Promise<{ bytesWritten: number }> {
  const stream = activeStreams.get(streamId);
  if (!stream || stream.closed) {
    throw new Error("Media file stream is not open");
  }
  const chunkBuf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (chunkBuf.length === 0) {
    return { bytesWritten: stream.bytesWritten };
  }

  stream.writeChain = stream.writeChain.then(async () => {
    if (stream.closed) return;
    await stream.handle.write(chunkBuf);
    stream.bytesWritten += chunkBuf.length;
  });

  await stream.writeChain;
  return { bytesWritten: stream.bytesWritten };
}

export async function finishMediaFileStream(
  streamId: string,
): Promise<{ filePath: string; fileName: string; sizeBytes: number }> {
  const stream = activeStreams.get(streamId);
  if (!stream) {
    throw new Error("Media file stream not found");
  }
  activeStreams.delete(streamId);

  try {
    await stream.writeChain;
  } finally {
    stream.closed = true;
    await stream.handle.close().catch(() => {});
  }

  if (stream.bytesWritten === 0) {
    await unlink(stream.tempPath).catch(() => {});
    throw new Error("No media data written");
  }

  await rename(stream.tempPath, stream.finalPath);
  return {
    filePath: stream.finalPath,
    fileName: stream.fileName,
    sizeBytes: stream.bytesWritten,
  };
}

export async function abortMediaFileStream(streamId: string): Promise<void> {
  const stream = activeStreams.get(streamId);
  if (!stream) return;
  activeStreams.delete(streamId);
  stream.closed = true;
  await stream.writeChain.catch(() => {});
  await stream.handle.close().catch(() => {});
  await unlink(stream.tempPath).catch(() => {});
}

export async function abortAllMediaFileStreams(): Promise<void> {
  const ids = Array.from(activeStreams.keys());
  await Promise.all(ids.map((id) => abortMediaFileStream(id).catch(() => {})));
}

export async function saveMediaBufferToDisk(options: {
  bytes: Uint8Array;
  kind: "recording" | "replay" | "clip";
  format: "webm" | "mp4";
  outputDir?: string;
}): Promise<{ filePath: string; fileName: string; sizeBytes: number }> {
  const targetDir =
    options.outputDir && options.outputDir.trim()
      ? path.resolve(options.outputDir.trim())
      : getDefaultRecordingsDir();
  await mkdir(targetDir, { recursive: true });

  const fileName = sanitizeRecordingName(options.kind, options.format, true);
  const finalPath = path.join(targetDir, fileName);
  const tempPath = `${finalPath}.part`;

  try {
    await writeFile(tempPath, Buffer.from(options.bytes));
    await rename(tempPath, finalPath);
  } catch (err) {
    try {
      await unlink(tempPath);
    } catch {}
    throw err;
  }

  return {
    filePath: finalPath,
    fileName,
    sizeBytes: options.bytes.byteLength,
  };
}
