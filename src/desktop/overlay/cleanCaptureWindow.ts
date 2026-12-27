import { BrowserWindow, screen, shell } from "electron";
import path from "node:path";
import { existsSync } from "node:fs";
import type { GameDisplayState, OverlayKeybind } from "./protocol.js";

export interface CleanCaptureWindowOptions {
  preloadDir: string;
  rendererDir: string;
  onRequestCloseOverlay?: () => void;
  getOverlayKeybind?: () => OverlayKeybind;
}

export type NativeOverlayWindowOptions = CleanCaptureWindowOptions;

function matchesElectronInputKeybind(
  input: Electron.Input,
  kb: OverlayKeybind | undefined
): boolean {
  if (!kb || input.type !== "keyDown" || input.isAutoRepeat) return false;
  const expected = (kb.key || "Tab").trim().toLowerCase();
  const actualKey = (input.key || "").trim().toLowerCase();
  const actualCode = (input.code || "").trim().toLowerCase();
  const keyMatches =
    actualKey === expected ||
    actualCode === expected ||
    actualCode === `key${expected}` ||
    actualCode === `digit${expected}`;
  if (!keyMatches) return false;

  const isShiftKey = expected === "leftshift" || expected === "rightshift" || expected === "shift";
  const isCtrlKey = expected === "leftctrl" || expected === "rightctrl" || expected === "control";
  const isAltKey = expected === "leftalt" || expected === "rightalt" || expected === "alt";

  const shiftOk = isShiftKey || Boolean(kb.shift) === Boolean(input.shift);
  const ctrlOk = isCtrlKey || Boolean(kb.ctrl) === Boolean(input.control);
  const altOk = isAltKey || Boolean(kb.alt) === Boolean(input.alt);
  return shiftOk && ctrlOk && altOk;
}

// Transparent always-on-top overlay host for windowed/borderless Minecraft.
// Uses WDA_EXCLUDEFROMCAPTURE via setContentProtection(true) during Clean Capture.
export class NativeOverlayWindow {
  private win: BrowserWindow | null = null;
  private active = false;
  private overlayVisible = false;
  private contentProtected = false;
  private loaded = false;
  private pendingMessages: Array<{ channel: string; payload?: unknown }> = [];
  private idleDestroyTimer: ReturnType<typeof setTimeout> | null = null;
  private displayBounds: { x: number; y: number; width: number; height: number } | null = null;

  constructor(private readonly options: NativeOverlayWindowOptions) {}

  isRunning(): boolean {
    return Boolean(this.win && !this.win.isDestroyed());
  }

  isOverlayVisible(): boolean {
    return this.active && this.overlayVisible && this.isRunning();
  }

  setContentProtectionEnabled(enabled: boolean): void {
    this.contentProtected = Boolean(enabled);
    if (this.win && !this.win.isDestroyed()) {
      try {
        this.win.setContentProtection(this.contentProtected);
      } catch {}
    }
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.cancelIdleDestroy();
      this.ensureWindow();
      this.syncVisibility();
    } else {
      this.hide();
    }
  }

  setOverlayVisible(visible: boolean): void {
    this.overlayVisible = visible;
    if (visible && this.active) {
      this.cancelIdleDestroy();
      this.ensureWindow();
    }
    this.syncVisibility();
  }

  updateGameBounds(display: GameDisplayState): void {
    if (
      typeof display.width === "number" &&
      display.width >= 320 &&
      typeof display.height === "number" &&
      display.height >= 240
    ) {
      this.displayBounds = this.convertPhysicalBoundsToDip({
        x: Math.round(display.x ?? 0),
        y: Math.round(display.y ?? 0),
        width: Math.round(display.width),
        height: Math.round(display.height),
      });
      this.applyBounds();
    }
  }

  notifyStateChanged(channel: string, payload?: unknown): void {
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      if (!this.loaded) {
        this.enqueuePending(channel, payload);
        return;
      }
      try {
        this.win.webContents.send(channel, payload);
      } catch {}
    }
  }

  ensureReadyAndNotify(channel: string, payload?: unknown): void {
    this.cancelIdleDestroy();
    this.ensureWindow();
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    if (this.loaded) {
      try {
        this.win.webContents.send(channel, payload);
      } catch {}
    } else {
      this.enqueuePending(channel, payload);
    }
  }

  scheduleIdleDestroy(delayMs = 30_000): void {
    this.cancelIdleDestroy();
    if (!this.win || this.win.isDestroyed()) return;
    this.idleDestroyTimer = setTimeout(() => {
      this.idleDestroyTimer = null;
      if (!this.overlayVisible) {
        this.stop();
      }
    }, Math.max(1000, delayMs));
  }

  cancelIdleDestroy(): void {
    if (this.idleDestroyTimer !== null) {
      clearTimeout(this.idleDestroyTimer);
      this.idleDestroyTimer = null;
    }
  }

  stop(): void {
    this.cancelIdleDestroy();
    this.active = false;
    this.overlayVisible = false;
    this.loaded = false;
    this.pendingMessages = [];
    if (this.win && !this.win.isDestroyed()) {
      try {
        this.win.destroy();
      } catch {}
    }
    this.win = null;
  }

  private enqueuePending(channel: string, payload?: unknown): void {
    // Keep only the latest state snapshot for status/telemetry channels to avoid backlog bursts
    if (channel === "overlay:statusChanged" || channel === "overlay:telemetry") {
      this.pendingMessages = this.pendingMessages.filter((m) => m.channel !== channel);
    }
    this.pendingMessages.push({ channel, payload });
  }

  private flushPendingMessages(): void {
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    const queued = this.pendingMessages;
    this.pendingMessages = [];
    for (const item of queued) {
      try {
        this.win.webContents.send(item.channel, item.payload);
      } catch {}
    }
  }

  private convertPhysicalBoundsToDip(raw: {
    x: number;
    y: number;
    width: number;
    height: number;
  }): { x: number; y: number; width: number; height: number } {
    try {
      const screenApi = screen as typeof screen & {
        screenToDipRect?: (win: BrowserWindow | null, rect: Electron.Rectangle) => Electron.Rectangle;
      };
      if (typeof screenApi.screenToDipRect === "function") {
        const converted = screenApi.screenToDipRect(null, raw);
        if (converted.width >= 320 && converted.height >= 240) {
          return {
            x: Math.round(converted.x),
            y: Math.round(converted.y),
            width: Math.round(converted.width),
            height: Math.round(converted.height),
          };
        }
      }
    } catch {}

    const scale = this.getScaleFactorNear(raw.x, raw.y);
    return {
      x: Math.round(raw.x / scale),
      y: Math.round(raw.y / scale),
      width: Math.round(raw.width / scale),
      height: Math.round(raw.height / scale),
    };
  }

  private getScaleFactorNear(x: number, y: number): number {
    try {
      return screen.getDisplayNearestPoint({ x, y })?.scaleFactor || screen.getPrimaryDisplay()?.scaleFactor || 1.0;
    } catch {
      return 1.0;
    }
  }

  private getDefaultBounds() {
    try {
      const primary = screen.getPrimaryDisplay();
      return { ...primary.bounds };
    } catch {
      return { x: 0, y: 0, width: 1280, height: 720 };
    }
  }

  private ensureWindow(): void {
    if (this.win && !this.win.isDestroyed()) return;

    const cjsPath = path.resolve(this.options.preloadDir, "preload.cjs");
    const preloadPath = existsSync(cjsPath)
      ? cjsPath
      : path.resolve(this.options.preloadDir, "preload.js");

    const bounds = this.displayBounds ?? this.getDefaultBounds();
    this.loaded = false;

    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    win.setContentProtection(this.contentProtected);
    win.setAlwaysOnTop(true, "screen-saver");
    win.setIgnoreMouseEvents(true);

    win.webContents.on("did-finish-load", () => {
      if (this.win !== win || win.isDestroyed()) return;
      this.loaded = true;
      this.flushPendingMessages();
      this.syncVisibility();
    });

    win.webContents.on("render-process-gone", (_ev, details) => {
      console.warn("[LoadModer Overlay] Native overlay renderer exited:", details.reason);
      if (this.win === win) {
        this.loaded = false;
        try {
          if (!win.isDestroyed()) win.destroy();
        } catch {}
        this.win = null;
      }
    });

    // Close overlay directly via Escape or configured overlay keybind while this window has OS focus
    win.webContents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      if (
        input.key === "Escape" ||
        matchesElectronInputKeybind(input, this.options.getOverlayKeybind?.())
      ) {
        event.preventDefault();
        this.options.onRequestCloseOverlay?.();
      }
    });

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith("https:") || url.startsWith("http:")) {
        void shell.openExternal(url);
      }
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event, url) => {
      if (url !== win.webContents.getURL()) {
        event.preventDefault();
        if (url.startsWith("https:") || url.startsWith("http:")) {
          void shell.openExternal(url);
        }
      }
    });
    win.webContents.on("will-attach-webview", (event) => {
      event.preventDefault();
    });

    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    if (devServerUrl) {
      const base = devServerUrl.endsWith("/") ? devServerUrl : `${devServerUrl}/`;
      win.loadURL(`${base}?windowRole=native#/overlay`).catch(() => {});
    } else {
      const indexPath = path.resolve(this.options.rendererDir, "index.html");
      win
        .loadFile(indexPath, {
          query: { windowRole: "native" },
          hash: "/overlay",
        })
        .catch(() => {});
    }

    this.win = win;
  }

  private applyBounds(): void {
    if (!this.win || this.win.isDestroyed()) return;
    const bounds = this.displayBounds ?? this.getDefaultBounds();
    try {
      this.win.setBounds(bounds);
    } catch {}
  }

  private syncVisibility(): void {
    if (!this.win || this.win.isDestroyed()) return;
    if (this.active && this.overlayVisible) {
      this.win.setContentProtection(this.contentProtected);
      this.applyBounds();
      this.win.setAlwaysOnTop(true, "screen-saver");
      this.win.setIgnoreMouseEvents(false);
      this.win.show();
      this.win.moveTop();
      this.win.focus();
    } else {
      this.hide();
    }
  }

  private hide(): void {
    if (!this.win || this.win.isDestroyed()) return;
    try {
      this.win.setIgnoreMouseEvents(true);
      this.win.blur();
      this.win.hide();
    } catch {}
  }
}
