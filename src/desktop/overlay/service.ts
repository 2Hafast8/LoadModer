import { OverlayBridgeServer } from "./bridgeServer.js";
import { OffscreenOverlayWindow, type OsrFpsState } from "./offscreenWindow.js";
import { NativeOverlayWindow } from "./cleanCaptureWindow.js";
import { getRecorderRuntimeState, type RecorderCommandPayload } from "./mediaService.js";
import {
  AGENT_JAR_PATH,
  getJbrRuntimeStatus,
  installJbrRuntime,
  type JbrRuntimeStatus,
} from "./jbrRuntimeManager.js";
import {
  minecraftRelaunchManager,
  type MinecraftLaunchSpec,
  type PendingLockedFileOp,
} from "./relaunchManager.js";
import {
  fetchTrackLyrics,
  resolveActiveLyricWindow,
  type TrackLyricsResult,
} from "./lyricsService.js";
import {
  persistentSmtcWatcher,
  type WindowsSmtcNowPlaying,
} from "./windowsSmtcService.js";
import {
  DEFAULT_CHAT_HISTORY_CONFIG,
  DEFAULT_HUD_PIN_CONFIG,
  DEFAULT_MUSIC_HUD_CONFIG,
  DEFAULT_PERFORMANCE_MODE_CONFIG,
  DEFAULT_PRIVACY_GUARD_CONFIG,
  DEFAULT_RADIAL_WHEEL_CONFIG,
  DEFAULT_VOICE_HUD_CONFIG,
  DEFAULT_WAYPOINT_HUD_CONFIG,
  getCachedDesktopSettings,
  type ChatHistoryConfig,
  type HudPinConfig,
  type MusicHudConfig,
  type PerformanceModeConfig,
  type PowerProfileId,
  type PrivacyGuardConfig,
  type RadialWheelConfig,
  type VoiceHudConfig,
  type WaypointHudConfig,
} from "../main/desktopSettings.js";
import type {
  ActiveWaypointSyncPayload,
  BridgeServerMessage,
  ChatHistoryEntry,
  ChatHistorySnapshot,
  CompatCapabilities,
  FlashbackActionPayload,
  FlashbackStateSnapshot,
  GameContextState,
  GameDisplayState,
  GraphicsStackStatus,
  HotswapResultRecord,
  LagDiagnosticsSnapshot,
  MusicHudSyncPayload,
  OverlayBlurMode,
  OverlayIdleUnloadSec,
  OverlayKeybind,
  OverlayRenderMode,
  OverlayRenderModePreference,
  OverlayTelemetry,
  RadialActionId,
  RadialWheelRuntimeState,
  RuntimeKeybindEntry,
  RuntimeModEntry,
  RuntimeResourcePackEntry,
  ServerInfoSnapshot,
  SimpleVoiceChatState,
  SmtcSyncMode,
  StagedModAction,
  StreamChatHudConfig,
  StreamChatHudMessagePayload,
  SvcActionPayload,
} from "./protocol.js";
import { createDefaultFlashbackState } from "./flashbackService.js";

export interface OverlayStatusSnapshot {
  enabled: boolean;
  running: boolean;
  port: number;
  connectedClients: number;
  visible: boolean;
  pauseOnOpen: boolean;
  overlayScale: number;
  overlayKeybind: OverlayKeybind;
  hudConfig: HudPinConfig;
  privacyGuard: PrivacyGuardConfig;
  performanceMode: PerformanceModeConfig;
  performanceModeActive: boolean;
  powerProfile: PowerProfileId;
  preferNativeOverlay: boolean;
  overlayRenderModePreference: OverlayRenderModePreference;
  renderMode: OverlayRenderMode;
  osrFpsState: OsrFpsState;
  world3dLyricsEnabled: boolean;
  compatCapabilities: CompatCapabilities | null;
  radialWheel: RadialWheelConfig;
  radialState: RadialWheelRuntimeState;
  cleanCaptureActive: boolean;
  displayState: GameDisplayState;
  pendingLockedOpsCount: number;
  pendingLockedOps: PendingLockedFileOp[];
  enhancedHotSwapEnabled: boolean;
  jbrRuntime: JbrRuntimeStatus;
  telemetry: OverlayTelemetry;
  context: GameContextState;
  stagedQueue: StagedModAction[];
  recentHotswapResults: HotswapResultRecord[];
}

export function resolveEffectiveOverlayRenderMode(options: {
  preferNativeOverlay: boolean;
  overlayRenderMode?: OverlayRenderModePreference;
  fullscreen: boolean;
  cleanCaptureActive: boolean;
}): OverlayRenderMode {
  if (options.cleanCaptureActive) return "native";
  if (options.overlayRenderMode === "native") return "native";
  if (options.overlayRenderMode === "osr") return "osr";
  if (options.preferNativeOverlay && !options.fullscreen) return "native";
  return "osr";
}

export class DesktopOverlayService {
  private bridge: OverlayBridgeServer | null = null;
  private offscreen: OffscreenOverlayWindow | null = null;
  private nativeWindow: NativeOverlayWindow | null = null;
  private enabled = true;
  private initialKeybind: OverlayKeybind = { key: "Tab", shift: true, ctrl: false, alt: false };
  private initialHudConfig: HudPinConfig = { ...DEFAULT_HUD_PIN_CONFIG };
  private initialStreamChatHud: StreamChatHudConfig = {
    pinned: false,
    position: "bottom-right",
    compact: true,
    maxMessages: 6,
  };
  private initialVoiceHud: VoiceHudConfig = { ...DEFAULT_VOICE_HUD_CONFIG };
  private initialMusicHud: MusicHudConfig = { ...DEFAULT_MUSIC_HUD_CONFIG };
  private initialWaypointHud: WaypointHudConfig = { ...DEFAULT_WAYPOINT_HUD_CONFIG };
  private initialChatHistory: ChatHistoryConfig = { ...DEFAULT_CHAT_HISTORY_CONFIG, mentionKeywords: [] };
  private playerDeathHandler:
    | ((event: { x: number; y: number; z: number; dimension: string; worldName?: string; worldKey?: string }) => Promise<void>)
    | null = null;
  private worldContextChangeHandler: ((ctx: GameContextState) => Promise<void>) | null = null;
  private initialAutoMuteGameMusic = true;
  private localMusicPlaying = false;
  private smtcMusicPlaying = false;
  private lastSentGameMusicPlaying = false;
  private smtcSyncMode: SmtcSyncMode = "persistent";
  private musicTabOpen = false;
  private smtcUpdateListenerBound = false;
  private lastSmtcSnap: WindowsSmtcNowPlaying | null = null;
  private lastSmtcLyricsKey = "";
  private lastSmtcLyrics: TrackLyricsResult | null = null;
  private lastSentMusicHudSig = "";
  private svcStateListeners = new Set<(state: SimpleVoiceChatState) => void>();
  private flashbackStateListeners = new Set<(state: FlashbackStateSnapshot) => void>();
  private streamChatSyncProvider: (() => { messages: StreamChatHudMessagePayload[]; connected: boolean }) | null = null;
  private initialPrivacyGuard: PrivacyGuardConfig = { ...DEFAULT_PRIVACY_GUARD_CONFIG };
  private initialPerformanceMode: PerformanceModeConfig = { ...DEFAULT_PERFORMANCE_MODE_CONFIG };
  private initialRadialWheel: RadialWheelConfig = {
    keybind: { ...DEFAULT_RADIAL_WHEEL_CONFIG.keybind },
    slots: [...DEFAULT_RADIAL_WHEEL_CONFIG.slots],
  };
  private powerProfile: PowerProfileId = "balanced";
  private preferNativeOverlay = true;
  private overlayRenderModePreference: OverlayRenderModePreference = "auto";
  private blurMode: OverlayBlurMode = "auto";
  private overlayIdleUnloadSec: OverlayIdleUnloadSec = 60;
  private world3dLyricsEnabled = false;
  private killSwitchLifecycleHook: ((enabled: boolean) => void) | null = null;
  private autoPerfTriggered = false;
  private switchedFullscreenForCapture = false;
  private activeRecorderHost: OverlayRenderMode | null = null;
  private autoJbrAttemptedForSession = false;
  private autoJbrInstalling = false;
  private preloadDir = "";
  private rendererDir = "";
  private statusListeners = new Set<(status: OverlayStatusSnapshot) => void>();
  private telemetryListeners = new Set<(telemetry: OverlayTelemetry) => void>();
  private clientConfigSyncListeners = new Set<
    (cfg: {
      overlayEnabled?: boolean;
      world3dLyricsEnabled?: boolean;
      powerProfile?: PowerProfileId;
      overlayRenderMode?: OverlayRenderModePreference;
      blurMode?: OverlayBlurMode;
      pauseOnOpen: boolean;
      keybind: OverlayKeybind;
      radialKeybind?: OverlayKeybind;
      hudConfig?: HudPinConfig;
      streamChatHud?: StreamChatHudConfig;
      voiceHud?: VoiceHudConfig;
      musicHud?: MusicHudConfig;
      waypointHud?: WaypointHudConfig;
      chatHistory?: ChatHistoryConfig;
      autoMuteGameMusic?: boolean;
      privacyGuard?: PrivacyGuardConfig;
    }) => void
  >();
  private radialTogglePrivacyHandler: (() => Promise<void>) | null = null;
  private radialTogglePerfHandler: (() => Promise<void>) | null = null;
  private lockedOpsApplier: ((ops: PendingLockedFileOp[]) => Promise<void>) | null = null;
  private singleLockedOpApplier: ((op: PendingLockedFileOp) => Promise<void>) | null = null;
  private pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  private scheduleTimer(fn: () => void, delayMs: number): void {
    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      fn();
    }, delayMs);
    this.pendingTimers.add(timer);
  }

  private clearAllPendingTimers(): void {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }

  onStatusChange(listener: (status: OverlayStatusSnapshot) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onTelemetry(listener: (telemetry: OverlayTelemetry) => void): () => void {
    this.telemetryListeners.add(listener);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  setRadialDirectActionHandlers(handlers: {
    onTogglePrivacy?: () => Promise<void>;
    onTogglePerf?: () => Promise<void>;
  }): void {
    this.radialTogglePrivacyHandler = handlers.onTogglePrivacy ?? null;
    this.radialTogglePerfHandler = handlers.onTogglePerf ?? null;
  }

  onClientConfigSync(
    listener: (cfg: {
      overlayEnabled?: boolean;
      world3dLyricsEnabled?: boolean;
      powerProfile?: PowerProfileId;
      overlayRenderMode?: OverlayRenderModePreference;
      blurMode?: OverlayBlurMode;
      pauseOnOpen: boolean;
      keybind: OverlayKeybind;
      radialKeybind?: OverlayKeybind;
      hudConfig?: HudPinConfig;
      streamChatHud?: StreamChatHudConfig;
      voiceHud?: VoiceHudConfig;
      musicHud?: MusicHudConfig;
      waypointHud?: WaypointHudConfig;
      chatHistory?: ChatHistoryConfig;
      autoMuteGameMusic?: boolean;
      privacyGuard?: PrivacyGuardConfig;
    }) => void,
  ): () => void {
    this.clientConfigSyncListeners.add(listener);
    return () => {
      this.clientConfigSyncListeners.delete(listener);
    };
  }

  setKillSwitchLifecycleHook(hook: ((enabled: boolean) => void) | null): void {
    this.killSwitchLifecycleHook = hook;
  }

  configurePaths(preloadDir: string, rendererDir: string): void {
    this.preloadDir = preloadDir;
    this.rendererDir = rendererDir;
  }

  setPlayerDeathHandler(
    handler:
      | ((event: { x: number; y: number; z: number; dimension: string; worldName?: string; worldKey?: string }) => Promise<void>)
      | null,
  ): void {
    this.playerDeathHandler = handler;
  }

  setWorldContextChangeHandler(handler: ((ctx: GameContextState) => Promise<void>) | null): void {
    this.worldContextChangeHandler = handler;
  }

  onSvcStateChange(listener: (state: SimpleVoiceChatState) => void): () => void {
    this.svcStateListeners.add(listener);
    return () => {
      this.svcStateListeners.delete(listener);
    };
  }

  onFlashbackStateChange(listener: (state: FlashbackStateSnapshot) => void): () => void {
    this.flashbackStateListeners.add(listener);
    return () => {
      this.flashbackStateListeners.delete(listener);
    };
  }

  setStreamChatSyncProvider(
    provider: (() => { messages: StreamChatHudMessagePayload[]; connected: boolean }) | null,
  ): void {
    this.streamChatSyncProvider = provider;
  }

  setLockedOpsApplier(
    applier: (ops: PendingLockedFileOp[]) => Promise<void>,
    singleOpApplier?: (op: PendingLockedFileOp) => Promise<void>
  ): void {
    this.lockedOpsApplier = applier;
    this.singleLockedOpApplier = singleOpApplier ?? null;
  }

  private getEffectiveRenderMode(): OverlayRenderMode {
    return resolveEffectiveOverlayRenderMode({
      preferNativeOverlay: this.preferNativeOverlay,
      overlayRenderMode: this.overlayRenderModePreference,
      fullscreen: Boolean(this.bridge?.currentDisplayState.fullscreen),
      cleanCaptureActive: Boolean(this.bridge?.isCleanCaptureActive),
    });
  }

  private scheduleOverlayIdleUnloadIfAllowed(): void {
    if (this.overlayIdleUnloadSec <= 0) return;
    if (this.bridge?.isVisible) return;
    if (this.isRecorderBusy() || this.localMusicPlaying) return;
    const delayMs = this.overlayIdleUnloadSec * 1000;
    if (this.nativeWindow?.isRunning()) {
      this.nativeWindow.scheduleIdleDestroy(delayMs);
    }
    if (this.offscreen?.isRunning()) {
      this.offscreen.scheduleIdleDestroy(delayMs);
    }
  }

  private isRecorderBusy(): boolean {
    return getRecorderRuntimeState().mode !== "idle";
  }

  private ensureNativeWindow(): NativeOverlayWindow | null {
    if (!this.preloadDir || !this.rendererDir) return null;
    if (!this.nativeWindow) {
      this.nativeWindow = new NativeOverlayWindow({
        preloadDir: this.preloadDir,
        rendererDir: this.rendererDir,
        onRequestCloseOverlay: () => this.closeOverlay(),
        getOverlayKeybind: () => this.bridge?.currentOverlayKeybind ?? this.initialKeybind,
      });
    }
    return this.nativeWindow;
  }

  private ensureOffscreenWindow(): OffscreenOverlayWindow | null {
    if (!this.bridge || !this.preloadDir || !this.rendererDir) return null;
    if (!this.offscreen) {
      this.offscreen = new OffscreenOverlayWindow({
        preloadDir: this.preloadDir,
        rendererDir: this.rendererDir,
        bridge: this.bridge,
      });
    }
    if (!this.offscreen.isRunning()) {
      this.offscreen.start();
      this.syncPerformanceScale();
    }
    return this.offscreen;
  }

  private destroyOffscreenIfUnused(): void {
    if (!this.offscreen) return;
    if (this.activeRecorderHost === "osr" && this.isRecorderBusy()) return;
    this.offscreen.stop();
    this.offscreen = null;
  }

  private syncRenderModeAndWindows(): void {
    if (!this.bridge) return;
    const mode = this.getEffectiveRenderMode();
    const visible = this.bridge.isVisible;
    const cleanCapture = this.bridge.isCleanCaptureActive;
    const display = this.bridge.currentDisplayState;

    this.bridge.setRenderMode(
      mode,
      this.powerProfile,
      this.overlayRenderModePreference,
      this.blurMode
    );

    if (mode === "native") {
      // Stop & destroy idle OSR renderer to reclaim 100% of OSR RAM/GPU overhead
      if (this.offscreen) {
        if (cleanCapture) {
          this.offscreen.setCleanCapturePassthrough(true);
        }
        this.destroyOffscreenIfUnused();
      }
      if (visible || cleanCapture) {
        const nativeWin = this.ensureNativeWindow();
        if (nativeWin) {
          nativeWin.cancelIdleDestroy();
          nativeWin.setContentProtectionEnabled(cleanCapture);
          nativeWin.updateGameBounds(display);
          nativeWin.setActive(true);
          nativeWin.setOverlayVisible(visible);
        }
      } else if (this.nativeWindow?.isRunning()) {
        this.nativeWindow.setContentProtectionEnabled(cleanCapture);
        this.nativeWindow.setOverlayVisible(false);
        this.scheduleOverlayIdleUnloadIfAllowed();
      }
      return;
    }

    // Exclusive Fullscreen / OSR Mode: create OffscreenOverlayWindow strictly on-demand
    if (this.nativeWindow?.isRunning()) {
      this.nativeWindow.setOverlayVisible(false);
      this.nativeWindow.setActive(false);
      if (this.activeRecorderHost !== "native" || !this.isRecorderBusy()) {
        this.nativeWindow.scheduleIdleDestroy(5_000);
      }
    }

    if (visible) {
      const osr = this.ensureOffscreenWindow();
      osr?.cancelIdleDestroy();
      osr?.setCleanCapturePassthrough(false);
    } else if (this.offscreen && this.bridge.connectedClientCount === 0) {
      this.destroyOffscreenIfUnused();
    } else if (this.offscreen?.isRunning()) {
      this.scheduleOverlayIdleUnloadIfAllowed();
    }
  }

  private emitStatusChange(): void {
    const snapshot = this.getStatus();
    if (this.offscreen?.isRunning()) {
      this.offscreen.notifyStateChanged("overlay:statusChanged", snapshot);
    }
    if (this.nativeWindow?.isRunning()) {
      this.nativeWindow.notifyStateChanged("overlay:statusChanged", snapshot);
    }
    for (const listener of this.statusListeners) {
      try {
        listener(snapshot);
      } catch {}
    }
  }

  private emitTelemetryToVisibleOverlay(tel: OverlayTelemetry): void {
    if (!this.bridge?.isVisible) return;
    const mode = this.getEffectiveRenderMode();
    if (mode === "native") {
      if (this.nativeWindow?.isOverlayVisible()) {
        this.nativeWindow.notifyStateChanged("overlay:telemetry", tel);
      }
    } else if (this.offscreen?.isRunning()) {
      this.offscreen.notifyStateChanged("overlay:telemetry", tel);
    }
    for (const listener of this.telemetryListeners) {
      try {
        listener(tel);
      } catch {}
    }
  }

  async start(preloadDir: string, rendererDir: string): Promise<void> {
    this.preloadDir = preloadDir;
    this.rendererDir = rendererDir;
    if (!this.enabled) return;

    if (!this.bridge) {
      this.bridge = new OverlayBridgeServer();
      const loadedSettings = getCachedDesktopSettings();
      this.initialPrivacyGuard = { ...loadedSettings.privacyGuard };
      this.initialPerformanceMode = { ...loadedSettings.performanceMode };
      this.initialRadialWheel = {
        keybind: { ...loadedSettings.radialWheel.keybind },
        slots: [...loadedSettings.radialWheel.slots],
      };
      this.powerProfile = loadedSettings.powerProfile;
      this.preferNativeOverlay = loadedSettings.preferNativeOverlay;
      this.overlayRenderModePreference = loadedSettings.overlayRenderMode;
      this.blurMode = loadedSettings.blurMode;
      this.overlayIdleUnloadSec = loadedSettings.overlayIdleUnloadSec;
      this.world3dLyricsEnabled = loadedSettings.world3dLyricsEnabled;
      this.smtcSyncMode = loadedSettings.smtcSyncMode;

      this.bridge.setOverlayKeybind(this.initialKeybind);
      this.bridge.setHudConfig(this.initialHudConfig);
      this.bridge.setStreamChatHudConfig(this.initialStreamChatHud);
      this.bridge.setVoiceHudConfig(this.initialVoiceHud);
      this.bridge.setMusicHudConfig(this.initialMusicHud);
      this.bridge.setWaypointHudConfig(this.initialWaypointHud);
      this.bridge.setChatHistoryConfig(this.initialChatHistory);
      this.bridge.setAutoMuteGameMusic(this.initialAutoMuteGameMusic);
      this.bridge.setWorld3dLyricsEnabled(this.world3dLyricsEnabled);
      this.bridge.setPrivacyGuard(this.initialPrivacyGuard);
      this.bridge.setRadialKeybind(this.initialRadialWheel.keybind, this.initialRadialWheel.slots);
      this.bridge.setRenderMode(
        this.getEffectiveRenderMode(),
        this.powerProfile,
        this.overlayRenderModePreference,
        this.blurMode
      );

      const notify = () => this.emitStatusChange();
      this.bridge.on("connection", () => {
        this.nativeWindow?.cancelIdleDestroy();
        this.syncRenderModeAndWindows();
        if (this.initialStreamChatHud.pinned && this.streamChatSyncProvider) {
          const snap = this.streamChatSyncProvider();
          this.bridge?.syncStreamChatMessages(snap.messages, snap.connected);
        }
        if (this.localMusicPlaying || this.smtcMusicPlaying) {
          this.syncEffectiveMusicPlaybackState(true);
        }
        this.reconcileMusicHudTicker();
        this.maybeAutoActivateJbrHotSwap();
        notify();
      });
      this.bridge.on("disconnect", () => {
        this.nativeWindow?.setOverlayVisible(false);
        if (this.bridge?.connectedClientCount === 0 && !minecraftRelaunchManager.isRelaunching()) {
          this.autoJbrAttemptedForSession = false;
        }
        if (this.bridge?.connectedClientCount === 0 && this.isRecorderBusy()) {
          void this.dispatchRecorderCommand({
            type: "stop",
            restoreFullscreenAfterRecord: false,
          });
          this.endCleanCapture({ restoreFullscreenAfterRecord: false });
        }
        if (this.bridge?.connectedClientCount === 0) {
          this.destroyOffscreenIfUnused();
          if (!this.isRecorderBusy() && !this.localMusicPlaying) {
            this.nativeWindow?.scheduleIdleDestroy(30_000);
          }
          this.reconcileMusicHudTicker();
        }
        notify();
        if (
          this.bridge?.connectedClientCount === 0 &&
          minecraftRelaunchManager.getPendingOps().length > 0 &&
          !minecraftRelaunchManager.isRelaunching() &&
          this.singleLockedOpApplier
        ) {
          const singleOp = this.singleLockedOpApplier;
          this.scheduleTimer(() => {
            if (this.bridge && this.bridge.connectedClientCount > 0) return;
            void minecraftRelaunchManager
              .tryFlushPendingOpsIfProcessExited(singleOp)
              .then((res) => {
                if (res.appliedCount > 0) {
                  this.emitStatusChange();
                }
              })
              .catch(() => {});
          }, 900);
        }
      });
      this.bridge.on("visibility", (visible: boolean) => {
        this.syncRenderModeAndWindows();
        notify();
        if (visible && this.bridge) {
          this.emitTelemetryToVisibleOverlay(this.bridge.currentTelemetry);
          if (this.bridge.currentFlashbackState.installed) {
            this.notifyRenderer("flashback:stateChanged", this.bridge.currentFlashbackState);
          }
        }
      });
      this.bridge.on("radial-state", (state: RadialWheelRuntimeState) => {
        if (this.offscreen?.isRunning()) {
          this.offscreen.notifyStateChanged("overlay:radialState", state);
        }
        if (this.nativeWindow?.isRunning()) {
          this.nativeWindow.notifyStateChanged("overlay:radialState", state);
        }
        notify();
      });
      this.bridge.on("radial-action", (action: RadialActionId) => {
        void this.handleRadialActionFromClient(action);
      });
      this.bridge.on("display-state", (display: GameDisplayState) => {
        this.nativeWindow?.updateGameBounds(display);
        this.syncRenderModeAndWindows();
        notify();
      });
      this.bridge.on("clean-capture-changed", notify);
      this.bridge.on("render-mode-changed", notify);
      this.bridge.on("compat-capabilities", () => {
        notify();
      });
      this.bridge.on("context", (ctx: GameContextState) => {
        this.maybeAutoActivateJbrHotSwap();
        notify();
        this.notifyRenderer("worldHub:worldContextChanged", ctx);
        if (this.worldContextChangeHandler) {
          void this.worldContextChangeHandler(ctx).catch(() => {});
        }
      });
      this.bridge.on("svc-state", (state: SimpleVoiceChatState) => {
        this.notifyRenderer("socialHub:svcStateChanged", state);
        for (const listener of this.svcStateListeners) {
          try {
            listener(state);
          } catch {}
        }
      });
      this.bridge.on("flashback-state", (state: FlashbackStateSnapshot) => {
        if (this.bridge?.isVisible) {
          this.notifyRenderer("flashback:stateChanged", state);
        }
        for (const listener of this.flashbackStateListeners) {
          try {
            listener(state);
          } catch {}
        }
      });
      this.bridge.on("chat-message", (entry: ChatHistoryEntry) => {
        this.notifyRenderer("worldHub:chatMessage", entry);
      });
      this.bridge.on(
        "player-death",
        (death: { x: number; y: number; z: number; dimension: string; worldName?: string; worldKey?: string }) => {
          if (this.playerDeathHandler) {
            void this.playerDeathHandler(death).catch(() => {});
          }
        },
      );
      this.bridge.on("staged-changed", notify);
      this.bridge.on("config-changed", notify);
      this.bridge.on("hotswap-result", (record: HotswapResultRecord) => {
        notify();
        if (
          record.success &&
          !record.requiresRestart &&
          (record.action === "remove" || record.action === "update" || record.action === "toggle") &&
          minecraftRelaunchManager.getPendingOps().length > 0 &&
          this.singleLockedOpApplier
        ) {
          const singleOp = this.singleLockedOpApplier;
          this.scheduleTimer(() => {
            void minecraftRelaunchManager
              .tryFlushPendingOpsNow(singleOp)
              .then((res) => {
                if (res.appliedCount > 0) {
                  this.emitStatusChange();
                }
              })
              .catch(() => {});
          }, 250);
        }
      });
      // Emit lightweight telemetry only while an overlay window is visible.
      this.bridge.on("telemetry", (tel: OverlayTelemetry) => {
        const perfFlipped = this.evaluateAutoPerformanceMode(tel);
        if (perfFlipped) {
          notify();
        }
        this.emitTelemetryToVisibleOverlay(tel);
      });
      this.bridge.on(
        "config-synced-from-client",
        (cfg: {
          overlayEnabled?: boolean;
          world3dLyricsEnabled?: boolean;
          powerProfile?: PowerProfileId;
          overlayRenderMode?: OverlayRenderModePreference;
          blurMode?: OverlayBlurMode;
          pauseOnOpen: boolean;
          keybind: OverlayKeybind;
          radialKeybind?: OverlayKeybind;
          hudConfig?: HudPinConfig;
          streamChatHud?: StreamChatHudConfig;
          voiceHud?: VoiceHudConfig;
          musicHud?: MusicHudConfig;
          waypointHud?: WaypointHudConfig;
          chatHistory?: ChatHistoryConfig;
          autoMuteGameMusic?: boolean;
          privacyGuard?: PrivacyGuardConfig;
        }) => {
          this.initialKeybind = { ...cfg.keybind };
          if (typeof cfg.world3dLyricsEnabled === "boolean") {
            this.world3dLyricsEnabled = cfg.world3dLyricsEnabled;
          }
          if (cfg.radialKeybind) {
            this.initialRadialWheel = {
              ...this.initialRadialWheel,
              keybind: { ...cfg.radialKeybind },
            };
          }
          if (cfg.hudConfig) {
            this.initialHudConfig = { ...cfg.hudConfig };
          }
          if (cfg.streamChatHud) {
            this.initialStreamChatHud = { ...cfg.streamChatHud };
            if (cfg.streamChatHud.pinned && this.streamChatSyncProvider) {
              const snap = this.streamChatSyncProvider();
              this.bridge?.syncStreamChatMessages(snap.messages, snap.connected);
            }
          }
          if (cfg.voiceHud) {
            this.initialVoiceHud = { ...cfg.voiceHud };
          }
          if (cfg.musicHud) {
            this.initialMusicHud = { ...cfg.musicHud };
            this.reconcileMusicHudTicker();
          }
          if (cfg.waypointHud) {
            this.initialWaypointHud = { ...cfg.waypointHud };
          }
          if (cfg.chatHistory) {
            this.initialChatHistory = {
              ...cfg.chatHistory,
              mentionKeywords: [...cfg.chatHistory.mentionKeywords],
            };
          }
          if (typeof cfg.autoMuteGameMusic === "boolean") {
            this.initialAutoMuteGameMusic = cfg.autoMuteGameMusic;
            this.reconcileMusicHudTicker();
            this.syncEffectiveMusicPlaybackState(true);
          }
          if (cfg.privacyGuard) {
            this.initialPrivacyGuard = { ...cfg.privacyGuard };
          }
          for (const listener of this.clientConfigSyncListeners) {
            try {
              listener(cfg);
            } catch {}
          }
          if (cfg.overlayEnabled === false && this.enabled) {
            void this.setEnabled(false);
            return;
          }
          notify();
        },
      );
      this.bridge.on("relaunch-spec", (spec: MinecraftLaunchSpec) => {
        const mcVersion = this.bridge?.context.mcVersion;
        const specWithVersion: MinecraftLaunchSpec = {
          ...spec,
          ...(mcVersion ? { mcVersion } : {}),
        };
        const useJbr = getCachedDesktopSettings().enhancedHotSwapRuntime;
        const jbrStatus = getJbrRuntimeStatus(mcVersion);
        const jbrOverride =
          useJbr && jbrStatus.installed && jbrStatus.javaExePath
            ? { javaExe: jbrStatus.javaExePath, agentJarPath: AGENT_JAR_PATH }
            : null;
        void minecraftRelaunchManager
          .executeRelaunchPlan(specWithVersion, this.lockedOpsApplier ?? undefined, jbrOverride)
          .finally(() => {
            this.emitStatusChange();
          });
      });
    }
    await this.bridge.start();

    // Overlay windows are spawned lazily on demand when Minecraft opens the overlay or runs a media command.
    this.emitStatusChange();
  }

  private async handleRadialActionFromClient(action: RadialActionId): Promise<void> {
    // Handle lightweight zero-UI actions directly in Main Process without waking Chromium
    if (action === "reload-shaders") {
      this.triggerAssetReload("shader");
      return;
    }
    if (action === "mute-svc") {
      this.bridge?.dispatchSvcAction({ action: "toggle-mute" });
      return;
    }
    if (action === "privacy-toggle" && this.radialTogglePrivacyHandler) {
      await this.radialTogglePrivacyHandler().catch(() => {});
      return;
    }
    if (action === "perf-toggle" && this.radialTogglePerfHandler) {
      await this.radialTogglePerfHandler().catch(() => {});
      return;
    }

    const flashbackActive =
      Boolean(this.bridge?.currentCompatCapabilities?.flashback) &&
      getCachedDesktopSettings().compat.moduleOverrides?.flashback !== "disabled";
    if (flashbackActive && (action === "record-toggle" || action === "save-replay")) {
      const fbMode = this.bridge?.currentFlashbackState.mode ?? "idle";
      if (action === "record-toggle") {
        if (fbMode === "exporting") {
          return;
        }
        const fbAction =
          fbMode === "in-replay"
            ? "replay-toggle-pause"
            : fbMode === "recording" || fbMode === "paused"
              ? "finish"
              : "start";
        await this.dispatchFlashbackAction({ action: fbAction }).catch(() => {});
        return;
      }
      if (fbMode === "recording" || fbMode === "paused") {
        await this.dispatchFlashbackAction({
          action: "add-marker",
          colour: 0xef4444,
          description: "Quick Marker",
        }).catch(() => {});
        return;
      }
    }

    const mode = this.getEffectiveRenderMode();
    if (mode === "native") {
      const nativeWin = this.ensureNativeWindow();
      nativeWin?.ensureReadyAndNotify("overlay:radialAction", action);
    } else {
      const osr = this.ensureOffscreenWindow();
      osr?.ensureReadyAndNotify("overlay:radialAction", action);
    }
  }

  async stop(): Promise<void> {
    this.clearAllPendingTimers();
    this.stopMusicHudTicker();
    this.activeRecorderHost = null;
    this.offscreen?.stop();
    this.offscreen = null;
    this.nativeWindow?.stop();
    this.nativeWindow = null;
    if (this.bridge) {
      await this.bridge.stop();
      this.bridge = null;
    }
    this.emitStatusChange();
  }

  async setEnabled(enabled: boolean): Promise<OverlayStatusSnapshot> {
    const nextEnabled = Boolean(enabled);
    this.enabled = nextEnabled;
    if (nextEnabled) {
      if (this.preloadDir && this.rendererDir) {
        await this.start(this.preloadDir, this.rendererDir);
      }
      this.killSwitchLifecycleHook?.(true);
    } else {
      if (this.bridge && this.bridge.connectedClientCount > 0) {
        this.bridge.sendKillSwitch(false);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      await this.stop();
      this.killSwitchLifecycleHook?.(false);
    }
    return this.getStatus();
  }

  setInitialEnabledState(enabled: boolean): void {
    this.enabled = Boolean(enabled);
  }

  setOverlayRenderModePreference(mode: OverlayRenderModePreference): OverlayStatusSnapshot {
    this.overlayRenderModePreference = mode;
    this.preferNativeOverlay = mode !== "osr";
    this.syncRenderModeAndWindows();
    this.emitStatusChange();
    return this.getStatus();
  }

  setOverlayIdleUnloadSec(sec: OverlayIdleUnloadSec): void {
    this.overlayIdleUnloadSec = sec;
    if (sec === 0) {
      this.nativeWindow?.cancelIdleDestroy();
      this.offscreen?.cancelIdleDestroy();
    } else if (!this.bridge?.isVisible) {
      this.scheduleOverlayIdleUnloadIfAllowed();
    }
  }

  setWorld3dLyricsEnabled(enabled: boolean): OverlayStatusSnapshot {
    this.world3dLyricsEnabled = Boolean(enabled);
    this.bridge?.setWorld3dLyricsEnabled(this.world3dLyricsEnabled);
    this.emitStatusChange();
    return this.getStatus();
  }

  setSmtcSyncMode(mode: SmtcSyncMode): void {
    this.smtcSyncMode = mode;
    this.reconcileMusicHudTicker();
  }

  setMusicTabOpen(open: boolean): void {
    const next = Boolean(open);
    if (this.musicTabOpen === next) return;
    this.musicTabOpen = next;
    this.reconcileMusicHudTicker();
  }

  triggerAssetReload(assetType: "shader" | "resourcepack" | "all"): boolean {
    if (!this.bridge?.isRunning) return false;
    this.bridge.triggerAssetReload(assetType);
    return true;
  }

  async requestRuntimeMods(): Promise<{ modMenuInstalled: boolean; mods: RuntimeModEntry[] }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      throw new Error("Minecraft Companion Mod is not connected");
    }
    return this.bridge.sendRequest(
      (requestId) => ({
        type: "mods:list-request",
        requestId,
      }),
      5_000,
    );
  }

  async openModConfigScreen(modId: string): Promise<{ modId: string; success: boolean; error?: string }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return { modId, success: false, error: "Minecraft Companion Mod is not connected" };
    }
    return this.bridge.sendRequest((requestId) => ({
      type: "mods:open-config-screen",
      requestId,
      modId,
    }));
  }

  async requestGraphicsStatus(): Promise<GraphicsStackStatus | null> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return null;
    }
    return this.bridge.sendRequest((requestId) => ({
      type: "graphics:status-request",
      requestId,
    }));
  }

  async requestResourcePacks(): Promise<RuntimeResourcePackEntry[]> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      throw new Error("Minecraft Companion Mod is not connected");
    }
    return this.bridge.sendRequest((requestId) => ({
      type: "resourcepacks:list-request",
      requestId,
    }));
  }

  async applyResourcePacks(selectedIds: string[]): Promise<{ success: boolean; error?: string }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return { success: false, error: "Minecraft Companion Mod is not connected" };
    }
    return this.bridge.sendRequest(
      (requestId) => ({
        type: "resourcepacks:apply",
        requestId,
        selectedIds,
      }),
      15_000,
    );
  }

  async requestKeybinds(): Promise<{
    controllingInstalled: boolean;
    searchablesInstalled: boolean;
    keybinds: RuntimeKeybindEntry[];
  }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      throw new Error("Minecraft Companion Mod is not connected");
    }
    return this.bridge.sendRequest(
      (requestId) => ({
        type: "keybinds:list-request",
        requestId,
      }),
      5_000,
    );
  }

  async rebindKey(payload: {
    name: string;
    keyCode?: number;
    keyName?: string;
    shift?: boolean;
    ctrl?: boolean;
    alt?: boolean;
    unbound?: boolean;
    resetDefault?: boolean;
  }): Promise<{ success: boolean; error?: string }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return { success: false, error: "Minecraft Companion Mod is not connected" };
    }
    return this.bridge.sendRequest((requestId) => ({
      type: "keybinds:rebind",
      requestId,
      ...payload,
    }));
  }

  openControlsScreen(): boolean {
    if (!this.bridge || this.bridge.connectedClientCount === 0) return false;
    return this.bridge.sendControlMessage({ type: "keybinds:open-controls" });
  }

  dispatchModAction(action: Omit<StagedModAction, "id" | "createdAt">) {
    if (!this.bridge) {
      return { appliedImmediately: false, entry: null };
    }
    return this.bridge.dispatchModAction(action);
  }

  notifyRenderer(channel: string, payload?: unknown): void {
    if (this.offscreen?.isRunning()) {
      this.offscreen.notifyStateChanged(channel, payload);
    }
    if (this.nativeWindow?.isRunning()) {
      this.nativeWindow.notifyStateChanged(channel, payload);
    }
  }

  /**
   * Single-owner MediaRecorder command router.
   * Coordinates Native vs OSR host so only ONE BrowserWindow ever owns MediaRecorder.
   */
  async dispatchRecorderCommand(
    command: RecorderCommandPayload | { type?: string; cleanCapture?: boolean; restoreFullscreenAfterRecord?: boolean }
  ): Promise<boolean> {
    if (!command || typeof command !== "object") return false;

    if (command.type === "stop") {
      const host = this.activeRecorderHost;
      if (host === "native" && this.nativeWindow?.isRunning()) {
        this.nativeWindow.notifyStateChanged("media:recorderCommand", command);
        return true;
      }
      if (host === "osr" && this.offscreen?.isRunning()) {
        this.offscreen.notifyStateChanged("media:recorderCommand", command);
        return true;
      }
      if (this.nativeWindow?.isRunning()) {
        this.nativeWindow.notifyStateChanged("media:recorderCommand", command);
        return true;
      }
      if (this.offscreen?.isRunning()) {
        this.offscreen.notifyStateChanged("media:recorderCommand", command);
        return true;
      }
      return false;
    }

    // Starting recording or quick-clip: if Clean Capture is requested while in Exclusive Fullscreen,
    // transition to Borderless + Native Overlay FIRST so we destroy OSR and keep only 1 window alive.
    const wantsCleanCapture =
      typeof command.cleanCapture === "boolean"
        ? command.cleanCapture
        : getCachedDesktopSettings().recorder.cleanCapture;
    if (wantsCleanCapture && this.bridge && !this.bridge.isCleanCaptureActive) {
      await this.beginCleanCapture({ enableCleanCapture: true });
    }

    const targetHost: OverlayRenderMode = this.getEffectiveRenderMode();
    this.activeRecorderHost = targetHost;

    if (targetHost === "native") {
      const nativeWin = this.ensureNativeWindow();
      if (!nativeWin) return false;
      nativeWin.ensureReadyAndNotify("media:recorderCommand", command);
      return true;
    }

    const osr = this.ensureOffscreenWindow();
    if (!osr) return false;
    osr.ensureReadyAndNotify("media:recorderCommand", command);
    return true;
  }

  notifyRecorderModeChanged(mode: "idle" | "recording" | "clipping"): void {
    if (mode === "idle") {
      this.activeRecorderHost = null;
      this.syncRenderModeAndWindows();
      if ((this.bridge?.connectedClientCount ?? 0) === 0) {
        this.destroyOffscreenIfUnused();
        this.nativeWindow?.scheduleIdleDestroy(30_000);
      }
    }
  }

  setPauseOnOpen(enabled: boolean): OverlayStatusSnapshot {
    this.bridge?.setPauseOnOpen(enabled);
    return this.getStatus();
  }

  setOverlayScale(scale: number): OverlayStatusSnapshot {
    this.bridge?.setOverlayScale(scale);
    return this.getStatus();
  }

  setOverlayKeybind(keybind: OverlayKeybind): OverlayStatusSnapshot {
    this.initialKeybind = { ...keybind };
    this.bridge?.setOverlayKeybind(keybind);
    this.emitStatusChange();
    return this.getStatus();
  }

  setHudConfig(hudConfig: HudPinConfig): OverlayStatusSnapshot {
    this.initialHudConfig = { ...hudConfig };
    this.bridge?.setHudConfig(hudConfig);
    this.emitStatusChange();
    return this.getStatus();
  }

  setStreamChatHudConfig(config: StreamChatHudConfig): void {
    this.initialStreamChatHud = { ...config };
    this.bridge?.setStreamChatHudConfig(config);
  }

  pushStreamChatMessage(message: StreamChatHudMessagePayload): void {
    if (!this.initialStreamChatHud.pinned) return;
    this.bridge?.pushStreamChatMessage(message);
  }

  syncStreamChatMessages(messages: StreamChatHudMessagePayload[], connected: boolean): void {
    if (!this.initialStreamChatHud.pinned) return;
    this.bridge?.syncStreamChatMessages(messages, connected);
  }

  clearStreamChatHud(): void {
    this.bridge?.clearStreamChatHud();
  }

  setPrivacyGuard(privacyGuard: PrivacyGuardConfig): OverlayStatusSnapshot {
    this.initialPrivacyGuard = { ...privacyGuard };
    this.bridge?.setPrivacyGuard(privacyGuard);
    this.emitStatusChange();
    return this.getStatus();
  }

  setPerformanceMode(config: PerformanceModeConfig): OverlayStatusSnapshot {
    this.initialPerformanceMode = { ...config };
    if (config.mode !== "auto") {
      this.autoPerfTriggered = false;
    }
    this.syncPerformanceScale();
    this.emitStatusChange();
    return this.getStatus();
  }

  setPowerProfile(
    profile: PowerProfileId,
    preferNative?: boolean,
    renderModePref?: OverlayRenderModePreference,
    blurMode?: OverlayBlurMode
  ): OverlayStatusSnapshot {
    this.powerProfile = profile;
    if (renderModePref) {
      this.overlayRenderModePreference = renderModePref;
      this.preferNativeOverlay = renderModePref !== "osr";
    } else if (typeof preferNative === "boolean") {
      this.preferNativeOverlay = preferNative;
    }
    if (blurMode) {
      this.blurMode = blurMode;
    }
    this.syncPerformanceScale();
    this.syncRenderModeAndWindows();
    this.emitStatusChange();
    return this.getStatus();
  }

  setPreferNativeOverlay(preferNative: boolean): OverlayStatusSnapshot {
    this.preferNativeOverlay = Boolean(preferNative);
    this.syncRenderModeAndWindows();
    this.emitStatusChange();
    return this.getStatus();
  }

  setRadialWheelConfig(config: RadialWheelConfig): OverlayStatusSnapshot {
    this.initialRadialWheel = {
      keybind: { ...config.keybind },
      slots: [...config.slots],
    };
    this.bridge?.setRadialKeybind(this.initialRadialWheel.keybind, this.initialRadialWheel.slots);
    this.emitStatusChange();
    return this.getStatus();
  }

  async beginCleanCapture(options?: { enableCleanCapture?: boolean; restoreFullscreenAfterRecord?: boolean }): Promise<OverlayStatusSnapshot> {
    const cleanEnabled = options?.enableCleanCapture ?? getCachedDesktopSettings().recorder.cleanCapture;
    if (!cleanEnabled) {
      return this.getStatus();
    }
    const display = this.bridge?.currentDisplayState;
    const switchingFullscreen = Boolean(display?.fullscreen);
    if (switchingFullscreen) {
      this.switchedFullscreenForCapture = true;
      this.bridge?.requestDisplayMode("borderless-for-capture");
    } else {
      this.switchedFullscreenForCapture = false;
    }
    this.bridge?.setCleanCaptureActive(true);
    this.bridge?.setRenderMode("native", this.powerProfile);
    if (this.offscreen) {
      this.offscreen.setCleanCapturePassthrough(true);
      this.destroyOffscreenIfUnused();
    }
    const nativeWin = this.ensureNativeWindow();
    if (nativeWin) {
      nativeWin.setContentProtectionEnabled(true);
      if (display) {
        nativeWin.updateGameBounds(display);
      }
      nativeWin.setActive(true);
      nativeWin.setOverlayVisible(Boolean(this.bridge?.isVisible));
    }
    this.emitStatusChange();

    // Wait briefly so Companion Mod skips drawing OpenGL overlay (and transitions out of
    // Exclusive Fullscreen if needed) before MediaRecorder captures frame 0.
    await new Promise((resolve) => setTimeout(resolve, switchingFullscreen ? 450 : 200));
    return this.getStatus();
  }

  endCleanCapture(options?: { restoreFullscreenAfterRecord?: boolean }): OverlayStatusSnapshot {
    const shouldRestore =
      options?.restoreFullscreenAfterRecord ?? getCachedDesktopSettings().recorder.restoreFullscreenAfterRecord;
    this.bridge?.setCleanCaptureActive(false);
    this.nativeWindow?.setContentProtectionEnabled(false);
    if (this.switchedFullscreenForCapture && shouldRestore) {
      this.bridge?.requestDisplayMode("restore-fullscreen");
    }
    this.switchedFullscreenForCapture = false;
    this.syncRenderModeAndWindows();
    this.emitStatusChange();
    return this.getStatus();
  }

  private isPerformanceModeEffective(): boolean {
    if (this.initialPerformanceMode.mode === "on") return true;
    if (this.initialPerformanceMode.mode === "auto") return this.autoPerfTriggered;
    return false;
  }

  private evaluateAutoPerformanceMode(tel: OverlayTelemetry): boolean {
    if (this.initialPerformanceMode.mode !== "auto") return false;
    if (!tel.inWorld || tel.fps <= 0) return false;
    const threshold = this.initialPerformanceMode.autoFpsThreshold;
    const nextTriggered = this.autoPerfTriggered
      ? tel.fps < threshold + 8 // Hysteresis prevents rapid flapping
      : tel.fps < threshold;
    if (nextTriggered !== this.autoPerfTriggered) {
      this.autoPerfTriggered = nextTriggered;
      this.syncPerformanceScale();
      return true;
    }
    return false;
  }

  private syncPerformanceScale(): void {
    const effective = this.isPerformanceModeEffective();
    const scale = effective ? this.initialPerformanceMode.osrScaleFactor : 1.0;
    const maxDpr = effective
      ? (this.initialPerformanceMode.maxOsrDpr ?? 1.0)
      : (this.powerProfile === "eco" ? 1.0 : 3.0);
    this.offscreen?.setPerformanceRenderScale(scale);
    this.offscreen?.setMaxOsrDpr(maxDpr);
  }

  notifyStatusUpdated(): void {
    this.emitStatusChange();
  }

  cancelPendingLockedOp(idOrFileName: string): boolean {
    const removed = minecraftRelaunchManager.cancelLockedOp(idOrFileName);
    if (removed) {
      this.emitStatusChange();
    }
    return removed;
  }

  setVoiceHudConfig(next: VoiceHudConfig): void {
    this.initialVoiceHud = { ...next };
    this.bridge?.setVoiceHudConfig(next);
    this.emitStatusChange();
  }

  setMusicHudConfig(next: MusicHudConfig): void {
    this.initialMusicHud = { ...next };
    this.lastSentMusicHudSig = "";
    this.bridge?.setMusicHudConfig(next);
    this.reconcileMusicHudTicker();
    this.emitStatusChange();
  }

  setWaypointHudConfig(next: WaypointHudConfig): void {
    this.initialWaypointHud = { ...next };
    this.bridge?.setWaypointHudConfig(next);
    this.emitStatusChange();
  }

  pushActiveWaypointTarget(target: ActiveWaypointSyncPayload): void {
    this.bridge?.pushActiveWaypointTarget(target);
  }

  setChatHistoryConfig(next: ChatHistoryConfig): void {
    this.initialChatHistory = {
      ...next,
      mentionKeywords: [...next.mentionKeywords],
    };
    this.bridge?.setChatHistoryConfig(this.initialChatHistory);
    this.emitStatusChange();
  }

  clearChatHistory(worldKey?: string): void {
    this.bridge?.clearChatHistory(worldKey);
  }

  async requestServerInfo(): Promise<ServerInfoSnapshot> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      throw new Error("Minecraft Companion Mod is not connected");
    }
    return this.bridge.sendRequest<ServerInfoSnapshot>(
      (requestId) => ({ type: "server:info-request", requestId }),
      4_000,
    );
  }

  async requestChatHistory(worldKey?: string): Promise<ChatHistorySnapshot> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return {
        activeWorldKey: "",
        activeWorldLabel: "",
        selectedWorldKey: worldKey || "",
        availableWorlds: [],
        entries: [],
      };
    }
    return this.bridge.sendRequest<ChatHistorySnapshot>(
      (requestId) => ({ type: "chat:history-request", requestId, ...(worldKey ? { worldKey } : {}) }),
      4_000,
    );
  }

  async requestLagDiagnostics(): Promise<LagDiagnosticsSnapshot> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      throw new Error("Minecraft Companion Mod is not connected");
    }
    return this.bridge.sendRequest<LagDiagnosticsSnapshot>(
      (requestId) => ({ type: "diagnostics:scan-request", requestId }),
      6_000,
    );
  }

  async runSparkCommand(command: string): Promise<{ success: boolean; error?: string }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return { success: false, error: "Minecraft Companion Mod is not connected" };
    }
    const clean = (command || "").trim();
    if (!clean.startsWith("/spark") && !clean.startsWith("spark")) {
      return { success: false, error: "Only /spark or /sparkc diagnostic commands are allowed" };
    }
    return this.bridge.sendRequest<{ success: boolean; error?: string }>(
      (requestId) => ({ type: "diagnostics:run-command", requestId, command: clean }),
      4_000,
    );
  }

  pushMusicHudSync(state: MusicHudSyncPayload): void {
    if (!this.initialMusicHud.pinned || !this.bridge || this.bridge.connectedClientCount === 0) {
      return;
    }
    const sig = JSON.stringify(state);
    if (sig === this.lastSentMusicHudSig) return;
    this.lastSentMusicHudSig = sig;
    this.bridge.pushMusicHudSync(state);
  }

  private stopMusicHudTicker(): void {
    persistentSmtcWatcher.stop();
  }

  private ensureSmtcWatcherListener(): void {
    if (this.smtcUpdateListenerBound) return;
    this.smtcUpdateListenerBound = true;
    persistentSmtcWatcher.on("update", (snap: WindowsSmtcNowPlaying) => {
      void this.handleSmtcSnapshotUpdate(snap);
    });
  }

  private async handleSmtcSnapshotUpdate(snap: WindowsSmtcNowPlaying): Promise<void> {
    this.reportSmtcNowPlaying(snap);
    if (this.musicTabOpen && this.bridge?.isVisible) {
      this.notifyRenderer("socialHub:smtcUpdated", snap);
    }
    if (!this.initialMusicHud.pinned || this.localMusicPlaying) return;

    if (snap.hasSession && snap.title) {
      const key = `${snap.artist.toLowerCase()}::${snap.title.toLowerCase()}`;
      if (key !== this.lastSmtcLyricsKey) {
        this.lastSmtcLyricsKey = key;
        this.lastSmtcLyrics = null;
        if (this.initialMusicHud.showLyrics) {
          try {
            const lyr = await fetchTrackLyrics(
              snap.title,
              snap.artist,
              snap.durationMs > 0 ? snap.durationMs / 1000 : undefined,
            );
            if (this.lastSmtcLyricsKey === key) {
              this.lastSmtcLyrics = lyr;
            }
          } catch {}
        }
      }
    } else {
      this.lastSmtcLyricsKey = "";
      this.lastSmtcLyrics = null;
    }
    this.emitInterpolatedSmtcHud();
  }

  // Start the persistent WinRT watcher only when smtcSyncMode is 'persistent' and a consumer is active.
  private reconcileMusicHudTicker(): void {
    const connected = (this.bridge?.connectedClientCount ?? 0) > 0;
    const pinned = this.initialMusicHud.pinned;
    const settings = getCachedDesktopSettings();
    const wantsAutoMuteSmtc =
      this.initialAutoMuteGameMusic && settings.music.sourceMode === "smtc";
    const shouldRunPersistent =
      this.enabled &&
      this.smtcSyncMode === "persistent" &&
      !this.localMusicPlaying &&
      ((connected && (pinned || wantsAutoMuteSmtc)) || this.musicTabOpen);

    if (!shouldRunPersistent) {
      this.stopMusicHudTicker();
      if (!this.localMusicPlaying && this.smtcMusicPlaying && this.smtcSyncMode === "off") {
        this.smtcMusicPlaying = false;
        this.syncEffectiveMusicPlaybackState();
      }
      return;
    }

    this.ensureSmtcWatcherListener();
    persistentSmtcWatcher.start();
  }

  private syncEffectiveMusicPlaybackState(force = false): void {
    const effectivePlaying = this.localMusicPlaying || this.smtcMusicPlaying;
    if (!force && effectivePlaying === this.lastSentGameMusicPlaying) {
      return;
    }
    this.lastSentGameMusicPlaying = effectivePlaying;
    this.bridge?.sendMusicPlaybackState(effectivePlaying, this.initialAutoMuteGameMusic);
  }

  reportSmtcNowPlaying(snap: WindowsSmtcNowPlaying): void {
    this.lastSmtcSnap = snap;
    const playing = Boolean(snap.hasSession && snap.playbackStatus === "playing");
    if (playing !== this.smtcMusicPlaying) {
      this.smtcMusicPlaying = playing;
      this.syncEffectiveMusicPlaybackState();
    }
  }

  syncMusicAutoMuteConfig(autoMuteGameMusic: boolean): void {
    this.initialAutoMuteGameMusic = Boolean(autoMuteGameMusic);
    this.reconcileMusicHudTicker();
    this.syncEffectiveMusicPlaybackState(true);
  }

  private emitInterpolatedSmtcHud(): void {
    if (!this.initialMusicHud.pinned || this.localMusicPlaying) return;
    const snap = this.lastSmtcSnap;
    if (!snap || !snap.hasSession || !snap.title) {
      this.pushMusicHudSync({
        active: false,
        playing: false,
        title: "",
        artist: "",
        source: "smtc",
        prevLine: "",
        activeLine: "",
        nextLine: "",
        positionMs: 0,
        durationMs: 0,
        updatedAtMs: 0,
        syncedLines: [],
      });
      return;
    }

    const playing = snap.playbackStatus === "playing";
    const elapsed = playing ? Math.max(0, Date.now() - snap.lastUpdatedMs) : 0;
    const estPosMs =
      snap.durationMs > 0
        ? Math.min(snap.durationMs, snap.positionMs + elapsed)
        : snap.positionMs + elapsed;

    const win = this.initialMusicHud.showLyrics
      ? resolveActiveLyricWindow(this.lastSmtcLyrics, estPosMs)
      : { activeIndex: -1, prevLine: "", activeLine: "", nextLine: "" };

    // Send synced lyric timeline once per track/state change so Companion Mod interpolates locally at 60 FPS
    const syncedLines =
      this.initialMusicHud.showLyrics &&
      this.lastSmtcLyrics?.found &&
      this.lastSmtcLyrics.syncedLines.length > 0
        ? this.lastSmtcLyrics.syncedLines
            .slice(0, 200)
            .map((l) => ({ timeMs: Math.max(0, Math.round(l.timeMs)), text: l.text }))
        : undefined;

    this.pushMusicHudSync({
      active: true,
      playing,
      title: snap.title,
      artist: snap.artist || snap.appId,
      source: "smtc",
      prevLine: win.prevLine,
      activeLine: win.activeLine,
      nextLine: win.nextLine,
      positionMs: Math.max(0, Math.round(snap.positionMs)),
      durationMs: Math.max(0, Math.round(snap.durationMs)),
      updatedAtMs: Math.max(0, Math.round(snap.lastUpdatedMs || Date.now())),
      ...(syncedLines ? { syncedLines } : {}),
    });
  }

  getSvcState(): SimpleVoiceChatState {
    if (this.bridge) return this.bridge.currentSvcState;
    return {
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
  }

  async requestSvcState(): Promise<SimpleVoiceChatState> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return this.getSvcState();
    }
    return this.bridge.sendRequest<SimpleVoiceChatState>(
      (requestId) => ({ type: "svc:state-request", requestId }),
      2_500,
    );
  }

  async dispatchSvcAction(payload: SvcActionPayload): Promise<{ success: boolean; error?: string }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return { success: false, error: "Minecraft Companion Mod is not connected" };
    }
    return this.bridge.sendRequest<{ success: boolean; error?: string }>(
      (requestId) => ({ type: "svc:action", requestId, ...payload }),
      3_000,
    );
  }

  getFlashbackState(): FlashbackStateSnapshot {
    if (this.bridge) return this.bridge.currentFlashbackState;
    return createDefaultFlashbackState();
  }

  async requestFlashbackState(): Promise<FlashbackStateSnapshot> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return this.getFlashbackState();
    }
    return this.bridge.sendRequest<FlashbackStateSnapshot>(
      (requestId) => ({ type: "flashback:state-request", requestId }),
      2_500,
    );
  }

  async dispatchFlashbackAction(payload: FlashbackActionPayload): Promise<{ success: boolean; error?: string }> {
    if (!this.bridge || this.bridge.connectedClientCount === 0) {
      return { success: false, error: "Minecraft Companion Mod is not connected" };
    }
    return this.bridge.sendRequest<{ success: boolean; error?: string }>(
      (requestId) => {
        const message: Record<string, unknown> = {
          type: "flashback:action",
          requestId,
          ...payload,
        };
        if (
          payload.action === "update-config" &&
          payload.configKey &&
          typeof payload.configValue === "boolean"
        ) {
          message[payload.configKey] = payload.configValue;
        }
        return message as BridgeServerMessage;
      },
      3_000,
    );
  }

  setMusicPlaybackState(playing: boolean, autoMuteGameMusic?: boolean): void {
    this.localMusicPlaying = Boolean(playing);
    if (typeof autoMuteGameMusic === "boolean") {
      this.initialAutoMuteGameMusic = autoMuteGameMusic;
    }
    if (this.localMusicPlaying) {
      this.nativeWindow?.cancelIdleDestroy();
      this.offscreen?.cancelIdleDestroy();
    } else if (this.bridge?.connectedClientCount === 0 && !this.isRecorderBusy()) {
      this.nativeWindow?.scheduleIdleDestroy(30_000);
    } else if (!this.bridge?.isVisible) {
      this.scheduleOverlayIdleUnloadIfAllowed();
    }
    this.reconcileMusicHudTicker();
    this.syncEffectiveMusicPlaybackState(true);
  }

  closeOverlay(): void {
    this.bridge?.requestCloseOverlay();
  }

  private maybeAutoActivateJbrHotSwap(): void {
    if (!this.bridge || this.bridge.connectedClientCount === 0) return;
    const ctx = this.bridge.context;
    if (ctx.mode !== "homescreen" || ctx.enhancedHotSwap) return;
    const loader = (ctx.loader || "fabric").toLowerCase();
    if (loader !== "fabric") return;
    if (!getCachedDesktopSettings().enhancedHotSwapRuntime) return;
    if (this.autoJbrAttemptedForSession || minecraftRelaunchManager.isRelaunching()) return;

    this.autoJbrAttemptedForSession = true;
    const jbrStatus = getJbrRuntimeStatus(ctx.mcVersion);

    const tryTriggerRelaunch = () => {
      if (!this.bridge || this.bridge.connectedClientCount === 0) return;
      if (this.bridge.context.mode !== "homescreen" || this.bridge.context.enhancedHotSwap) return;
      if (!getCachedDesktopSettings().enhancedHotSwapRuntime) return;
      if (minecraftRelaunchManager.isRelaunching()) return;
      this.relaunchMinecraft();
    };

    if (jbrStatus.installed && jbrStatus.javaExePath) {
      this.scheduleTimer(tryTriggerRelaunch, 700);
      return;
    }

    if (this.autoJbrInstalling || jbrStatus.downloading) return;
    this.autoJbrInstalling = true;
    void installJbrRuntime(jbrStatus.major, () => {
      this.emitStatusChange();
    })
      .then((res) => {
        if (res.success) {
          this.scheduleTimer(tryTriggerRelaunch, 400);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.autoJbrInstalling = false;
        this.emitStatusChange();
      });
  }

  relaunchMinecraft(): boolean {
    const dispatched = this.bridge?.requestMinecraftRelaunch() ?? false;
    if (dispatched) {
      return true;
    }
    const cachedSpec = minecraftRelaunchManager.getLastLaunchSpec();
    if (!cachedSpec) {
      return false;
    }
    const useJbr = getCachedDesktopSettings().enhancedHotSwapRuntime;
    const jbrStatus = getJbrRuntimeStatus(this.bridge?.context.mcVersion ?? cachedSpec.mcVersion);
    const jbrOverride =
      useJbr && jbrStatus.installed && jbrStatus.javaExePath
        ? { javaExe: jbrStatus.javaExePath, agentJarPath: AGENT_JAR_PATH }
        : null;
    void minecraftRelaunchManager
      .executeRelaunchPlan(cachedSpec, this.lockedOpsApplier ?? undefined, jbrOverride)
      .finally(() => {
        this.emitStatusChange();
      });
    return true;
  }

  getStatus(): OverlayStatusSnapshot {
    const context = this.bridge?.context ?? {
      mode: "homescreen" as const,
      updatedAt: new Date().toISOString(),
    };
    const renderMode = this.getEffectiveRenderMode();
    return {
      enabled: this.enabled,
      running: this.bridge?.isRunning ?? false,
      port: this.bridge?.port ?? 0,
      connectedClients: this.bridge?.connectedClientCount ?? 0,
      visible: this.bridge?.isVisible ?? false,
      pauseOnOpen: this.bridge?.isPauseOnOpen ?? true,
      overlayScale: this.bridge?.currentOverlayScale ?? 1.0,
      overlayKeybind: this.bridge?.currentOverlayKeybind ?? { ...this.initialKeybind },
      hudConfig: this.bridge?.currentHudConfig ?? { ...this.initialHudConfig },
      privacyGuard: this.bridge?.currentPrivacyGuard ?? { ...this.initialPrivacyGuard },
      performanceMode: { ...this.initialPerformanceMode },
      performanceModeActive: this.isPerformanceModeEffective(),
      powerProfile: this.powerProfile,
      preferNativeOverlay: this.preferNativeOverlay,
      overlayRenderModePreference: this.overlayRenderModePreference,
      renderMode,
      osrFpsState: this.offscreen?.isRunning() ? this.offscreen.getFpsState() : "stopped",
      world3dLyricsEnabled: this.world3dLyricsEnabled,
      compatCapabilities: this.bridge?.currentCompatCapabilities ?? null,
      radialWheel: {
        keybind: { ...this.initialRadialWheel.keybind },
        slots: [...this.initialRadialWheel.slots],
      },
      radialState: this.bridge?.currentRadialState ?? {
        open: false,
        updatedAt: new Date().toISOString(),
      },
      cleanCaptureActive: this.bridge?.isCleanCaptureActive ?? false,
      displayState: this.bridge?.currentDisplayState ?? {
        fullscreen: false,
        updatedAt: new Date().toISOString(),
      },
      pendingLockedOpsCount: minecraftRelaunchManager.getPendingOps().length,
      pendingLockedOps: minecraftRelaunchManager.getPendingOps(),
      enhancedHotSwapEnabled: getCachedDesktopSettings().enhancedHotSwapRuntime,
      jbrRuntime: getJbrRuntimeStatus(context.mcVersion),
      telemetry: this.bridge?.currentTelemetry ?? {
        fps: 0,
        screenWidth: 1280,
        screenHeight: 720,
        updatedAt: new Date().toISOString(),
      },
      context,
      stagedQueue: this.bridge?.getStagedQueue() ?? [],
      recentHotswapResults: this.bridge?.getRecentHotswapResults() ?? [],
    };
  }
}

export const desktopOverlayService = new DesktopOverlayService();
