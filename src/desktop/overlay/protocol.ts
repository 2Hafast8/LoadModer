export const OVERLAY_FRAME_MAGIC = Buffer.from("LMOV", "ascii");
export const OVERLAY_FRAME_HEADER_BYTES = 28;
export const OVERLAY_PROTOCOL_VERSION = 1;

export type GameContextMode = "homescreen" | "in_world";

export interface GameContextState {
  mode: GameContextMode;
  mcVersion?: string;
  loader?: string;
  worldName?: string;
  enhancedHotSwap?: boolean;
  jvmVendor?: string;
  updatedAt: string;
}

export interface OverlayBridgeInfo {
  protocolVersion: number;
  host: string;
  port: number;
  token: string;
  pid: number;
  appVersion: string;
  startedAt: string;
}

export interface OverlayRgbaFrame {
  width: number;
  height: number;
  dirtyX: number;
  dirtyY: number;
  dirtyWidth: number;
  dirtyHeight: number;
  rgba: Buffer;
}

export type OverlayMouseButton = "left" | "middle" | "right";

export type OverlayInputEvent =
  | { type: "mouseMove"; x: number; y: number; xNorm?: number; yNorm?: number }
  | { type: "mouseDown"; x: number; y: number; xNorm?: number; yNorm?: number; button: OverlayMouseButton; clickCount?: number }
  | { type: "mouseUp"; x: number; y: number; xNorm?: number; yNorm?: number; button: OverlayMouseButton; clickCount?: number }
  | { type: "mouseWheel"; x: number; y: number; xNorm?: number; yNorm?: number; deltaX: number; deltaY: number }
  | { type: "keyDown"; keyCode: string; modifiers?: string[] }
  | { type: "keyUp"; keyCode: string; modifiers?: string[] }
  | { type: "char"; keyCode: string; modifiers?: string[] };

export type HudCornerPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface HudPinConfig {
  pinned: boolean;
  position: HudCornerPosition;
  compact: boolean;
  showFps: boolean;
  showCoords: boolean;
  showBiome: boolean;
  showMemory: boolean;
  showClock: boolean;
  showPing: boolean;
}

export interface OverlayTelemetry {
  fps: number;
  screenWidth: number;
  screenHeight: number;
  memoryUsedMb?: number;
  memoryMaxMb?: number;
  memoryPercent?: number;
  inWorld?: boolean;
  x?: number;
  y?: number;
  z?: number;
  facing?: string;
  biome?: string;
  dimension?: string;
  day?: number;
  timeFormatted?: string;
  isDay?: boolean;
  pingMs?: number;
  entityCount?: number;
  updatedAt: string;
}

export interface StagedModAction {
  id: string;
  action: "install" | "update" | "toggle" | "remove";
  target: string;
  targetPaths?: string[];
  oldTargetPath?: string;
  enable?: boolean;
  createdAt: string;
  reason: string;
}

export interface HotswapResultRecord {
  actionId: string;
  action?: "install" | "update" | "toggle" | "remove";
  target?: string;
  success: boolean;
  requiresRestart?: boolean;
  loadedModIds?: string[];
  rolledBack?: boolean;
  error?: string;
  timestamp: string;
}

export interface OverlayKeybind {
  key: string;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

export interface MinecraftLaunchSpecPayload {
  pid: number;
  javaExe: string;
  vmArgs: string[];
  classPath: string;
  mainClass: string;
  gameArgs: string[];
  workDir: string;
}

export type BridgeClientMessage =
  | { type: "auth"; token: string; mcVersion?: string; loader?: string; enhancedHotSwap?: boolean; jvmVendor?: string }
  | {
      type: "game:context";
      mode: GameContextMode;
      mcVersion?: string;
      loader?: string;
      worldName?: string;
      enhancedHotSwap?: boolean;
      jvmVendor?: string;
    }
  | { type: "overlay:visibility"; visible: boolean }
  | { type: "overlay:resize"; width: number; height: number }
  | {
      type: "overlay:telemetry";
      fps: number;
      screenWidth?: number;
      screenHeight?: number;
      memoryUsedMb?: number;
      memoryMaxMb?: number;
      memoryPercent?: number;
      inWorld?: boolean;
      x?: number;
      y?: number;
      z?: number;
      facing?: string;
      biome?: string;
      dimension?: string;
      day?: number;
      timeFormatted?: string;
      isDay?: boolean;
      pingMs?: number;
      entityCount?: number;
    }
  | { type: "overlay:input"; event: OverlayInputEvent }
  | { type: "overlay:config-sync"; pauseOnOpen?: boolean; keybind?: OverlayKeybind; hudConfig?: HudPinConfig }
  | ({ type: "minecraft:relaunch-spec" } & MinecraftLaunchSpecPayload)
  | {
      type: "hotswap:result";
      actionId: string;
      action?: "install" | "update" | "toggle" | "remove";
      target?: string;
      success: boolean;
      requiresRestart?: boolean;
      loadedModIds?: string[];
      rolledBack?: boolean;
      error?: string;
    }
  | { type: "ping"; ts?: number };

export type BridgeServerMessage =
  | {
      type: "auth:ok";
      protocolVersion: number;
      context: GameContextState;
      stagedCount: number;
      pauseOnOpen: boolean;
      keybind: OverlayKeybind;
      hudConfig?: HudPinConfig;
    }
  | { type: "auth:error"; error: string }
  | { type: "assets:reload"; assetType: "shader" | "resourcepack" | "all" }
  | { type: "hotswap:apply"; action: StagedModAction }
  | { type: "hotswap:staged"; action: StagedModAction; queueLength: number }
  | { type: "overlay:config"; pauseOnOpen: boolean; keybind: OverlayKeybind }
  | { type: "overlay:hud-config"; hudConfig: HudPinConfig }
  | { type: "overlay:close" }
  | { type: "minecraft:relaunch" }
  | { type: "overlay:state"; visible: boolean; context: GameContextState; stagedQueue: StagedModAction[] }
  | { type: "pong"; ts?: number };

/**
 * Fast 32-bit BGRA-to-RGBA pixel conversion (4 bytes per iteration on little-endian hosts).
 */
export function bgraToRgba(bgra: Buffer): Buffer {
  const out = Buffer.allocUnsafe(bgra.length);
  const pixelCount = bgra.length >>> 2;

  if ((bgra.byteOffset & 3) === 0 && (out.byteOffset & 3) === 0) {
    const src = new Uint32Array(bgra.buffer, bgra.byteOffset, pixelCount);
    const dst = new Uint32Array(out.buffer, out.byteOffset, pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      const px = src[i];
      dst[i] = (px & 0xff00ff00) | ((px & 0x00ff0000) >>> 16) | ((px & 0x000000ff) << 16);
    }
    return out;
  }

  for (let i = 0; i + 3 < bgra.length; i += 4) {
    out[i] = bgra[i + 2];
    out[i + 1] = bgra[i + 1];
    out[i + 2] = bgra[i];
    out[i + 3] = bgra[i + 3];
  }
  return out;
}

/**
 * Extracts and converts only the dirty sub-rectangle from a full BGRA bitmap into tightly-packed RGBA bytes.
 */
export function extractDirtyRgba(
  fullBgra: Buffer,
  fullWidth: number,
  dirtyX: number,
  dirtyY: number,
  dirtyWidth: number,
  dirtyHeight: number,
): Buffer {
  const out = Buffer.allocUnsafe(dirtyWidth * dirtyHeight * 4);
  const aligned = (fullBgra.byteOffset & 3) === 0 && (out.byteOffset & 3) === 0;

  if (aligned) {
    const src32 = new Uint32Array(fullBgra.buffer, fullBgra.byteOffset, fullBgra.length >>> 2);
    const dst32 = new Uint32Array(out.buffer, out.byteOffset, dirtyWidth * dirtyHeight);
    let dstIdx = 0;
    for (let row = 0; row < dirtyHeight; row++) {
      let srcIdx = (dirtyY + row) * fullWidth + dirtyX;
      for (let col = 0; col < dirtyWidth; col++) {
        const px = src32[srcIdx++];
        dst32[dstIdx++] = (px & 0xff00ff00) | ((px & 0x00ff0000) >>> 16) | ((px & 0x000000ff) << 16);
      }
    }
    return out;
  }

  let dstOff = 0;
  for (let row = 0; row < dirtyHeight; row++) {
    let srcOff = ((dirtyY + row) * fullWidth + dirtyX) * 4;
    for (let col = 0; col < dirtyWidth; col++) {
      out[dstOff++] = fullBgra[srcOff + 2];
      out[dstOff++] = fullBgra[srcOff + 1];
      out[dstOff++] = fullBgra[srcOff];
      out[dstOff++] = fullBgra[srcOff + 3];
      srcOff += 4;
    }
  }
  return out;
}

/**
 * Encodes a full or partial dirty-rect RGBA frame into the binary LMOV wire format (28-byte big-endian header + RGBA payload).
 */
export function encodeRgbaFrame(frame: OverlayRgbaFrame): Buffer {
  const fullLen = frame.width * frame.height * 4;
  const dirtyLen = frame.dirtyWidth * frame.dirtyHeight * 4;
  const isFull = frame.rgba.length === fullLen;
  const isPartial =
    frame.dirtyWidth > 0 &&
    frame.dirtyHeight > 0 &&
    frame.dirtyX >= 0 &&
    frame.dirtyY >= 0 &&
    frame.dirtyX + frame.dirtyWidth <= frame.width &&
    frame.dirtyY + frame.dirtyHeight <= frame.height &&
    frame.rgba.length === dirtyLen;

  if (!isFull && !isPartial) {
    throw new Error(
      `Invalid RGBA buffer length: expected ${fullLen} (full) or ${dirtyLen} (dirty) bytes, got ${frame.rgba.length}`,
    );
  }

  const header = Buffer.allocUnsafe(OVERLAY_FRAME_HEADER_BYTES);
  OVERLAY_FRAME_MAGIC.copy(header, 0);
  header.writeUInt32BE(frame.width, 4);
  header.writeUInt32BE(frame.height, 8);
  header.writeUInt32BE(frame.dirtyX, 12);
  header.writeUInt32BE(frame.dirtyY, 16);
  header.writeUInt32BE(frame.dirtyWidth, 20);
  header.writeUInt32BE(frame.dirtyHeight, 24);
  return Buffer.concat([header, frame.rgba]);
}

/**
 * Encodes a full or dirty sub-rectangle directly from a BGRA bitmap into a pre-allocated target buffer
 * (28-byte LMOV header + tightly packed RGBA payload) with zero intermediate allocations.
 */
export function writeEncodedRgbaFrameInto(
  target: Buffer,
  fullBgra: Buffer,
  fullWidth: number,
  fullHeight: number,
  dirtyX: number,
  dirtyY: number,
  dirtyWidth: number,
  dirtyHeight: number,
): number {
  const payloadBytes = dirtyWidth * dirtyHeight * 4;
  const totalBytes = OVERLAY_FRAME_HEADER_BYTES + payloadBytes;
  if (target.length < totalBytes) {
    throw new Error(`Target buffer too small: need ${totalBytes} bytes, got ${target.length}`);
  }

  OVERLAY_FRAME_MAGIC.copy(target, 0);
  target.writeUInt32BE(fullWidth, 4);
  target.writeUInt32BE(fullHeight, 8);
  target.writeUInt32BE(dirtyX, 12);
  target.writeUInt32BE(dirtyY, 16);
  target.writeUInt32BE(dirtyWidth, 20);
  target.writeUInt32BE(dirtyHeight, 24);

  const isFullRect =
    dirtyX === 0 && dirtyY === 0 && dirtyWidth === fullWidth && dirtyHeight === fullHeight;
  const dstByteOffset = target.byteOffset + OVERLAY_FRAME_HEADER_BYTES;
  const aligned = (fullBgra.byteOffset & 3) === 0 && (dstByteOffset & 3) === 0;

  if (aligned) {
    const src32 = new Uint32Array(fullBgra.buffer, fullBgra.byteOffset, fullBgra.length >>> 2);
    const dst32 = new Uint32Array(target.buffer, dstByteOffset, dirtyWidth * dirtyHeight);
    if (isFullRect) {
      const count = fullWidth * fullHeight;
      for (let i = 0; i < count; i++) {
        const px = src32[i];
        dst32[i] = (px & 0xff00ff00) | ((px & 0x00ff0000) >>> 16) | ((px & 0x000000ff) << 16);
      }
      return totalBytes;
    }
    let dstIdx = 0;
    for (let row = 0; row < dirtyHeight; row++) {
      let srcIdx = (dirtyY + row) * fullWidth + dirtyX;
      for (let col = 0; col < dirtyWidth; col++) {
        const px = src32[srcIdx++];
        dst32[dstIdx++] = (px & 0xff00ff00) | ((px & 0x00ff0000) >>> 16) | ((px & 0x000000ff) << 16);
      }
    }
    return totalBytes;
  }

  let dstOff = OVERLAY_FRAME_HEADER_BYTES;
  for (let row = 0; row < dirtyHeight; row++) {
    let srcOff = ((dirtyY + row) * fullWidth + dirtyX) * 4;
    for (let col = 0; col < dirtyWidth; col++) {
      target[dstOff++] = fullBgra[srcOff + 2];
      target[dstOff++] = fullBgra[srcOff + 1];
      target[dstOff++] = fullBgra[srcOff];
      target[dstOff++] = fullBgra[srcOff + 3];
      srcOff += 4;
    }
  }
  return totalBytes;
}

/**
 * Decodes a binary LMOV frame packet (full or partial dirty-rect) back into metadata and RGBA pixel bytes.
 */
export function decodeRgbaFrame(packet: Buffer): OverlayRgbaFrame {
  if (packet.length < OVERLAY_FRAME_HEADER_BYTES) {
    throw new Error("Overlay frame packet too short");
  }
  if (!packet.subarray(0, 4).equals(OVERLAY_FRAME_MAGIC)) {
    throw new Error("Invalid overlay frame magic header");
  }

  const width = packet.readUInt32BE(4);
  const height = packet.readUInt32BE(8);
  const dirtyX = packet.readUInt32BE(12);
  const dirtyY = packet.readUInt32BE(16);
  const dirtyWidth = packet.readUInt32BE(20);
  const dirtyHeight = packet.readUInt32BE(24);
  const rgba = packet.subarray(OVERLAY_FRAME_HEADER_BYTES);

  const fullLen = width * height * 4;
  const dirtyLen = dirtyWidth * dirtyHeight * 4;
  const isFull = rgba.length === fullLen;
  const isPartial =
    dirtyWidth > 0 &&
    dirtyHeight > 0 &&
    dirtyX + dirtyWidth <= width &&
    dirtyY + dirtyHeight <= height &&
    rgba.length === dirtyLen;

  if (!isFull && !isPartial) {
    throw new Error(
      `Corrupt overlay frame payload: expected ${fullLen} or ${dirtyLen} bytes, got ${rgba.length}`,
    );
  }

  return { width, height, dirtyX, dirtyY, dirtyWidth, dirtyHeight, rgba };
}

export interface OverlayRenderGeometry {
  dipWidth: number;
  dipHeight: number;
  zoomFactor: number;
}

/**
 * Computes consistent offscreen DIP dimensions and Chromium zoom factor across arbitrary
 * Minecraft window resolutions and OS display DPI scale factors, preserving a ~900px CSS baseline.
 */
export function computeOverlayRenderGeometry(
  mcWidth: number,
  mcHeight: number,
  userScale = 1.0,
  displayScaleFactor = 1.0,
): OverlayRenderGeometry {
  const safeMcW = Math.max(640, Math.round(mcWidth || 1280));
  const safeMcH = Math.max(360, Math.round(mcHeight || 720));
  const safeDpi = Math.max(1.0, Math.min(3.0, displayScaleFactor || 1.0));
  const safeScale = Math.max(0.75, Math.min(1.4, userScale || 1.0));

  const maxPhysW = 1920;
  const maxPhysH = 1080;
  const fitRatio = Math.min(1, maxPhysW / safeMcW, maxPhysH / safeMcH);
  const physW = Math.max(640, Math.round(safeMcW * fitRatio));
  const physH = Math.max(360, Math.round(safeMcH * fitRatio));

  const dipWidth = Math.max(320, Math.round(physW / safeDpi));
  const dipHeight = Math.max(240, Math.round(physH / safeDpi));
  const rawZoom = (dipHeight / 900) * safeScale;
  const zoomFactor = Math.round(Math.max(0.55, Math.min(1.5, rawZoom)) * 1000) / 1000;

  return { dipWidth, dipHeight, zoomFactor };
}

export function resolveMouseCoordinates(
  event: { x: number; y: number; xNorm?: number; yNorm?: number },
  dipWidth: number,
  dipHeight: number,
): { x: number; y: number } {
  if (
    typeof event.xNorm === "number" &&
    Number.isFinite(event.xNorm) &&
    typeof event.yNorm === "number" &&
    Number.isFinite(event.yNorm)
  ) {
    const cx = Math.max(0, Math.min(1, event.xNorm));
    const cy = Math.max(0, Math.min(1, event.yNorm));
    return {
      x: Math.max(0, Math.min(dipWidth - 1, Math.round(cx * dipWidth))),
      y: Math.max(0, Math.min(dipHeight - 1, Math.round(cy * dipHeight))),
    };
  }
  return {
    x: Math.max(0, Math.min(dipWidth - 1, Math.round(event.x))),
    y: Math.max(0, Math.min(dipHeight - 1, Math.round(event.y))),
  };
}
