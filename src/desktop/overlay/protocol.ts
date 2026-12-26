import {
  resolveShaderPackBadgeState,
  type ShaderPackBadgeState,
} from "../renderer/src/overlay/shaderBadgeState.js";

export { resolveShaderPackBadgeState, type ShaderPackBadgeState };

const OVERLAY_FRAME_MAGIC_BYTES = new Uint8Array([0x4c, 0x4d, 0x4f, 0x56]); // "LMOV"
export const OVERLAY_FRAME_MAGIC: Uint8Array =
  typeof Buffer !== "undefined" ? Buffer.from(OVERLAY_FRAME_MAGIC_BYTES) : OVERLAY_FRAME_MAGIC_BYTES;
export const OVERLAY_FRAME_HEADER_BYTES = 28;
export const OVERLAY_PROTOCOL_VERSION = 1;

export type GameContextMode = "homescreen" | "in_world";

export type WorldScopeKind = "none" | "singleplayer" | "server" | "server-world";

export interface GameContextState {
  mode: GameContextMode;
  mcVersion?: string;
  loader?: string;
  worldName?: string;
  worldKey?: string;
  worldLabel?: string;
  scopeKind?: WorldScopeKind;
  xaeroDirHint?: string;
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
export type MusicHudPosition = HudCornerPosition | "top-center" | "bottom-center";
export type MusicHudStyle = "floating" | "world3d" | "card";
export type MusicHudWorld3dMode = "camera" | "horizon" | "overhead" | "sky";
export type MusicHudMaxWidth = "compact" | "medium" | "wide" | "auto";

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

export interface StreamChatHudConfig {
  pinned: boolean;
  position: HudCornerPosition;
  compact: boolean;
  maxMessages: number;
}

export interface StreamChatHudMessagePayload {
  id: string;
  platform: "twitch" | "youtube";
  author: string;
  color: string;
  text: string;
}

export interface VoiceHudConfig {
  pinned: boolean;
  position: HudCornerPosition;
  compact: boolean;
  showGroup: boolean;
  showSpeakers: boolean;
}

export interface MusicHudConfig {
  pinned: boolean;
  position: MusicHudPosition;
  compact: boolean;
  showLyrics: boolean;
  style: MusicHudStyle;
  world3dMode: MusicHudWorld3dMode;
  scale: number;
  maxWidth: MusicHudMaxWidth;
}

export interface SyncedLyricLine {
  timeMs: number;
  text: string;
}

export interface MusicHudSyncPayload {
  active: boolean;
  playing: boolean;
  title: string;
  artist: string;
  source: "local" | "smtc";
  prevLine: string;
  activeLine: string;
  nextLine: string;
  positionMs?: number;
  durationMs?: number;
  updatedAtMs?: number;
  syncedLines?: SyncedLyricLine[];
}

export interface ServerPlayerEntry {
  name: string;
  uuid: string;
  pingMs: number;
  gameMode?: string;
}

export interface ServerInfoSnapshot {
  inWorld: boolean;
  isSingleplayer: boolean;
  name: string;
  ip: string;
  motd: string;
  version: string;
  serverBrand: string;
  iconBase64?: string;
  pingMs: number;
  estimatedTps: number;
  playerCount: number;
  players: ServerPlayerEntry[];
  updatedAt: string;
}

export type ChatHistoryCategory = "player" | "system" | "whisper";

export interface ChatHistoryEntry {
  id: string;
  timestampMs: number;
  text: string;
  sender?: string;
  category: ChatHistoryCategory;
  mentioned: boolean;
  worldKey?: string;
}

export interface ChatHistoryWorldSummary {
  worldKey: string;
  worldLabel: string;
  count: number;
}

export interface ChatHistorySnapshot {
  activeWorldKey: string;
  activeWorldLabel: string;
  selectedWorldKey: string;
  availableWorlds: ChatHistoryWorldSummary[];
  entries: ChatHistoryEntry[];
}

export interface ChatHistoryConfig {
  mentionAlertEnabled: boolean;
  mentionKeywords: string[];
}

export type WaypointDimension = "overworld" | "the_nether" | "the_end" | "other";

export interface WaypointEntry {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  dimension: WaypointDimension;
  color: string;
  isDeath?: boolean;
  worldKey?: string;
  subWorldId?: string;
  createdAt: string;
}

export interface WaypointHudConfig {
  pinned: boolean;
  position: HudCornerPosition;
  compact: boolean;
  autoDeathPin: boolean;
  activeWaypointId: string;
}

export interface ActiveWaypointSyncPayload {
  active: boolean;
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  dimension: string;
  color: string;
}

export interface LagEntityStat {
  type: string;
  count: number;
}

export interface LagChunkHotspot {
  chunkX: number;
  chunkZ: number;
  blockX: number;
  blockZ: number;
  count: number;
  distanceBlocks: number;
  topType: string;
}

export interface SparkDiagnosticsInfo {
  installed: boolean;
  apiAvailable: boolean;
  tps10s?: number;
  tps1m?: number;
  msptMean?: number;
  mspt95th?: number;
  cpuProcessPercent?: number;
}

export interface LagDiagnosticsSnapshot {
  inWorld: boolean;
  fps: number;
  estimatedTps: number;
  memoryUsedMb: number;
  memoryMaxMb: number;
  memoryPercent: number;
  loadedChunksScanned: number;
  totalEntities: number;
  totalBlockEntities: number;
  topEntities: LagEntityStat[];
  topEntityChunks: LagChunkHotspot[];
  topBlockEntities: LagEntityStat[];
  topBlockEntityChunks: LagChunkHotspot[];
  spark: SparkDiagnosticsInfo;
  scannedAt: string;
}

export interface SimpleVoiceChatGroup {
  id: string;
  name: string;
  type: string;
  hasPassword: boolean;
}

export interface SimpleVoiceChatPlayer {
  uuid: string;
  name: string;
  talking: boolean;
  whispering: boolean;
  disabled: boolean;
  disconnected: boolean;
  groupName?: string;
  volume?: number;
}

export interface SimpleVoiceChatState {
  installed: boolean;
  connected: boolean;
  muted: boolean;
  deafened: boolean;
  speakingSelf: boolean;
  masterVolume: number;
  group: SimpleVoiceChatGroup | null;
  speakers: string[];
  players: SimpleVoiceChatPlayer[];
  updatedAt: string;
}

export type SvcActionPayload =
  | { action: "toggle-mute" }
  | { action: "set-mute"; muted: boolean }
  | { action: "toggle-deafen" }
  | { action: "set-deafen"; deafened: boolean }
  | { action: "set-master-volume"; volume: number }
  | { action: "set-player-volume"; playerUuid: string; volume: number }
  | { action: "leave-group" };

export type FlashbackMode = "idle" | "recording" | "paused" | "in-replay" | "exporting";

export interface FlashbackMarkerSummary {
  tick: number;
  colour: number;
  description: string;
}

export interface FlashbackConfigSnapshot {
  automaticallyStart: boolean;
  automaticallyFinish: boolean;
  showRecordingToasts: boolean;
  quicksave: boolean;
  markDimensionChanges: boolean;
  recordFirstPerson: boolean;
  recordVoiceChat: boolean;
  useSystemFFmpeg: boolean;
  hasSimpleVoiceChat: boolean;
}

export interface FlashbackStateSnapshot {
  installed: boolean;
  mode: FlashbackMode;
  inWorld: boolean;
  recordedTicks: number;
  chunkCount: number;
  markerCount: number;
  markers: FlashbackMarkerSummary[];
  worldName: string;
  replayTick: number;
  replayTotalTicks: number;
  replayPaused: boolean;
  replayTickRate: number;
  exportProgress: number;
  exportTotal: number;
  exportWidth: number;
  exportHeight: number;
  replayFolder: string;
  supportsDistantHorizons: boolean;
  isBobbyLoaded: boolean;
  incompatibleMods: string[];
  config: FlashbackConfigSnapshot;
}

export interface FlashbackReplayEntry {
  fileName: string;
  uuid: string;
  name: string;
  worldName: string;
  versionString: string;
  totalTicks: number;
  durationSec: number;
  markerCount: number;
  chunkCount: number;
  sizeBytes: number;
  modifiedAtMs: number;
  iconDataUrl: string | null;
}

export interface FlashbackActionPayload {
  action:
    | "start"
    | "pause"
    | "resume"
    | "finish"
    | "cancel"
    | "add-marker"
    | "replay-toggle-pause"
    | "replay-set-speed"
    | "open-replays-screen"
    | "open-config-screen"
    | "open-replay-file"
    | "update-config";
  description?: string;
  colour?: number;
  speed?: number;
  fileName?: string;
  configKey?: keyof Omit<FlashbackConfigSnapshot, "hasSimpleVoiceChat">;
  configValue?: boolean;
}

export interface MusicSettingsConfig {
  folders: string[];
  volume: number;
  shuffle: boolean;
  repeatMode: "off" | "all" | "one";
  autoMuteGameMusic: boolean;
  sourceMode: "local" | "smtc";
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

export interface PrivacyGuardConfig {
  enabled: boolean;
  streamerMode: boolean;
  autoOnRecord: boolean;
  censorServerIp: boolean;
  censorCoords: boolean;
  censorWorldName: boolean;
  censorChatAndPlayers: boolean;
}

export type PerformanceModeOption = "off" | "on" | "auto";
export type PowerProfileId = "eco" | "balanced" | "high-end" | "custom";
export type OverlayRenderMode = "native" | "osr";
export type OverlayRenderModePreference = "auto" | "native" | "osr";
export type OverlayBlurMode = "auto" | "reduced" | "full";
export type OverlayIdleUnloadSec = 0 | 30 | 60;
export type LitematicaDefaultMode = "2d" | "3d" | "list";
export type SmtcSyncMode = "persistent" | "on-demand" | "off";

export type CompatModuleKey =
  | "mod-menu"
  | "shader-settings"
  | "litematica"
  | "simple-voice-chat"
  | "melody"
  | "xaero-sync"
  | "controlling-searchables"
  | "lag-finder"
  | "flashback";

export type CompatOverrideState = "auto" | "enabled" | "disabled";

export interface CompatSettingsConfig {
  autoDisableMissingCompat: boolean;
  showInactiveCompatModules: boolean;
  moduleOverrides: Partial<Record<CompatModuleKey, CompatOverrideState>>;
}

export interface CompatCapabilities {
  modMenu: boolean;
  iris: boolean;
  oculus: boolean;
  optifine: boolean;
  litematica: boolean;
  simpleVoiceChat: boolean;
  melody: boolean;
  xaeroMinimap: boolean;
  xaeroWorldMap: boolean;
  controlling: boolean;
  searchables: boolean;
  spark: boolean;
  flashback?: boolean;
}

export interface PerformanceModeConfig {
  mode: PerformanceModeOption;
  autoFpsThreshold: number;
  reduceBlur: boolean;
  osrScaleFactor: number;
  maxOsrDpr?: number;
}

export type RadialActionId =
  | "record-toggle"
  | "save-replay"
  | "screenshot"
  | "privacy-toggle"
  | "mute-svc"
  | "reload-shaders"
  | "open-apps"
  | "perf-toggle"
  | "open-mods"
  | "open-media";

export interface RadialWheelConfig {
  keybind: OverlayKeybind;
  slots: RadialActionId[];
}

export interface GameDisplayState {
  fullscreen: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  updatedAt: string;
}

export interface RadialWheelRuntimeState {
  open: boolean;
  execute?: boolean;
  updatedAt: string;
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

export interface RuntimeModEntry {
  id: string;
  name: string;
  version: string;
  description: string;
  authors: string[];
  hasConfigScreen: boolean;
  isLibrary: boolean;
  isBuiltin: boolean;
}

export interface GraphicsStackStatus {
  sodium: boolean;
  embeddium: boolean;
  rubidium: boolean;
  iris: boolean;
  oculus: boolean;
  optifine: boolean;
  vulkanMod: boolean;
  modMenu: boolean;
  litematica: boolean;
  controlling: boolean;
  searchables: boolean;
  voicechat?: boolean;
  melody?: boolean;
  xaeroMinimap?: boolean;
  xaeroWorldMap?: boolean;
  spark?: boolean;
  summaryLabel: string;
  shaderStateKnown?: boolean;
  shadersEnabled?: boolean;
  activeShaderPack?: string;
}

export interface RuntimeResourcePackEntry {
  id: string;
  title: string;
  description: string;
  selected: boolean;
  required: boolean;
  fixedPosition: boolean;
  compatible: boolean;
  orderIndex: number;
}

export interface RuntimeKeybindEntry {
  name: string;
  label: string;
  category: string;
  categoryLabel: string;
  keyName: string;
  keyLabel: string;
  keyCode: number;
  defaultKeyName: string;
  unbound: boolean;
  isDefault: boolean;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  isCombo?: boolean;
}

export type BridgeClientMessage =
  | { type: "auth"; token: string; mcVersion?: string; loader?: string; enhancedHotSwap?: boolean; jvmVendor?: string }
  | {
      type: "game:context";
      mode: GameContextMode;
      mcVersion?: string;
      loader?: string;
      worldName?: string;
      worldKey?: string;
      worldLabel?: string;
      scopeKind?: WorldScopeKind;
      xaeroDirHint?: string;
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
  | { type: "overlay:radial-state"; open: boolean; execute?: boolean }
  | { type: "overlay:radial-action"; action: RadialActionId }
  | {
      type: "game:display-state";
      fullscreen: boolean;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
    }
  | {
      type: "overlay:config-sync";
      overlayEnabled?: boolean;
      world3dLyricsEnabled?: boolean;
      powerProfile?: PowerProfileId;
      overlayRenderMode?: OverlayRenderModePreference;
      blurMode?: OverlayBlurMode;
      pauseOnOpen?: boolean;
      keybind?: OverlayKeybind;
      radialKeybind?: OverlayKeybind;
      hudConfig?: HudPinConfig;
      streamChatHud?: Partial<StreamChatHudConfig>;
      voiceHud?: Partial<VoiceHudConfig>;
      musicHud?: Partial<MusicHudConfig>;
      waypointHud?: Partial<WaypointHudConfig>;
      chatHistory?: Partial<ChatHistoryConfig>;
      autoMuteGameMusic?: boolean;
      privacyGuard?: Partial<PrivacyGuardConfig>;
    }
  | {
      type: "compat:capabilities";
      capabilities: CompatCapabilities;
    }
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
  | {
      type: "mods:runtime-list";
      requestId: string;
      modMenuInstalled: boolean;
      mods: RuntimeModEntry[];
    }
  | {
      type: "mods:open-config-result";
      requestId?: string;
      modId: string;
      success: boolean;
      error?: string;
    }
  | {
      type: "graphics:status";
      requestId: string;
      stack: GraphicsStackStatus;
    }
  | {
      type: "resourcepacks:list";
      requestId: string;
      packs: RuntimeResourcePackEntry[];
    }
  | {
      type: "resourcepacks:apply-result";
      requestId: string;
      success: boolean;
      error?: string;
    }
  | {
      type: "keybinds:list";
      requestId: string;
      controllingInstalled: boolean;
      searchablesInstalled: boolean;
      keybinds: RuntimeKeybindEntry[];
    }
  | {
      type: "keybinds:rebind-result";
      requestId: string;
      success: boolean;
      error?: string;
    }
  | {
      type: "svc:state";
      requestId?: string;
      state: Omit<SimpleVoiceChatState, "updatedAt">;
    }
  | {
      type: "svc:action-result";
      requestId?: string;
      success: boolean;
      error?: string;
    }
  | {
      type: "flashback:state";
      requestId?: string;
      state: FlashbackStateSnapshot;
    }
  | {
      type: "flashback:action-result";
      requestId?: string;
      success: boolean;
      error?: string;
    }
  | {
      type: "server:info";
      requestId: string;
      info: Omit<ServerInfoSnapshot, "updatedAt">;
    }
  | {
      type: "chat:history-list";
      requestId: string;
      activeWorldKey?: string;
      activeWorldLabel?: string;
      selectedWorldKey?: string;
      availableWorlds?: ChatHistoryWorldSummary[];
      entries: ChatHistoryEntry[];
    }
  | {
      type: "chat:message";
      entry: ChatHistoryEntry;
    }
  | {
      type: "world:player-death";
      x: number;
      y: number;
      z: number;
      dimension: string;
      worldName?: string;
      worldKey?: string;
    }
  | {
      type: "diagnostics:scan-result";
      requestId: string;
      result: Omit<LagDiagnosticsSnapshot, "scannedAt">;
    }
  | {
      type: "diagnostics:command-result";
      requestId: string;
      success: boolean;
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
      streamChatHud?: StreamChatHudConfig;
      voiceHud?: VoiceHudConfig;
      musicHud?: MusicHudConfig;
      waypointHud?: WaypointHudConfig;
      chatHistory?: ChatHistoryConfig;
      autoMuteGameMusic?: boolean;
      privacyGuard?: PrivacyGuardConfig;
      radialKeybind?: OverlayKeybind;
      radialSlots?: RadialActionId[];
      renderMode?: OverlayRenderMode;
      powerProfile?: PowerProfileId;
      overlayRenderMode?: OverlayRenderModePreference;
      blurMode?: OverlayBlurMode;
      overlayEnabled?: boolean;
      world3dLyricsEnabled?: boolean;
    }
  | { type: "auth:error"; error: string }
  | { type: "overlay:kill-switch"; enabled: boolean }
  | { type: "overlay:world3d-lyrics-config"; enabled: boolean }
  | { type: "assets:reload"; assetType: "shader" | "resourcepack" | "all" }
  | { type: "hotswap:apply"; action: StagedModAction }
  | { type: "hotswap:staged"; action: StagedModAction; queueLength: number }
  | { type: "overlay:config"; pauseOnOpen: boolean; keybind: OverlayKeybind }
  | { type: "overlay:hud-config"; hudConfig: HudPinConfig }
  | { type: "overlay:stream-chat-config"; config: StreamChatHudConfig }
  | { type: "streamchat:sync"; messages: StreamChatHudMessagePayload[]; connected: boolean }
  | { type: "streamchat:message"; message: StreamChatHudMessagePayload }
  | { type: "streamchat:clear" }
  | { type: "overlay:privacy-config"; privacyGuard: PrivacyGuardConfig }
  | { type: "overlay:radial-config"; keybind: OverlayKeybind; slots?: RadialActionId[] }
  | { type: "overlay:clean-capture"; active: boolean }
  | {
      type: "overlay:render-mode";
      mode: OverlayRenderMode;
      powerProfile?: PowerProfileId;
      overlayRenderMode?: OverlayRenderModePreference;
      blurMode?: OverlayBlurMode;
    }
  | { type: "overlay:display-mode"; mode: "borderless-for-capture" | "restore-fullscreen" }
  | { type: "overlay:close" }
  | { type: "minecraft:relaunch" }
  | { type: "mods:list-request"; requestId: string }
  | { type: "mods:open-config-screen"; requestId: string; modId: string }
  | { type: "graphics:status-request"; requestId: string }
  | { type: "resourcepacks:list-request"; requestId: string }
  | { type: "resourcepacks:apply"; requestId: string; selectedIds: string[] }
  | { type: "keybinds:list-request"; requestId: string }
  | {
      type: "keybinds:rebind";
      requestId: string;
      name: string;
      keyCode?: number;
      keyName?: string;
      shift?: boolean;
      ctrl?: boolean;
      alt?: boolean;
      unbound?: boolean;
      resetDefault?: boolean;
    }
  | { type: "keybinds:open-controls" }
  | { type: "overlay:voice-hud-config"; config: VoiceHudConfig }
  | { type: "overlay:music-hud-config"; config: MusicHudConfig }
  | { type: "music:hud-sync"; state: MusicHudSyncPayload }
  | { type: "svc:state-request"; requestId?: string }
  | ({ type: "svc:action"; requestId?: string } & SvcActionPayload)
  | { type: "flashback:state-request"; requestId?: string }
  | ({ type: "flashback:action"; requestId?: string } & FlashbackActionPayload)
  | { type: "music:playback-state"; playing: boolean; autoMuteGameMusic: boolean }
  | { type: "server:info-request"; requestId: string }
  | { type: "chat:history-request"; requestId: string; worldKey?: string }
  | { type: "chat:clear"; worldKey?: string }
  | { type: "chat:config"; config: ChatHistoryConfig }
  | { type: "overlay:waypoint-hud-config"; config: WaypointHudConfig }
  | { type: "waypoint:active-sync"; target: ActiveWaypointSyncPayload }
  | { type: "diagnostics:scan-request"; requestId: string }
  | { type: "diagnostics:run-command"; requestId: string; command: string }
  | { type: "overlay:state"; visible: boolean; context: GameContextState; stagedQueue: StagedModAction[] }
  | { type: "pong"; ts?: number };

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
  header.set(OVERLAY_FRAME_MAGIC, 0);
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

  target.set(OVERLAY_FRAME_MAGIC, 0);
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

export function decodeRgbaFrame(packet: Buffer): OverlayRgbaFrame {
  if (packet.length < OVERLAY_FRAME_HEADER_BYTES) {
    throw new Error("Overlay frame packet too short");
  }
  if (
    packet[0] !== OVERLAY_FRAME_MAGIC[0] ||
    packet[1] !== OVERLAY_FRAME_MAGIC[1] ||
    packet[2] !== OVERLAY_FRAME_MAGIC[2] ||
    packet[3] !== OVERLAY_FRAME_MAGIC[3]
  ) {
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
  maxOsrDpr?: number,
): OverlayRenderGeometry {
  const safeMcW = Math.max(640, Math.round(mcWidth || 1280));
  const safeMcH = Math.max(360, Math.round(mcHeight || 720));
  const safeDpi = Math.max(1.0, Math.min(3.0, displayScaleFactor || 1.0));
  const safeScale = Math.max(0.75, Math.min(1.4, userScale || 1.0));
  const dprCap =
    typeof maxOsrDpr === "number" && Number.isFinite(maxOsrDpr) && maxOsrDpr >= 1.0
      ? Math.min(3.0, maxOsrDpr)
      : 3.0;
  const dprScaleRatio = Math.min(1.0, dprCap / safeDpi);

  const maxPhysW = 1920;
  const maxPhysH = 1080;
  const fitRatio = Math.min(1, maxPhysW / safeMcW, maxPhysH / safeMcH);
  const physW = Math.max(640, Math.round(safeMcW * fitRatio * dprScaleRatio));
  const physH = Math.max(360, Math.round(safeMcH * fitRatio * dprScaleRatio));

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
