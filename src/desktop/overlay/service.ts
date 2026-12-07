import { OverlayBridgeServer } from "./bridgeServer.js";
import { OffscreenOverlayWindow } from "./offscreenWindow.js";
import {
  AGENT_JAR_PATH,
  getJbrRuntimeStatus,
  type JbrRuntimeStatus,
} from "./jbrRuntimeManager.js";
import {
  minecraftRelaunchManager,
  type MinecraftLaunchSpec,
  type PendingLockedFileOp,
} from "./relaunchManager.js";
import {
  DEFAULT_HUD_PIN_CONFIG,
  getCachedDesktopSettings,
  type HudPinConfig,
} from "../main/desktopSettings.js";
import type {
  GameContextState,
  HotswapResultRecord,
  OverlayKeybind,
  OverlayTelemetry,
  StagedModAction,
} from "./protocol.js";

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
  pendingLockedOpsCount: number;
  pendingLockedOps: PendingLockedFileOp[];
  enhancedHotSwapEnabled: boolean;
  jbrRuntime: JbrRuntimeStatus;
  telemetry: OverlayTelemetry;
  context: GameContextState;
  stagedQueue: StagedModAction[];
  recentHotswapResults: HotswapResultRecord[];
}

export class DesktopOverlayService {
  private bridge: OverlayBridgeServer | null = null;
  private offscreen: OffscreenOverlayWindow | null = null;
  private enabled = true;
  private initialKeybind: OverlayKeybind = { key: "Tab", shift: true, ctrl: false, alt: false };
  private initialHudConfig: HudPinConfig = { ...DEFAULT_HUD_PIN_CONFIG };
  private preloadDir = "";
  private rendererDir = "";
  private statusListeners = new Set<(status: OverlayStatusSnapshot) => void>();
  private clientConfigSyncListeners = new Set<
    (cfg: { pauseOnOpen: boolean; keybind: OverlayKeybind; hudConfig?: HudPinConfig }) => void
  >();
  private lockedOpsApplier: ((ops: PendingLockedFileOp[]) => Promise<void>) | null = null;
  private singleLockedOpApplier: ((op: PendingLockedFileOp) => Promise<void>) | null = null;

  onStatusChange(listener: (status: OverlayStatusSnapshot) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onClientConfigSync(
    listener: (cfg: { pauseOnOpen: boolean; keybind: OverlayKeybind; hudConfig?: HudPinConfig }) => void,
  ): () => void {
    this.clientConfigSyncListeners.add(listener);
    return () => {
      this.clientConfigSyncListeners.delete(listener);
    };
  }

  setLockedOpsApplier(
    applier: (ops: PendingLockedFileOp[]) => Promise<void>,
    singleOpApplier?: (op: PendingLockedFileOp) => Promise<void>
  ): void {
    this.lockedOpsApplier = applier;
    this.singleLockedOpApplier = singleOpApplier ?? null;
  }

  private emitStatusChange(): void {
    const snapshot = this.getStatus();
    this.offscreen?.notifyStateChanged("overlay:statusChanged", snapshot);
    for (const listener of this.statusListeners) {
      try {
        listener(snapshot);
      } catch {
      }
    }
  }

  async start(preloadDir: string, rendererDir: string): Promise<void> {
    this.preloadDir = preloadDir;
    this.rendererDir = rendererDir;
    if (!this.enabled) return;

    if (!this.bridge) {
      this.bridge = new OverlayBridgeServer();
      this.bridge.setOverlayKeybind(this.initialKeybind);
      this.bridge.setHudConfig(this.initialHudConfig);
      const notify = () => this.emitStatusChange();
      this.bridge.on("connection", notify);
      this.bridge.on("disconnect", () => {
        notify();
        if (
          this.bridge?.connectedClientCount === 0 &&
          minecraftRelaunchManager.getPendingOps().length > 0 &&
          !minecraftRelaunchManager.isRelaunching() &&
          this.singleLockedOpApplier
        ) {
          const singleOp = this.singleLockedOpApplier;
          setTimeout(() => {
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
      this.bridge.on("visibility", notify);
      this.bridge.on("context", notify);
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
          setTimeout(() => {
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
      this.bridge.on("telemetry", notify);
      this.bridge.on(
        "config-synced-from-client",
        (cfg: { pauseOnOpen: boolean; keybind: OverlayKeybind; hudConfig?: HudPinConfig }) => {
          this.initialKeybind = { ...cfg.keybind };
          if (cfg.hudConfig) {
            this.initialHudConfig = { ...cfg.hudConfig };
          }
          for (const listener of this.clientConfigSyncListeners) {
            try {
              listener(cfg);
            } catch {}
          }
        },
      );
      this.bridge.on("relaunch-spec", (spec: MinecraftLaunchSpec) => {
        const useJbr = getCachedDesktopSettings().enhancedHotSwapRuntime;
        const jbrStatus = getJbrRuntimeStatus(this.bridge?.context.mcVersion);
        const jbrOverride =
          useJbr && jbrStatus.installed && jbrStatus.javaExePath
            ? { javaExe: jbrStatus.javaExePath, agentJarPath: AGENT_JAR_PATH }
            : null;
        void minecraftRelaunchManager
          .executeRelaunchPlan(spec, this.lockedOpsApplier ?? undefined, jbrOverride)
          .finally(() => {
            this.emitStatusChange();
          });
      });
    }
    await this.bridge.start();

    if (!this.offscreen) {
      this.offscreen = new OffscreenOverlayWindow({
        preloadDir,
        rendererDir,
        bridge: this.bridge,
      });
    }
    this.offscreen.start();
    this.emitStatusChange();
  }

  async stop(): Promise<void> {
    this.offscreen?.stop();
    this.offscreen = null;
    if (this.bridge) {
      await this.bridge.stop();
      this.bridge = null;
    }
    this.emitStatusChange();
  }

  async setEnabled(enabled: boolean): Promise<OverlayStatusSnapshot> {
    this.enabled = enabled;
    if (enabled) {
      if (this.preloadDir && this.rendererDir) {
        await this.start(this.preloadDir, this.rendererDir);
      }
    } else {
      await this.stop();
    }
    return this.getStatus();
  }

  triggerAssetReload(assetType: "shader" | "resourcepack" | "all"): boolean {
    if (!this.bridge?.isRunning) return false;
    this.bridge.triggerAssetReload(assetType);
    return true;
  }

  dispatchModAction(action: Omit<StagedModAction, "id" | "createdAt">) {
    if (!this.bridge) {
      return { appliedImmediately: false, entry: null };
    }
    return this.bridge.dispatchModAction(action);
  }

  notifyRenderer(channel: string, payload?: unknown): void {
    this.offscreen?.notifyStateChanged(channel, payload);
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

  closeOverlay(): void {
    this.bridge?.requestCloseOverlay();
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
    const jbrStatus = getJbrRuntimeStatus(this.bridge?.context.mcVersion);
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
