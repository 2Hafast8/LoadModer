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
  type ActiveWaypointSyncPayload,
  type BridgeClientMessage,
  type BridgeServerMessage,
  type ChatHistoryConfig,
  type ChatHistoryEntry,
  type CompatCapabilities,
  type FlashbackActionPayload,
  type FlashbackConfigSnapshot,
  type FlashbackMarkerSummary,
  type FlashbackStateSnapshot,
  type GameContextState,
  type GameDisplayState,
  type HotswapResultRecord,
  type HudPinConfig,
  type LagDiagnosticsSnapshot,
  type MinecraftLaunchSpecPayload,
  type MusicHudConfig,
  type MusicHudSyncPayload,
  type OverlayBlurMode,
  type OverlayBridgeInfo,
  type OverlayInputEvent,
  type OverlayKeybind,
  type OverlayRenderMode,
  type OverlayRenderModePreference,
  type OverlayRgbaFrame,
  type OverlayTelemetry,
  type PowerProfileId,
  type PrivacyGuardConfig,
  type RadialActionId,
  type RadialWheelRuntimeState,
  type ServerInfoSnapshot,
  type SimpleVoiceChatState,
  type StagedModAction,
  type StreamChatHudConfig,
  type StreamChatHudMessagePayload,
  type SvcActionPayload,
  type VoiceHudConfig,
  type WaypointHudConfig,
} from "./protocol.js";
import { createDefaultFlashbackState, normalizeFlashbackMode } from "./flashbackService.js";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_FRAME_BYTES = 16 * 1024 * 1024;

interface WsClientSession {
  id: string;
  socket: Duplex;
  authenticated: boolean;
  buffer: Buffer;
  fragOpcode: number | null;
  fragChunks: Buffer[];
  fragBytes: number;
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
): { fin: boolean; opcode: number; payload: Buffer; remaining: Buffer } | null {
  if (buf.length < 2) return null;

  const first = buf[0];
  const second = buf[1];
  const fin = (first & 0x80) !== 0;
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
  return { fin, opcode, payload, remaining };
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
  private streamChatHud: StreamChatHudConfig = {
    pinned: false,
    position: "bottom-right",
    compact: true,
    maxMessages: 6,
  };
  private voiceHud: VoiceHudConfig = {
    pinned: false,
    position: "bottom-left",
    compact: true,
    showGroup: true,
    showSpeakers: true,
  };
  private musicHud: MusicHudConfig = {
    pinned: false,
    position: "bottom-center",
    compact: true,
    showLyrics: true,
    style: "floating",
    world3dMode: "camera",
    scale: 1.0,
    maxWidth: "auto",
  };
  private waypointHud: WaypointHudConfig = {
    pinned: false,
    position: "top-right",
    compact: true,
    autoDeathPin: true,
    activeWaypointId: "",
  };
  private activeWaypointTarget: ActiveWaypointSyncPayload = {
    active: false,
    id: "",
    name: "",
    x: 0,
    y: 64,
    z: 0,
    dimension: "overworld",
    color: "#34D399",
  };
  private chatHistoryConfig: ChatHistoryConfig = {
    mentionAlertEnabled: true,
    mentionKeywords: [],
  };
  private autoMuteGameMusic = true;
  private svcState: SimpleVoiceChatState = {
    installed: false,
    connected: false,
    muted: false,
    deafened: false,
    speakingSelf: false,
    masterVolume: 1.0,
    group: null,
    speakers: [],
    players: [],
    updatedAt: new Date().toISOString(),
  };
  private flashbackState: FlashbackStateSnapshot = createDefaultFlashbackState();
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
  private privacyGuard: PrivacyGuardConfig = {
    enabled: false,
    streamerMode: false,
    autoOnRecord: false,
    censorServerIp: true,
    censorCoords: true,
    censorWorldName: true,
    censorChatAndPlayers: false,
  };
  private radialKeybind: OverlayKeybind = { key: "Q", shift: false, ctrl: false, alt: true };
  private radialSlots: RadialActionId[] = [
    "record-toggle",
    "save-replay",
    "screenshot",
    "privacy-toggle",
    "mute-svc",
    "perf-toggle",
    "reload-shaders",
    "open-apps",
  ];
  private cleanCaptureActive = false;
  private renderMode: OverlayRenderMode = "native";
  private powerProfile: PowerProfileId = "balanced";
  private overlayRenderModePreference: OverlayRenderModePreference = "auto";
  private blurMode: OverlayBlurMode = "auto";
  private overlayEnabled = true;
  private world3dLyricsEnabled = false;
  private compatCapabilities: CompatCapabilities | null = null;
  private displayState: GameDisplayState = {
    fullscreen: false,
    updatedAt: new Date().toISOString(),
  };
  private radialState: RadialWheelRuntimeState = {
    open: false,
    updatedAt: new Date().toISOString(),
  };
  private hasSyncedClientResolution = false;
  private relaunchPending = false;
  private pendingRequests = new Map<
    string,
    {
      resolve: (payload: any) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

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

  get currentStreamChatHud(): StreamChatHudConfig {
    return { ...this.streamChatHud };
  }

  get currentTelemetry(): OverlayTelemetry {
    return { ...this.telemetry };
  }

  get currentPrivacyGuard(): PrivacyGuardConfig {
    return { ...this.privacyGuard };
  }

  get currentRadialKeybind(): OverlayKeybind {
    return { ...this.radialKeybind };
  }

  get isCleanCaptureActive(): boolean {
    return this.cleanCaptureActive;
  }

  get currentRenderMode(): OverlayRenderMode {
    return this.renderMode;
  }

  get currentPowerProfile(): PowerProfileId {
    return this.powerProfile;
  }

  get currentDisplayState(): GameDisplayState {
    return { ...this.displayState };
  }

  get currentRadialState(): RadialWheelRuntimeState {
    return { ...this.radialState };
  }

  get currentCompatCapabilities(): CompatCapabilities | null {
    return this.compatCapabilities ? { ...this.compatCapabilities } : null;
  }

  get isWorld3dLyricsEnabled(): boolean {
    return this.world3dLyricsEnabled;
  }

  setWorld3dLyricsEnabled(enabled: boolean): void {
    this.world3dLyricsEnabled = Boolean(enabled);
    this.broadcastJson({
      type: "overlay:world3d-lyrics-config",
      enabled: this.world3dLyricsEnabled,
    });
    this.emit("config-changed", { world3dLyricsEnabled: this.world3dLyricsEnabled });
  }

  sendKillSwitch(enabled: boolean): void {
    this.overlayEnabled = Boolean(enabled);
    this.broadcastJson({
      type: "overlay:kill-switch",
      enabled: this.overlayEnabled,
    });
  }

  setPrivacyGuard(next: PrivacyGuardConfig): void {
    this.privacyGuard = { ...next };
    this.broadcastJson({
      type: "overlay:privacy-config",
      privacyGuard: this.privacyGuard,
    });
    this.emit("config-changed", { privacyGuard: this.privacyGuard });
  }

  setRadialKeybind(keybind: OverlayKeybind, slots?: RadialActionId[]): void {
    this.radialKeybind = {
      key: keybind.key || "Q",
      shift: Boolean(keybind.shift),
      ctrl: Boolean(keybind.ctrl),
      alt: Boolean(keybind.alt),
    };
    if (Array.isArray(slots) && slots.length > 0) {
      this.radialSlots = slots.slice(0, 8);
    }
    this.broadcastJson({
      type: "overlay:radial-config",
      keybind: this.radialKeybind,
      slots: this.radialSlots,
    });
    this.emit("config-changed", {
      radialKeybind: this.radialKeybind,
      radialSlots: [...this.radialSlots],
    });
  }

  setCleanCaptureActive(active: boolean): void {
    this.cleanCaptureActive = Boolean(active);
    this.broadcastJson({
      type: "overlay:clean-capture",
      active: this.cleanCaptureActive,
    });
    this.emit("clean-capture-changed", this.cleanCaptureActive);
  }

  setRenderMode(
    mode: OverlayRenderMode,
    powerProfile?: PowerProfileId,
    overlayRenderMode?: OverlayRenderModePreference,
    blurMode?: OverlayBlurMode
  ): void {
    const nextMode: OverlayRenderMode = mode === "osr" ? "osr" : "native";
    const nextProfile: PowerProfileId = powerProfile ?? this.powerProfile;
    const nextRenderPref: OverlayRenderModePreference =
      overlayRenderMode ?? this.overlayRenderModePreference;
    const nextBlur: OverlayBlurMode = blurMode ?? this.blurMode;
    if (
      this.renderMode === nextMode &&
      this.powerProfile === nextProfile &&
      this.overlayRenderModePreference === nextRenderPref &&
      this.blurMode === nextBlur
    ) {
      return;
    }
    this.renderMode = nextMode;
    this.powerProfile = nextProfile;
    this.overlayRenderModePreference = nextRenderPref;
    this.blurMode = nextBlur;
    this.broadcastJson({
      type: "overlay:render-mode",
      mode: this.renderMode,
      powerProfile: this.powerProfile,
      overlayRenderMode: this.overlayRenderModePreference,
      blurMode: this.blurMode,
    });
    this.emit("render-mode-changed", {
      mode: this.renderMode,
      powerProfile: this.powerProfile,
      overlayRenderMode: this.overlayRenderModePreference,
      blurMode: this.blurMode,
    });
  }

  requestDisplayMode(mode: "borderless-for-capture" | "restore-fullscreen"): boolean {
    if (this.connectedClientCount === 0) return false;
    this.broadcastJson({ type: "overlay:display-mode", mode });
    return true;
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

  setStreamChatHudConfig(next: StreamChatHudConfig): void {
    const clampedMax = Math.max(3, Math.min(10, Math.round(Number(next.maxMessages) || 6)));
    this.streamChatHud = {
      pinned: Boolean(next.pinned),
      position:
        next.position === "top-left" ||
        next.position === "top-right" ||
        next.position === "bottom-left" ||
        next.position === "bottom-right"
          ? next.position
          : "bottom-right",
      compact: next.compact !== false,
      maxMessages: clampedMax,
    };
    this.broadcastJson({
      type: "overlay:stream-chat-config",
      config: this.streamChatHud,
    });
    this.emit("config-changed", { streamChatHud: this.streamChatHud });
  }

  get currentVoiceHudConfig(): VoiceHudConfig {
    return { ...this.voiceHud };
  }

  get currentSvcState(): SimpleVoiceChatState {
    return {
      ...this.svcState,
      group: this.svcState.group ? { ...this.svcState.group } : null,
      speakers: [...this.svcState.speakers],
      players: this.svcState.players.map((p) => ({ ...p })),
    };
  }

  get currentFlashbackState(): FlashbackStateSnapshot {
    return {
      ...this.flashbackState,
      markers: this.flashbackState.markers.map((m) => ({ ...m })),
      incompatibleMods: [...this.flashbackState.incompatibleMods],
      config: { ...this.flashbackState.config },
    };
  }

  setVoiceHudConfig(next: VoiceHudConfig): void {
    this.voiceHud = {
      pinned: Boolean(next.pinned),
      position:
        next.position === "top-left" ||
        next.position === "top-right" ||
        next.position === "bottom-left" ||
        next.position === "bottom-right"
          ? next.position
          : "bottom-left",
      compact: next.compact !== false,
      showGroup: next.showGroup !== false,
      showSpeakers: next.showSpeakers !== false,
    };
    this.broadcastJson({
      type: "overlay:voice-hud-config",
      config: this.voiceHud,
    });
    this.emit("config-changed", { voiceHud: this.voiceHud });
  }

  get currentMusicHudConfig(): MusicHudConfig {
    return { ...this.musicHud };
  }

  setMusicHudConfig(next: MusicHudConfig): void {
    const rawPos = next.position;
    const position =
      rawPos === "top-left" ||
      rawPos === "top-right" ||
      rawPos === "bottom-left" ||
      rawPos === "bottom-right" ||
      rawPos === "top-center" ||
      rawPos === "bottom-center"
        ? rawPos
        : "bottom-center";
    const style =
      next.style === "floating" || next.style === "world3d" || next.style === "card"
        ? next.style
        : "floating";
    const world3dMode =
      next.world3dMode === "camera" ||
      next.world3dMode === "horizon" ||
      next.world3dMode === "overhead" ||
      next.world3dMode === "sky"
        ? next.world3dMode
        : "camera";
    const rawScale = Number(next.scale);
    const scale =
      Number.isFinite(rawScale) && rawScale >= 0.75 && rawScale <= 1.5
        ? Math.round(rawScale * 100) / 100
        : 1.0;
    const maxWidth =
      next.maxWidth === "compact" ||
      next.maxWidth === "medium" ||
      next.maxWidth === "wide" ||
      next.maxWidth === "auto"
        ? next.maxWidth
        : "auto";
    this.musicHud = {
      pinned: Boolean(next.pinned),
      position,
      compact: next.compact !== false,
      showLyrics: next.showLyrics !== false,
      style,
      world3dMode,
      scale,
      maxWidth,
    };
    this.broadcastJson({
      type: "overlay:music-hud-config",
      config: this.musicHud,
    });
    this.emit("config-changed", { musicHud: this.musicHud });
  }

  pushMusicHudSync(state: MusicHudSyncPayload): void {
    // Zero-Tax Idle: never emit music/lyrics packets when Music HUD is unpinned
    if (!this.musicHud.pinned || this.connectedClientCount === 0) return;
    this.broadcastJson({
      type: "music:hud-sync",
      state,
    });
  }

  get currentWaypointHudConfig(): WaypointHudConfig {
    return { ...this.waypointHud };
  }

  get currentChatHistoryConfig(): ChatHistoryConfig {
    return {
      ...this.chatHistoryConfig,
      mentionKeywords: [...this.chatHistoryConfig.mentionKeywords],
    };
  }

  setWaypointHudConfig(next: WaypointHudConfig): void {
    const pos = next.position;
    this.waypointHud = {
      pinned: Boolean(next.pinned),
      position:
        pos === "top-left" || pos === "top-right" || pos === "bottom-left" || pos === "bottom-right"
          ? pos
          : "top-right",
      compact: next.compact !== false,
      autoDeathPin: next.autoDeathPin !== false,
      activeWaypointId: typeof next.activeWaypointId === "string" ? next.activeWaypointId.trim() : "",
    };
    this.broadcastJson({
      type: "overlay:waypoint-hud-config",
      config: this.waypointHud,
    });
    this.emit("config-changed", { waypointHud: this.waypointHud });
  }

  pushActiveWaypointTarget(target: ActiveWaypointSyncPayload): void {
    this.activeWaypointTarget = { ...target };
    if (this.connectedClientCount === 0) return;
    this.broadcastJson({
      type: "waypoint:active-sync",
      target: this.activeWaypointTarget,
    });
  }

  setChatHistoryConfig(next: ChatHistoryConfig): void {
    this.chatHistoryConfig = {
      mentionAlertEnabled: next.mentionAlertEnabled !== false,
      mentionKeywords: Array.isArray(next.mentionKeywords)
        ? next.mentionKeywords.map(String).filter(Boolean).slice(0, 16)
        : [],
    };
    this.broadcastJson({
      type: "chat:config",
      config: this.chatHistoryConfig,
    });
    this.emit("config-changed", { chatHistory: this.currentChatHistoryConfig });
  }

  clearChatHistory(worldKey?: string): void {
    if (this.connectedClientCount === 0) return;
    this.broadcastJson({ type: "chat:clear", ...(worldKey ? { worldKey } : {}) });
  }

  setAutoMuteGameMusic(enabled: boolean): void {
    this.autoMuteGameMusic = Boolean(enabled);
  }

  sendMusicPlaybackState(playing: boolean, autoMuteGameMusic = this.autoMuteGameMusic): void {
    this.autoMuteGameMusic = Boolean(autoMuteGameMusic);
    this.broadcastJson({
      type: "music:playback-state",
      playing: Boolean(playing),
      autoMuteGameMusic: this.autoMuteGameMusic,
    });
  }

  requestSvcState(requestId?: string): boolean {
    if (this.connectedClientCount === 0) return false;
    this.broadcastJson({
      type: "svc:state-request",
      ...(requestId ? { requestId } : {}),
    });
    return true;
  }

  dispatchSvcAction(payload: SvcActionPayload, requestId?: string): boolean {
    if (this.connectedClientCount === 0) return false;
    this.broadcastJson({
      type: "svc:action",
      ...(requestId ? { requestId } : {}),
      ...payload,
    });
    return true;
  }

  pushStreamChatMessage(message: StreamChatHudMessagePayload): void {
    // Zero-tax idle: never transmit stream chat traffic when in-game Stream Chat HUD is unpinned
    if (!this.streamChatHud.pinned || this.connectedClientCount === 0) return;
    this.broadcastJson({
      type: "streamchat:message",
      message,
    });
  }

  syncStreamChatMessages(messages: StreamChatHudMessagePayload[], connected: boolean): void {
    if (!this.streamChatHud.pinned || this.connectedClientCount === 0) return;
    const limit = Math.max(3, Math.min(12, this.streamChatHud.maxMessages));
    this.broadcastJson({
      type: "streamchat:sync",
      messages: messages.slice(-limit),
      connected: Boolean(connected),
    });
  }

  clearStreamChatHud(): void {
    if (this.connectedClientCount === 0) return;
    this.broadcastJson({ type: "streamchat:clear" });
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

    for (const pending of this.pendingRequests.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Overlay bridge stopped"));
    }
    this.pendingRequests.clear();

    if (this.server) {
      const srv = this.server;
      this.server = null;
      this.boundPort = 0;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }

    await rm(this.bridgeInfoPath, { force: true }).catch(() => {});
  }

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

  broadcastFrame(frame: OverlayRgbaFrame): boolean {
    if (this.connectedClientCount === 0) return false;
    const isFull = frame.rgba.length === frame.width * frame.height * 4;
    const packet = encodeRgbaFrame(frame);
    return this.broadcastEncodedFrame(packet, isFull);
  }

  /**
   * Sends a correlated on-demand request to the connected Companion Mod and awaits its response.
   * Rejects cleanly on timeout or disconnect (0 background polling).
   */
  sendRequest<T = any>(
    buildMessage: (requestId: string) => BridgeServerMessage,
    timeoutMs = 5000,
  ): Promise<T> {
    if (this.connectedClientCount === 0) {
      return Promise.reject(new Error("Minecraft Companion Mod is not connected"));
    }
    const requestId = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error("Companion Mod request timed out"));
      }, Math.max(500, timeoutMs));

      this.pendingRequests.set(requestId, { resolve, reject, timer });
      try {
        this.broadcastJson(buildMessage(requestId));
      } catch (err: any) {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  sendControlMessage(payload: BridgeServerMessage): boolean {
    if (this.connectedClientCount === 0) return false;
    this.broadcastJson(payload);
    return true;
  }

  private resolvePendingRequest(requestId: string | undefined, payload: unknown): void {
    if (!requestId) return;
    const entry = this.pendingRequests.get(requestId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pendingRequests.delete(requestId);
    entry.resolve(payload);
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

  private buildAuthOkMessage(): BridgeServerMessage {
    return {
      type: "auth:ok",
      protocolVersion: OVERLAY_PROTOCOL_VERSION,
      context: this.context,
      stagedCount: this.stagedQueue.length,
      pauseOnOpen: this.pauseOnOpen,
      keybind: this.overlayKeybind,
      hudConfig: this.hudConfig,
      streamChatHud: this.streamChatHud,
      voiceHud: this.voiceHud,
      musicHud: this.musicHud,
      waypointHud: this.waypointHud,
      chatHistory: this.chatHistoryConfig,
      autoMuteGameMusic: this.autoMuteGameMusic,
      privacyGuard: this.privacyGuard,
      radialKeybind: this.radialKeybind,
      radialSlots: this.radialSlots,
      renderMode: this.renderMode,
      powerProfile: this.powerProfile,
      overlayRenderMode: this.overlayRenderModePreference,
      blurMode: this.blurMode,
      overlayEnabled: this.overlayEnabled,
      world3dLyricsEnabled: this.world3dLyricsEnabled,
    };
  }

  private completeClientAuth(session: WsClientSession): void {
    session.authenticated = true;
    if (this.relaunchPending) {
      this.relaunchPending = false;
      this.recentHotswapResults = this.recentHotswapResults.filter((r) => !r.requiresRestart);
    }
    this.sendJson(session, this.buildAuthOkMessage());
    this.emit("connection", { clientId: session.id, connectedCount: this.connectedClientCount });
    if (this.activeWaypointTarget.active) {
      this.sendJson(session, {
        type: "waypoint:active-sync",
        target: this.activeWaypointTarget,
      });
    }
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
      fragOpcode: null,
      fragChunks: [],
      fragBytes: 0,
    };
    this.clients.set(session.id, session);

    if (isPreAuthenticated) {
      this.completeClientAuth(session);
    }

    socket.on("data", (chunk: Buffer) => {
      session.buffer = Buffer.concat([session.buffer, chunk]);
      try {
        while (true) {
          const consumed = tryConsumeWsFrame(session.buffer);
          if (!consumed) break;
          session.buffer = consumed.remaining;

          // RFC 6455 §5.4: control frames (close/ping/pong) may be interleaved inside fragmented messages
          if (consumed.opcode >= 0x8) {
            this.handleWsFrame(session, consumed.opcode, consumed.payload);
            continue;
          }

          if (consumed.opcode === 0x0) {
            if (session.fragOpcode === null) {
              continue;
            }
            session.fragBytes += consumed.payload.length;
            if (session.fragBytes > MAX_FRAME_BYTES) {
              throw new Error("Fragmented WebSocket message exceeds maximum allowed size");
            }
            session.fragChunks.push(consumed.payload);
            if (consumed.fin) {
              const fullOpcode = session.fragOpcode;
              const fullPayload = Buffer.concat(session.fragChunks, session.fragBytes);
              session.fragOpcode = null;
              session.fragChunks = [];
              session.fragBytes = 0;
              this.handleWsFrame(session, fullOpcode, fullPayload);
            }
            continue;
          }

          if (consumed.fin) {
            session.fragOpcode = null;
            session.fragChunks = [];
            session.fragBytes = 0;
            this.handleWsFrame(session, consumed.opcode, consumed.payload);
          } else {
            session.fragOpcode = consumed.opcode;
            session.fragChunks = [consumed.payload];
            session.fragBytes = consumed.payload.length;
          }
        }
      } catch {
        socket.destroy();
      }
    });

    const cleanup = () => {
      if (!this.clients.delete(session.id)) return;
      if (session.authenticated) {
        if (this.connectedClientCount === 0) {
          this.compatCapabilities = null;
          this.flashbackState = createDefaultFlashbackState();
          this.emit("flashback-state", this.currentFlashbackState);
        }
        if (this.connectedClientCount === 0 && this.pendingRequests.size > 0) {
          for (const pending of this.pendingRequests.values()) {
            clearTimeout(pending.timer);
            pending.reject(new Error("Minecraft disconnected"));
          }
          this.pendingRequests.clear();
        }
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
        this.completeClientAuth(session);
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
      case "overlay:radial-state":
        this.radialState = {
          open: Boolean(msg.open),
          execute: Boolean(msg.execute),
          updatedAt: new Date().toISOString(),
        };
        this.emit("radial-state", this.currentRadialState);
        break;
      case "overlay:radial-action":
        if (typeof msg.action === "string" && msg.action.trim()) {
          this.emit("radial-action", msg.action.trim() as RadialActionId);
        }
        break;
      case "game:display-state":
        this.displayState = {
          fullscreen: Boolean(msg.fullscreen),
          x: typeof msg.x === "number" ? Math.round(msg.x) : this.displayState.x,
          y: typeof msg.y === "number" ? Math.round(msg.y) : this.displayState.y,
          width: typeof msg.width === "number" ? Math.round(msg.width) : this.displayState.width,
          height: typeof msg.height === "number" ? Math.round(msg.height) : this.displayState.height,
          updatedAt: new Date().toISOString(),
        };
        this.emit("display-state", this.currentDisplayState);
        break;
      case "overlay:config-sync": {
        if (typeof msg.overlayEnabled === "boolean") {
          this.overlayEnabled = msg.overlayEnabled;
        }
        if (typeof msg.world3dLyricsEnabled === "boolean") {
          this.world3dLyricsEnabled = msg.world3dLyricsEnabled;
        }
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
        if (msg.radialKeybind && typeof msg.radialKeybind.key === "string" && msg.radialKeybind.key.trim()) {
          this.radialKeybind = {
            key: msg.radialKeybind.key.trim(),
            shift: Boolean(msg.radialKeybind.shift),
            ctrl: Boolean(msg.radialKeybind.ctrl),
            alt: Boolean(msg.radialKeybind.alt),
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
        if (msg.streamChatHud && typeof msg.streamChatHud === "object") {
          const sc = msg.streamChatHud;
          const pos = sc.position;
          const validPos =
            pos === "top-left" || pos === "top-right" || pos === "bottom-left" || pos === "bottom-right"
              ? pos
              : this.streamChatHud.position;
          const rawMax = Number(sc.maxMessages);
          this.streamChatHud = {
            pinned: typeof sc.pinned === "boolean" ? sc.pinned : this.streamChatHud.pinned,
            position: validPos,
            compact: typeof sc.compact === "boolean" ? sc.compact : this.streamChatHud.compact,
            maxMessages:
              Number.isFinite(rawMax) && rawMax >= 3 && rawMax <= 10
                ? Math.round(rawMax)
                : this.streamChatHud.maxMessages,
          };
        }
        if (msg.voiceHud && typeof msg.voiceHud === "object") {
          const vh = msg.voiceHud;
          const pos = vh.position;
          const validPos =
            pos === "top-left" || pos === "top-right" || pos === "bottom-left" || pos === "bottom-right"
              ? pos
              : this.voiceHud.position;
          this.voiceHud = {
            pinned: typeof vh.pinned === "boolean" ? vh.pinned : this.voiceHud.pinned,
            position: validPos,
            compact: typeof vh.compact === "boolean" ? vh.compact : this.voiceHud.compact,
            showGroup: typeof vh.showGroup === "boolean" ? vh.showGroup : this.voiceHud.showGroup,
            showSpeakers: typeof vh.showSpeakers === "boolean" ? vh.showSpeakers : this.voiceHud.showSpeakers,
          };
        }
        if (msg.musicHud && typeof msg.musicHud === "object") {
          const mh = msg.musicHud;
          const pos = mh.position;
          const validPos =
            pos === "top-left" ||
            pos === "top-right" ||
            pos === "bottom-left" ||
            pos === "bottom-right" ||
            pos === "top-center" ||
            pos === "bottom-center"
              ? pos
              : this.musicHud.position;
          const validStyle =
            mh.style === "floating" || mh.style === "world3d" || mh.style === "card"
              ? mh.style
              : this.musicHud.style;
          const valid3d =
            mh.world3dMode === "camera" ||
            mh.world3dMode === "horizon" ||
            mh.world3dMode === "overhead" ||
            mh.world3dMode === "sky"
              ? mh.world3dMode
              : this.musicHud.world3dMode;
          const rawScale = Number(mh.scale);
          const validScale =
            Number.isFinite(rawScale) && rawScale >= 0.75 && rawScale <= 1.5
              ? Math.round(rawScale * 100) / 100
              : this.musicHud.scale;
          const validMaxW =
            mh.maxWidth === "compact" ||
            mh.maxWidth === "medium" ||
            mh.maxWidth === "wide" ||
            mh.maxWidth === "auto"
              ? mh.maxWidth
              : this.musicHud.maxWidth;
          this.musicHud = {
            pinned: typeof mh.pinned === "boolean" ? mh.pinned : this.musicHud.pinned,
            position: validPos,
            compact: typeof mh.compact === "boolean" ? mh.compact : this.musicHud.compact,
            showLyrics: typeof mh.showLyrics === "boolean" ? mh.showLyrics : this.musicHud.showLyrics,
            style: validStyle,
            world3dMode: valid3d,
            scale: validScale,
            maxWidth: validMaxW,
          };
        }
        if (msg.waypointHud && typeof msg.waypointHud === "object") {
          const wh = msg.waypointHud;
          const pos = wh.position;
          const validPos =
            pos === "top-left" || pos === "top-right" || pos === "bottom-left" || pos === "bottom-right"
              ? pos
              : this.waypointHud.position;
          this.waypointHud = {
            pinned: typeof wh.pinned === "boolean" ? wh.pinned : this.waypointHud.pinned,
            position: validPos,
            compact: typeof wh.compact === "boolean" ? wh.compact : this.waypointHud.compact,
            autoDeathPin: typeof wh.autoDeathPin === "boolean" ? wh.autoDeathPin : this.waypointHud.autoDeathPin,
            activeWaypointId:
              typeof wh.activeWaypointId === "string"
                ? wh.activeWaypointId
                : this.waypointHud.activeWaypointId,
          };
        }
        if (msg.chatHistory && typeof msg.chatHistory === "object") {
          const ch = msg.chatHistory;
          this.chatHistoryConfig = {
            mentionAlertEnabled:
              typeof ch.mentionAlertEnabled === "boolean"
                ? ch.mentionAlertEnabled
                : this.chatHistoryConfig.mentionAlertEnabled,
            mentionKeywords: Array.isArray(ch.mentionKeywords)
              ? ch.mentionKeywords.map(String).filter(Boolean).slice(0, 16)
              : this.chatHistoryConfig.mentionKeywords,
          };
        }
        if (typeof msg.autoMuteGameMusic === "boolean") {
          this.autoMuteGameMusic = msg.autoMuteGameMusic;
        }
        if (msg.privacyGuard && typeof msg.privacyGuard === "object") {
          const pg = msg.privacyGuard;
          this.privacyGuard = {
            ...this.privacyGuard,
            enabled: typeof pg.enabled === "boolean" ? pg.enabled : this.privacyGuard.enabled,
            censorCoords: typeof pg.censorCoords === "boolean" ? pg.censorCoords : this.privacyGuard.censorCoords,
            censorServerIp: typeof pg.censorServerIp === "boolean" ? pg.censorServerIp : this.privacyGuard.censorServerIp,
            censorWorldName: typeof pg.censorWorldName === "boolean" ? pg.censorWorldName : this.privacyGuard.censorWorldName,
            censorChatAndPlayers:
              typeof pg.censorChatAndPlayers === "boolean"
                ? pg.censorChatAndPlayers
                : this.privacyGuard.censorChatAndPlayers,
          };
        }
        const syncedPowerProfile: PowerProfileId | undefined =
          msg.powerProfile === "eco" ||
          msg.powerProfile === "balanced" ||
          msg.powerProfile === "high-end" ||
          msg.powerProfile === "custom"
            ? msg.powerProfile
            : undefined;
        const syncedRenderMode: OverlayRenderModePreference | undefined =
          msg.overlayRenderMode === "auto" ||
          msg.overlayRenderMode === "native" ||
          msg.overlayRenderMode === "osr"
            ? msg.overlayRenderMode
            : undefined;
        const syncedBlurMode: OverlayBlurMode | undefined =
          msg.blurMode === "auto" || msg.blurMode === "reduced" || msg.blurMode === "full"
            ? msg.blurMode
            : undefined;
        if (syncedPowerProfile) {
          this.powerProfile = syncedPowerProfile;
        }
        if (syncedRenderMode) {
          this.overlayRenderModePreference = syncedRenderMode;
        }
        if (syncedBlurMode) {
          this.blurMode = syncedBlurMode;
        }
        this.emit("config-synced-from-client", {
          overlayEnabled: typeof msg.overlayEnabled === "boolean" ? msg.overlayEnabled : undefined,
          world3dLyricsEnabled:
            typeof msg.world3dLyricsEnabled === "boolean" ? msg.world3dLyricsEnabled : undefined,
          powerProfile: syncedPowerProfile,
          overlayRenderMode: syncedRenderMode,
          blurMode: syncedBlurMode,
          pauseOnOpen: this.pauseOnOpen,
          keybind: { ...this.overlayKeybind },
          radialKeybind: { ...this.radialKeybind },
          hudConfig: { ...this.hudConfig },
          streamChatHud: msg.streamChatHud ? { ...this.streamChatHud } : undefined,
          voiceHud: msg.voiceHud ? { ...this.voiceHud } : undefined,
          musicHud: msg.musicHud ? { ...this.musicHud } : undefined,
          waypointHud: msg.waypointHud ? { ...this.waypointHud } : undefined,
          chatHistory: msg.chatHistory ? { ...this.chatHistoryConfig, mentionKeywords: [...this.chatHistoryConfig.mentionKeywords] } : undefined,
          autoMuteGameMusic: typeof msg.autoMuteGameMusic === "boolean" ? msg.autoMuteGameMusic : undefined,
          privacyGuard: { ...this.privacyGuard },
        });
        this.emit("config-changed", {
          pauseOnOpen: this.pauseOnOpen,
          keybind: { ...this.overlayKeybind },
          radialKeybind: { ...this.radialKeybind },
          hudConfig: { ...this.hudConfig },
          streamChatHud: msg.streamChatHud ? { ...this.streamChatHud } : undefined,
          privacyGuard: { ...this.privacyGuard },
        });
        break;
      }
      case "compat:capabilities": {
        const c = msg.capabilities;
        if (c && typeof c === "object") {
          this.compatCapabilities = {
            modMenu: Boolean(c.modMenu),
            iris: Boolean(c.iris),
            oculus: Boolean(c.oculus),
            optifine: Boolean(c.optifine),
            litematica: Boolean(c.litematica),
            simpleVoiceChat: Boolean(c.simpleVoiceChat),
            melody: Boolean(c.melody),
            xaeroMinimap: Boolean(c.xaeroMinimap),
            xaeroWorldMap: Boolean(c.xaeroWorldMap),
            controlling: Boolean(c.controlling),
            searchables: Boolean(c.searchables),
            spark: Boolean(c.spark),
            flashback: Boolean(c.flashback),
          };
          this.emit("compat-capabilities", this.currentCompatCapabilities);
        }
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
          worldKey: typeof msg.worldKey === "string" && msg.worldKey.trim() ? msg.worldKey.trim() : undefined,
          worldLabel: typeof msg.worldLabel === "string" && msg.worldLabel.trim() ? msg.worldLabel.trim() : msg.worldName,
          scopeKind: msg.scopeKind,
          xaeroDirHint: typeof msg.xaeroDirHint === "string" && msg.xaeroDirHint.trim() ? msg.xaeroDirHint.trim() : undefined,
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
      case "mods:runtime-list":
        this.resolvePendingRequest(msg.requestId, {
          modMenuInstalled: Boolean(msg.modMenuInstalled),
          mods: Array.isArray(msg.mods) ? msg.mods : [],
        });
        break;
      case "mods:open-config-result":
        this.resolvePendingRequest(msg.requestId, {
          modId: msg.modId,
          success: Boolean(msg.success),
          error: msg.error,
        });
        break;
      case "graphics:status":
        this.resolvePendingRequest(msg.requestId, msg.stack);
        break;
      case "resourcepacks:list":
        this.resolvePendingRequest(msg.requestId, Array.isArray(msg.packs) ? msg.packs : []);
        break;
      case "resourcepacks:apply-result":
        this.resolvePendingRequest(msg.requestId, {
          success: Boolean(msg.success),
          error: msg.error,
        });
        break;
      case "keybinds:list":
        this.resolvePendingRequest(msg.requestId, {
          controllingInstalled: Boolean(msg.controllingInstalled),
          searchablesInstalled: Boolean(msg.searchablesInstalled),
          keybinds: Array.isArray(msg.keybinds) ? msg.keybinds : [],
        });
        break;
      case "keybinds:rebind-result":
        this.resolvePendingRequest(msg.requestId, {
          success: Boolean(msg.success),
          error: msg.error,
        });
        break;
      case "svc:state": {
        const s = msg.state;
        if (s && typeof s === "object") {
          this.svcState = {
            installed: Boolean(s.installed),
            connected: Boolean(s.connected),
            muted: Boolean(s.muted),
            deafened: Boolean(s.deafened),
            speakingSelf: Boolean(s.speakingSelf),
            masterVolume: typeof s.masterVolume === "number" ? s.masterVolume : 1.0,
            group: s.group && typeof s.group === "object" ? { ...s.group } : null,
            speakers: Array.isArray(s.speakers) ? s.speakers.map(String) : [],
            players: Array.isArray(s.players) ? s.players : [],
            updatedAt: new Date().toISOString(),
          };
          if (msg.requestId) {
            this.resolvePendingRequest(msg.requestId, this.currentSvcState);
          }
          this.emit("svc-state", this.currentSvcState);
        }
        break;
      }
      case "svc:action-result":
        if (msg.requestId) {
          this.resolvePendingRequest(msg.requestId, {
            success: Boolean(msg.success),
            error: msg.error,
          });
        }
        break;
      case "flashback:state": {
        const s = msg.state;
        if (s && typeof s === "object") {
          const rawCfg: Partial<FlashbackConfigSnapshot> =
            s.config && typeof s.config === "object" ? s.config : {};
          const markers: FlashbackMarkerSummary[] = Array.isArray(s.markers)
            ? s.markers.slice(0, 64).map((m) => ({
                tick: Number.isFinite(Number(m?.tick)) ? Math.round(Number(m.tick)) : 0,
                colour: Number.isFinite(Number(m?.colour)) ? Math.round(Number(m.colour)) : 0xffffff,
                description: typeof m?.description === "string" ? m.description.slice(0, 160) : "",
              }))
            : [];
          this.flashbackState = {
            installed: Boolean(s.installed),
            mode: normalizeFlashbackMode(s.mode),
            inWorld: Boolean(s.inWorld),
            recordedTicks: Number.isFinite(Number(s.recordedTicks)) ? Math.max(0, Math.round(Number(s.recordedTicks))) : 0,
            chunkCount: Number.isFinite(Number(s.chunkCount)) ? Math.max(0, Math.round(Number(s.chunkCount))) : 0,
            markerCount: Number.isFinite(Number(s.markerCount)) ? Math.max(0, Math.round(Number(s.markerCount))) : 0,
            markers,
            worldName: typeof s.worldName === "string" ? s.worldName : "",
            replayTick: Number.isFinite(Number(s.replayTick)) ? Math.max(0, Math.round(Number(s.replayTick))) : 0,
            replayTotalTicks: Number.isFinite(Number(s.replayTotalTicks)) ? Math.max(0, Math.round(Number(s.replayTotalTicks))) : 0,
            replayPaused: Boolean(s.replayPaused),
            replayTickRate: Number.isFinite(Number(s.replayTickRate)) ? Number(s.replayTickRate) : 20,
            exportProgress: Number.isFinite(Number(s.exportProgress)) ? Math.max(0, Number(s.exportProgress)) : 0,
            exportTotal: Number.isFinite(Number(s.exportTotal)) ? Math.max(0, Number(s.exportTotal)) : 0,
            exportWidth: Number.isFinite(Number(s.exportWidth)) ? Math.max(0, Math.round(Number(s.exportWidth))) : 0,
            exportHeight: Number.isFinite(Number(s.exportHeight)) ? Math.max(0, Math.round(Number(s.exportHeight))) : 0,
            replayFolder: typeof s.replayFolder === "string" ? s.replayFolder : "",
            supportsDistantHorizons: Boolean(s.supportsDistantHorizons),
            isBobbyLoaded: Boolean(s.isBobbyLoaded),
            incompatibleMods: Array.isArray(s.incompatibleMods) ? s.incompatibleMods.map(String).slice(0, 32) : [],
            config: {
              automaticallyStart: Boolean(rawCfg.automaticallyStart),
              automaticallyFinish: Boolean(rawCfg.automaticallyFinish),
              showRecordingToasts: rawCfg.showRecordingToasts !== false,
              quicksave: Boolean(rawCfg.quicksave),
              markDimensionChanges: rawCfg.markDimensionChanges !== false,
              recordFirstPerson: Boolean(rawCfg.recordFirstPerson),
              recordVoiceChat: rawCfg.recordVoiceChat !== false,
              useSystemFFmpeg: Boolean(rawCfg.useSystemFFmpeg),
              hasSimpleVoiceChat: Boolean(rawCfg.hasSimpleVoiceChat),
            },
          };
          if (msg.requestId) {
            this.resolvePendingRequest(msg.requestId, this.currentFlashbackState);
          }
          this.emit("flashback-state", this.currentFlashbackState);
        }
        break;
      }
      case "flashback:action-result":
        if (msg.requestId) {
          this.resolvePendingRequest(msg.requestId, {
            success: Boolean(msg.success),
            error: msg.error,
          });
        }
        break;
      case "server:info": {
        const info: ServerInfoSnapshot = {
          ...(msg.info || ({} as any)),
          inWorld: Boolean(msg.info?.inWorld),
          isSingleplayer: Boolean(msg.info?.isSingleplayer),
          name: String(msg.info?.name || ""),
          ip: String(msg.info?.ip || ""),
          motd: String(msg.info?.motd || ""),
          version: String(msg.info?.version || ""),
          serverBrand: String(msg.info?.serverBrand || ""),
          iconBase64: typeof msg.info?.iconBase64 === "string" ? msg.info.iconBase64 : undefined,
          pingMs: Number(msg.info?.pingMs ?? -1),
          estimatedTps: Number(msg.info?.estimatedTps ?? 20),
          playerCount: Number(msg.info?.playerCount ?? 0),
          players: Array.isArray(msg.info?.players) ? msg.info.players : [],
          updatedAt: new Date().toISOString(),
        };
        this.resolvePendingRequest(msg.requestId, info);
        break;
      }
      case "chat:history-list":
        this.resolvePendingRequest(msg.requestId, {
          activeWorldKey: typeof msg.activeWorldKey === "string" ? msg.activeWorldKey : "",
          activeWorldLabel: typeof msg.activeWorldLabel === "string" ? msg.activeWorldLabel : "",
          selectedWorldKey: typeof msg.selectedWorldKey === "string" ? msg.selectedWorldKey : "",
          availableWorlds: Array.isArray(msg.availableWorlds) ? msg.availableWorlds : [],
          entries: Array.isArray(msg.entries) ? msg.entries : [],
        });
        break;
      case "chat:message":
        if (msg.entry && typeof msg.entry === "object") {
          this.emit("chat-message", msg.entry as ChatHistoryEntry);
        }
        break;
      case "world:player-death":
        this.emit("player-death", {
          x: Math.round(Number(msg.x) || 0),
          y: Math.round(Number(msg.y) || 64),
          z: Math.round(Number(msg.z) || 0),
          dimension: typeof msg.dimension === "string" ? msg.dimension : "overworld",
          worldName: typeof msg.worldName === "string" ? msg.worldName : undefined,
          worldKey: typeof msg.worldKey === "string" && msg.worldKey.trim() ? msg.worldKey.trim() : undefined,
        });
        break;
      case "diagnostics:scan-result": {
        const res: LagDiagnosticsSnapshot = {
          ...(msg.result || ({} as any)),
          inWorld: Boolean(msg.result?.inWorld),
          fps: Number(msg.result?.fps ?? 0),
          estimatedTps: Number(msg.result?.estimatedTps ?? 20),
          memoryUsedMb: Number(msg.result?.memoryUsedMb ?? 0),
          memoryMaxMb: Number(msg.result?.memoryMaxMb ?? 0),
          memoryPercent: Number(msg.result?.memoryPercent ?? 0),
          loadedChunksScanned: Number(msg.result?.loadedChunksScanned ?? 0),
          totalEntities: Number(msg.result?.totalEntities ?? 0),
          totalBlockEntities: Number(msg.result?.totalBlockEntities ?? 0),
          topEntities: Array.isArray(msg.result?.topEntities) ? msg.result.topEntities : [],
          topEntityChunks: Array.isArray(msg.result?.topEntityChunks) ? msg.result.topEntityChunks : [],
          topBlockEntities: Array.isArray(msg.result?.topBlockEntities) ? msg.result.topBlockEntities : [],
          topBlockEntityChunks: Array.isArray(msg.result?.topBlockEntityChunks) ? msg.result.topBlockEntityChunks : [],
          spark: msg.result?.spark ?? { installed: false, apiAvailable: false },
          scannedAt: new Date().toISOString(),
        };
        this.resolvePendingRequest(msg.requestId, res);
        break;
      }
      case "diagnostics:command-result":
        this.resolvePendingRequest(msg.requestId, {
          success: Boolean(msg.success),
          error: msg.error,
        });
        break;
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
