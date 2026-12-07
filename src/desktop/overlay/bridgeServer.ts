import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { EventEmitter } from "node:events";
import { mkdir, rm } from "node:fs/promises";
import type { Duplex } from "node:stream";
import writeFileAtomic from "write-file-atomic";
import { APP_VERSION, GLOBAL_CONFIG_DIR } from "../../constants.js";
import {
  OVERLAY_PROTOCOL_VERSION,
  encodeRgbaFrame,
  type BridgeClientMessage,
  type BridgeServerMessage,
  type GameContextState,
  type HotswapResultRecord,
  type HudPinConfig,
  type MinecraftLaunchSpecPayload,
  type OverlayBridgeInfo,
  type OverlayInputEvent,
  type OverlayKeybind,
  type OverlayRgbaFrame,
  type OverlayTelemetry,
  type StagedModAction,
} from "./protocol.js";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_FRAME_BYTES = 16 * 1024 * 1024;

interface WsClientSession {
  id: string;
  socket: Duplex;
  authenticated: boolean;
  buffer: Buffer;
}

export interface OverlayBridgeServerOptions {
  host?: string;
  port?: number;
  bridgeInfoPath?: string;
  token?: string;
}

function encodeWsHeader(opcode: number, len: number): Buffer {
  let header: Buffer;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return header;
}

function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  return Buffer.concat([encodeWsHeader(opcode, payload.length), payload]);
}

function tryConsumeWsFrame(
  buf: Buffer,
): { opcode: number; payload: Buffer; remaining: Buffer } | null {
  if (buf.length < 2) return null;

  const first = buf[0];
  const second = buf[1];
  const opcode = first & 0x0f;
  const masked = (second & 0x80) !== 0;
  let payloadLen = second & 0x7f;
  let offset = 2;

  if (payloadLen === 126) {
    if (buf.length < offset + 2) return null;
    payloadLen = buf.readUInt16BE(offset);
    offset += 2;
  } else if (payloadLen === 127) {
    if (buf.length < offset + 8) return null;
    const bigLen = buf.readBigUInt64BE(offset);
    if (bigLen > BigInt(MAX_FRAME_BYTES)) {
      throw new Error("WebSocket frame exceeds maximum allowed size");
    }
    payloadLen = Number(bigLen);
    offset += 8;
  }

  const maskLen = masked ? 4 : 0;
  if (buf.length < offset + maskLen + payloadLen) return null;

  let payload: Buffer;
  if (masked) {
    const mask = buf.subarray(offset, offset + 4);
    offset += 4;
    payload = Buffer.allocUnsafe(payloadLen);
    for (let i = 0; i < payloadLen; i++) {
      payload[i] = buf[offset + i] ^ mask[i & 3];
    }
  } else {
    payload = Buffer.from(buf.subarray(offset, offset + payloadLen));
  }

  const remaining = buf.subarray(offset + payloadLen);
  return { opcode, payload, remaining };
}

/**
 * Localhost RFC 6455 WebSocket bridge connecting Electron offscreen overlay with LoadModer Companion Mod.
 */
export class OverlayBridgeServer extends EventEmitter {
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly bridgeInfoPath: string;
  private readonly token: string;

  private server: http.Server | null = null;
  private boundPort = 0;
  private clients = new Map<string, WsClientSession>();
  private overlayVisible = false;
  private pauseOnOpen = true;
  private overlayScale = 1.0;
  private overlayKeybind: OverlayKeybind = { key: "Tab", shift: true, ctrl: false, alt: false };
  private hudConfig: HudPinConfig = {
    pinned: false,
    position: "top-left",
    compact: true,
    showFps: true,
    showCoords: true,
    showBiome: true,
    showMemory: true,
    showClock: true,
    showPing: true,
  };
  private telemetry: OverlayTelemetry = {
    fps: 0,
    screenWidth: 1280,
    screenHeight: 720,
    updatedAt: new Date().toISOString(),
  };
  private gameContext: GameContextState = {
    mode: "homescreen",
    updatedAt: new Date().toISOString(),
  };
  private stagedQueue: StagedModAction[] = [];
  private recentHotswapResults: HotswapResultRecord[] = [];
  private hasSyncedClientResolution = false;
  private relaunchPending = false;

  constructor(options: OverlayBridgeServerOptions = {}) {
    super();
    this.host = options.host ?? "127.0.0.1";
    this.requestedPort = options.port ?? 0;
    this.bridgeInfoPath =
      options.bridgeInfoPath ?? path.join(GLOBAL_CONFIG_DIR, "overlay-bridge.json");
    this.token = options.token ?? crypto.randomBytes(32).toString("hex");
  }

  get isRunning(): boolean {
    return this.server !== null && this.boundPort > 0;
  }

  get port(): number {
    return this.boundPort;
  }

  get sessionToken(): string {
    return this.token;
  }

  get connectedClientCount(): number {
    let count = 0;
    for (const c of this.clients.values()) {
      if (c.authenticated) count++;
    }
    return count;
  }

  get context(): GameContextState {
    return { ...this.gameContext };
  }

  get isVisible(): boolean {
    return this.overlayVisible;
  }

  get isPauseOnOpen(): boolean {
    return this.pauseOnOpen;
  }

  get currentOverlayScale(): number {
    return this.overlayScale;
  }

  get currentOverlayKeybind(): OverlayKeybind {
    return { ...this.overlayKeybind };
  }

  get currentHudConfig(): HudPinConfig {
    return { ...this.hudConfig };
  }

  get currentTelemetry(): OverlayTelemetry {
    return { ...this.telemetry };
  }

  setPauseOnOpen(enabled: boolean): void {
    this.pauseOnOpen = Boolean(enabled);
    this.broadcastJson({
      type: "overlay:config",
      pauseOnOpen: this.pauseOnOpen,
      keybind: this.overlayKeybind,
    });
    this.emit("config-changed", { pauseOnOpen: this.pauseOnOpen, keybind: this.overlayKeybind });
  }

  setOverlayKeybind(keybind: OverlayKeybind): void {
    this.overlayKeybind = {
      key: keybind.key || "Tab",
      shift: Boolean(keybind.shift),
      ctrl: Boolean(keybind.ctrl),
      alt: Boolean(keybind.alt),
    };
    this.broadcastJson({
      type: "overlay:config",
      pauseOnOpen: this.pauseOnOpen,
      keybind: this.overlayKeybind,
    });
    this.emit("config-changed", { pauseOnOpen: this.pauseOnOpen, keybind: this.overlayKeybind });
  }

  setHudConfig(next: HudPinConfig): void {
    this.hudConfig = { ...next };
    this.broadcastJson({
      type: "overlay:hud-config",
      hudConfig: this.hudConfig,
    });
    this.emit("config-changed", { hudConfig: this.hudConfig });
  }

  setOverlayScale(scale: number): void {
    const clamped = Math.max(0.75, Math.min(1.4, Number(scale) || 1.0));
    this.overlayScale = Math.round(clamped * 100) / 100;
    this.emit("scale-changed", this.overlayScale);
    this.emit("config-changed", { pauseOnOpen: this.pauseOnOpen, overlayScale: this.overlayScale });
  }

  requestCloseOverlay(): void {
    this.broadcastJson({ type: "overlay:close" });
  }

  requestMinecraftRelaunch(): boolean {
    if (this.connectedClientCount === 0) return false;
    this.relaunchPending = true;
    this.broadcastJson({ type: "minecraft:relaunch" });
    return true;
  }

  getStagedQueue(): StagedModAction[] {
    return this.stagedQueue.map((item) => ({ ...item }));
  }

  getRecentHotswapResults(): HotswapResultRecord[] {
    return this.recentHotswapResults.map((item) => ({ ...item }));
  }

  async start(): Promise<OverlayBridgeInfo> {
    if (this.server) {
      return this.buildBridgeInfo();
    }

    const server = http.createServer((_req, res) => {
      res.writeHead(426, { "Content-Type": "text/plain" });
      res.end("Upgrade Required");
    });

    server.on("upgrade", (req, socket) => {
      this.handleUpgrade(req, socket);
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.requestedPort, this.host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });

    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Failed to bind overlay bridge TCP address");
    }

    this.server = server;
    this.boundPort = addr.port;

    const info = this.buildBridgeInfo();
    await mkdir(path.dirname(this.bridgeInfoPath), { recursive: true });
    await writeFileAtomic(this.bridgeInfoPath, JSON.stringify(info, null, 2) + "\n", "utf8");
    return info;
  }

  async stop(): Promise<void> {
    for (const session of this.clients.values()) {
      try {
        session.socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
        session.socket.destroy();
      } catch {}
    }
    this.clients.clear();

    if (this.server) {
      const srv = this.server;
      this.server = null;
      this.boundPort = 0;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }

    await rm(this.bridgeInfoPath, { force: true }).catch(() => {});
  }

  /**
   * Checks whether any authenticated client socket has excessive queued outbound bytes (backpressure).
   */
  hasOutboundBackpressure(maxQueuedBytes = 512 * 1024): boolean {
    for (const session of this.clients.values()) {
      if (session.authenticated && !session.socket.destroyed && session.socket.writableLength > maxQueuedBytes) {
        return true;
      }
    }
    return false;
  }

  /**
   * Broadcasts an already-encoded LMOV binary packet without intermediate Buffer.concat copies.
   */
  broadcastEncodedFrame(packet: Buffer, isFull: boolean): boolean {
    if (this.connectedClientCount === 0) return false;
    const wsHeader = encodeWsHeader(0x2, packet.length);
    let sentAny = false;
    for (const session of this.clients.values()) {
      if (!session.authenticated || session.socket.destroyed) continue;
      if (!isFull && session.socket.writableLength > 512 * 1024) {
        continue;
      }
      const corkable = session.socket as Duplex & { cork?: () => void; uncork?: () => void };
      corkable.cork?.();
      session.socket.write(wsHeader);
      session.socket.write(packet);
      corkable.uncork?.();
      sentAny = true;
    }
    return sentAny;
  }

  /**
   * Broadcasts an encoded RGBA overlay frame (full or dirty-rect) to all authenticated companion clients.
   */
  broadcastFrame(frame: OverlayRgbaFrame): boolean {
    if (this.connectedClientCount === 0) return false;
    const isFull = frame.rgba.length === frame.width * frame.height * 4;
    const packet = encodeRgbaFrame(frame);
    return this.broadcastEncodedFrame(packet, isFull);
  }

  /**
   * Triggers live reload of shaderpacks or resourcepacks (always allowed in Homescreen and In-World).
   */
  triggerAssetReload(assetType: "shader" | "resourcepack" | "all"): void {
    this.broadcastJson({ type: "assets:reload", assetType });
  }

  /**
   * Dispatches a mod hotswap action respecting the Context Guard:
   * - Homescreen (world == null): immediately dispatched to Companion Mod.
   * - In-World (world != null): queued in stagedQueue until player returns to Homescreen.
   */
  dispatchModAction(
    action: Omit<StagedModAction, "id" | "createdAt">,
  ): { appliedImmediately: boolean; entry: StagedModAction } {
    const entry: StagedModAction = {
      ...action,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };

    if (this.gameContext.mode === "homescreen" && this.connectedClientCount > 0) {
      this.broadcastJson({ type: "hotswap:apply", action: entry });
      return { appliedImmediately: true, entry };
    }

    this.stagedQueue.push(entry);
    this.broadcastJson({
      type: "hotswap:staged",
      action: entry,
      queueLength: this.stagedQueue.length,
    });
    this.emit("staged-changed", this.getStagedQueue());
    return { appliedImmediately: false, entry };
  }

  clearStagedQueue(): void {
    this.stagedQueue = [];
    this.emit("staged-changed", []);
  }

  private buildBridgeInfo(): OverlayBridgeInfo {
    return {
      protocolVersion: OVERLAY_PROTOCOL_VERSION,
      host: this.host,
      port: this.boundPort,
      token: this.token,
      pid: process.pid,
      appVersion: APP_VERSION,
      startedAt: new Date().toISOString(),
    };
  }

  private handleUpgrade(req: http.IncomingMessage, socket: Duplex): void {
    const tcpSocket = socket as Duplex & { setNoDelay?: (noDelay?: boolean) => void };
    tcpSocket.setNoDelay?.(true);

    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string" || !key.trim()) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash("sha1")
      .update(key + WS_GUID)
      .digest("base64");

    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "\r\n",
      ].join("\r\n"),
    );

    const headerToken = req.headers["x-loadmoder-token"];
    let queryToken: string | null = null;
    try {
      const parsedUrl = new URL(req.url ?? "/", `http://${this.host}`);
      queryToken = parsedUrl.searchParams.get("token");
    } catch {}

    const preAuthToken =
      typeof headerToken === "string" ? headerToken : (queryToken ?? undefined);
    const isPreAuthenticated = preAuthToken !== undefined && this.verifyToken(preAuthToken);

    const session: WsClientSession = {
      id: crypto.randomUUID(),
      socket,
      authenticated: isPreAuthenticated,
      buffer: Buffer.alloc(0),
    };
    this.clients.set(session.id, session);

    if (isPreAuthenticated) {
      this.sendJson(session, {
        type: "auth:ok",
        protocolVersion: OVERLAY_PROTOCOL_VERSION,
        context: this.context,
        stagedCount: this.stagedQueue.length,
        pauseOnOpen: this.pauseOnOpen,
        keybind: this.overlayKeybind,
        hudConfig: this.hudConfig,
      });
      this.emit("connection", { clientId: session.id, connectedCount: this.connectedClientCount });
    }

    socket.on("data", (chunk: Buffer) => {
      session.buffer = Buffer.concat([session.buffer, chunk]);
      try {
        while (true) {
          const consumed = tryConsumeWsFrame(session.buffer);
          if (!consumed) break;
          session.buffer = consumed.remaining;
          this.handleWsFrame(session, consumed.opcode, consumed.payload);
        }
      } catch {
        socket.destroy();
      }
    });

    const cleanup = () => {
      const wasAuthed = session.authenticated;
      this.clients.delete(session.id);
      if (wasAuthed) {
        this.emit("disconnect", { clientId: session.id, connectedCount: this.connectedClientCount });
      }
    };

    socket.on("close", cleanup);
    socket.on("error", cleanup);
  }

  private handleWsFrame(session: WsClientSession, opcode: number, payload: Buffer): void {
    if (opcode === 0x8) {
      session.socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
      session.socket.end();
      return;
    }
    if (opcode === 0x9) {
      session.socket.write(encodeWsFrame(0xa, payload));
      return;
    }
    if (opcode !== 0x1) return;

    let msg: BridgeClientMessage;
    try {
      msg = JSON.parse(payload.toString("utf8")) as BridgeClientMessage;
    } catch {
      return;
    }

    if (msg.type === "auth") {
      if (this.verifyToken(msg.token)) {
        session.authenticated = true;
        if (this.relaunchPending) {
          this.relaunchPending = false;
          this.recentHotswapResults = this.recentHotswapResults.filter((r) => !r.requiresRestart);
        }
        if (
          msg.mcVersion ||
          msg.loader ||
          typeof msg.enhancedHotSwap === "boolean" ||
          msg.jvmVendor
        ) {
          this.gameContext = {
            ...this.gameContext,
            mcVersion: msg.mcVersion ?? this.gameContext.mcVersion,
            loader: msg.loader ?? this.gameContext.loader,
            enhancedHotSwap:
              typeof msg.enhancedHotSwap === "boolean"
                ? msg.enhancedHotSwap
                : this.gameContext.enhancedHotSwap,
            jvmVendor: msg.jvmVendor ?? this.gameContext.jvmVendor,
            updatedAt: new Date().toISOString(),
          };
        }
        this.sendJson(session, {
          type: "auth:ok",
          protocolVersion: OVERLAY_PROTOCOL_VERSION,
          context: this.context,
          stagedCount: this.stagedQueue.length,
          pauseOnOpen: this.pauseOnOpen,
          keybind: this.overlayKeybind,
          hudConfig: this.hudConfig,
        });
        this.emit("connection", { clientId: session.id, connectedCount: this.connectedClientCount });
      } else {
        this.sendJson(session, { type: "auth:error", error: "Invalid overlay session token" });
        session.socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
        session.socket.end();
      }
      return;
    }

    if (!session.authenticated) {
      this.sendJson(session, { type: "auth:error", error: "Authentication required" });
      session.socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
      session.socket.end();
      return;
    }

    switch (msg.type) {
      case "ping":
        this.sendJson(session, { type: "pong", ts: msg.ts });
        break;
      case "overlay:visibility":
        this.overlayVisible = Boolean(msg.visible);
        this.emit("visibility", this.overlayVisible);
        this.broadcastJson({
          type: "overlay:state",
          visible: this.overlayVisible,
          context: this.context,
          stagedQueue: this.getStagedQueue(),
        });
        break;
      case "overlay:resize":
        if (msg.width > 0 && msg.height > 0) {
          const width = Math.min(3840, Math.max(320, Math.round(msg.width)));
          const height = Math.min(2160, Math.max(240, Math.round(msg.height)));
          this.hasSyncedClientResolution = true;
          this.telemetry = {
            ...this.telemetry,
            screenWidth: width,
            screenHeight: height,
            updatedAt: new Date().toISOString(),
          };
          this.emit("resize", { width, height });
          this.emit("telemetry", this.currentTelemetry);
        }
        break;
      case "overlay:telemetry": {
        const nextW =
          msg.screenWidth && msg.screenWidth > 0
            ? Math.min(3840, Math.max(320, Math.round(msg.screenWidth)))
            : this.telemetry.screenWidth;
        const nextH =
          msg.screenHeight && msg.screenHeight > 0
            ? Math.min(2160, Math.max(240, Math.round(msg.screenHeight)))
            : this.telemetry.screenHeight;
        const resChanged =
          !this.hasSyncedClientResolution ||
          nextW !== this.telemetry.screenWidth ||
          nextH !== this.telemetry.screenHeight;

        this.telemetry = {
          fps: Math.max(0, Math.round(msg.fps || 0)),
          screenWidth: nextW,
          screenHeight: nextH,
          memoryUsedMb: typeof msg.memoryUsedMb === "number" ? msg.memoryUsedMb : this.telemetry.memoryUsedMb,
          memoryMaxMb: typeof msg.memoryMaxMb === "number" ? msg.memoryMaxMb : this.telemetry.memoryMaxMb,
          memoryPercent: typeof msg.memoryPercent === "number" ? msg.memoryPercent : this.telemetry.memoryPercent,
          inWorld: typeof msg.inWorld === "boolean" ? msg.inWorld : this.telemetry.inWorld,
          x: typeof msg.x === "number" ? msg.x : undefined,
          y: typeof msg.y === "number" ? msg.y : undefined,
          z: typeof msg.z === "number" ? msg.z : undefined,
          facing: typeof msg.facing === "string" ? msg.facing : undefined,
          biome: typeof msg.biome === "string" ? msg.biome : undefined,
          dimension: typeof msg.dimension === "string" ? msg.dimension : undefined,
          day: typeof msg.day === "number" ? msg.day : undefined,
          timeFormatted: typeof msg.timeFormatted === "string" ? msg.timeFormatted : undefined,
          isDay: typeof msg.isDay === "boolean" ? msg.isDay : undefined,
          pingMs: typeof msg.pingMs === "number" ? msg.pingMs : undefined,
          entityCount: typeof msg.entityCount === "number" ? msg.entityCount : undefined,
          updatedAt: new Date().toISOString(),
        };
        if (resChanged && msg.screenWidth && msg.screenHeight) {
          this.hasSyncedClientResolution = true;
          this.emit("resize", { width: nextW, height: nextH });
        }
        this.emit("telemetry", this.currentTelemetry);
        break;
      }
      case "overlay:input":
        this.emit("input", msg.event as OverlayInputEvent);
        break;
      case "overlay:config-sync": {
        if (typeof msg.pauseOnOpen === "boolean") {
          this.pauseOnOpen = msg.pauseOnOpen;
        }
        if (msg.keybind && typeof msg.keybind.key === "string" && msg.keybind.key.trim()) {
          this.overlayKeybind = {
            key: msg.keybind.key.trim(),
            shift: Boolean(msg.keybind.shift),
            ctrl: Boolean(msg.keybind.ctrl),
            alt: Boolean(msg.keybind.alt),
          };
        }
        if (msg.hudConfig && typeof msg.hudConfig === "object") {
          const pos = msg.hudConfig.position;
          const validPos =
            pos === "top-right" || pos === "bottom-left" || pos === "bottom-right"
              ? pos
              : "top-left";
          this.hudConfig = {
            pinned: Boolean(msg.hudConfig.pinned),
            position: validPos,
            compact: msg.hudConfig.compact !== false,
            showFps: msg.hudConfig.showFps !== false,
            showCoords: msg.hudConfig.showCoords !== false,
            showBiome: msg.hudConfig.showBiome !== false,
            showMemory: msg.hudConfig.showMemory !== false,
            showClock: msg.hudConfig.showClock !== false,
            showPing: msg.hudConfig.showPing !== false,
          };
        }
        this.emit("config-synced-from-client", {
          pauseOnOpen: this.pauseOnOpen,
          keybind: { ...this.overlayKeybind },
          hudConfig: { ...this.hudConfig },
        });
        this.emit("config-changed", {
          pauseOnOpen: this.pauseOnOpen,
          keybind: { ...this.overlayKeybind },
          hudConfig: { ...this.hudConfig },
        });
        break;
      }
      case "minecraft:relaunch-spec": {
        const spec: MinecraftLaunchSpecPayload = {
          pid: Number(msg.pid) || 0,
          javaExe: String(msg.javaExe || ""),
          vmArgs: Array.isArray(msg.vmArgs) ? msg.vmArgs.map(String) : [],
          classPath: String(msg.classPath || ""),
          mainClass: String(msg.mainClass || ""),
          gameArgs: Array.isArray(msg.gameArgs) ? msg.gameArgs.map(String) : [],
          workDir: String(msg.workDir || ""),
        };
        if (spec.javaExe && spec.mainClass) {
          this.relaunchPending = true;
          this.emit("relaunch-spec", spec);
        }
        break;
      }
      case "game:context": {
        const previousMode = this.gameContext.mode;
        this.gameContext = {
          mode: msg.mode,
          mcVersion: msg.mcVersion ?? this.gameContext.mcVersion,
          loader: msg.loader ?? this.gameContext.loader,
          worldName: msg.worldName,
          enhancedHotSwap:
            typeof msg.enhancedHotSwap === "boolean"
              ? msg.enhancedHotSwap
              : this.gameContext.enhancedHotSwap,
          jvmVendor: msg.jvmVendor ?? this.gameContext.jvmVendor,
          updatedAt: new Date().toISOString(),
        };
        this.emit("context", this.context);

        if (previousMode === "in_world" && msg.mode === "homescreen" && this.stagedQueue.length > 0) {
          const pending = [...this.stagedQueue];
          this.stagedQueue = [];
          for (const entry of pending) {
            this.broadcastJson({ type: "hotswap:apply", action: entry });
          }
          this.emit("staged-changed", []);
        }
        break;
      }
      case "hotswap:result": {
        const record: HotswapResultRecord = {
          actionId: msg.actionId,
          action: msg.action,
          target: msg.target,
          success: Boolean(msg.success),
          requiresRestart: msg.requiresRestart,
          loadedModIds: msg.loadedModIds,
          rolledBack: msg.rolledBack,
          error: msg.error,
          timestamp: new Date().toISOString(),
        };
        this.recentHotswapResults = [record, ...this.recentHotswapResults].slice(0, 15);
        this.emit("hotswap-result", record);
        break;
      }
    }
  }

  private verifyToken(candidate: string): boolean {
    const a = Buffer.from(candidate, "utf8");
    const b = Buffer.from(this.token, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private sendJson(session: WsClientSession, payload: BridgeServerMessage): void {
    if (session.socket.destroyed) return;
    session.socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(payload), "utf8")));
  }

  private broadcastJson(payload: BridgeServerMessage): void {
    const frame = encodeWsFrame(0x1, Buffer.from(JSON.stringify(payload), "utf8"));
    for (const session of this.clients.values()) {
      if (session.authenticated && !session.socket.destroyed) {
        session.socket.write(frame);
      }
    }
  }
}
