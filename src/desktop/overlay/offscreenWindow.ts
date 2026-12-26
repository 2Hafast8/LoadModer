import { BrowserWindow, screen, shell } from "electron";
import path from "node:path";
import { existsSync } from "node:fs";
import {
  OVERLAY_FRAME_HEADER_BYTES,
  computeOverlayRenderGeometry,
  resolveMouseCoordinates,
  writeEncodedRgbaFrameInto,
  type OverlayInputEvent,
} from "./protocol.js";
import type { OverlayBridgeServer } from "./bridgeServer.js";

export interface OffscreenOverlayOptions {
  preloadDir: string;
  rendererDir: string;
  bridge: OverlayBridgeServer;
}

export const ACTIVE_OVERLAY_FPS = 60;
export const IDLE_OVERLAY_FPS = 8;
export const IDLE_DROP_DELAY_MS = 1500;
const FRAME_SCRATCH_RING_SIZE = 3;

export type OsrFpsState = "stopped" | "idle" | "active";

/**
 * Builds a valid 2x2 fully transparent LMOV RGBA frame so the Companion Mod clears
 * its OpenGL overlay texture immediately when entering Clean Capture (defense in depth
 * even for older Companion Mod JARs that don't handle `overlay:clean-capture`).
 */
export function buildTransparentClearFrame(): Buffer {
  const width = 2;
  const height = 2;
  const bgra = Buffer.alloc(width * height * 4, 0);
  const out = Buffer.allocUnsafe(OVERLAY_FRAME_HEADER_BYTES + bgra.length);
  const written = writeEncodedRgbaFrameInto(out, bgra, width, height, 0, 0, width, height);
  return out.subarray(0, written);
}

/**
 * Hidden offscreen Electron BrowserWindow streaming RGBA paint frames to the Companion Mod over OverlayBridgeServer.
 * Adaptive FPS: 60 FPS while active -> drops to 8 FPS after 1.5s idle -> 0 FPS (stopPainting) when hidden or in Clean Capture passthrough.
 */
export class OffscreenOverlayWindow {
  private win: BrowserWindow | null = null;
  private mcWidth = 1280;
  private mcHeight = 720;
  private dipWidth = 1280;
  private dipHeight = 720;
  private zoomFactor = 0.8;
  private effectiveOsrDpr = 1.0;
  private maxOsrDpr = 3.0;
  private osrDprCalibrated = false;
  private performanceRenderScale = 1.0;
  private cleanCapturePassthrough = false;
  private isVisible = false;
  private loaded = false;
  private pendingMessages: Array<{ channel: string; payload?: unknown }> = [];
  private needsFullFrame = true;
  private lastBitmapWidth = 0;
  private lastBitmapHeight = 0;
  private debuggerAttached = false;
  private fpsState: OsrFpsState = "stopped";
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private idleDestroyTimer: ReturnType<typeof setTimeout> | null = null;
  private respawnTimer: ReturnType<typeof setTimeout> | null = null;

  // Triple-buffered reusable scratch buffers eliminate multi-MB per-frame GC allocations
  private scratchRing: Buffer[] = [Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0)];
  private scratchIdx = 0;
  private bridgeListeners: Array<{ event: string; handler: (...args: any[]) => void }> = [];

  constructor(private readonly options: OffscreenOverlayOptions) {
    this.effectiveOsrDpr = this.getDisplayScaleFactor();
  }

  isRunning(): boolean {
    return Boolean(this.win && !this.win.isDestroyed());
  }

  start(): void {
    this.cancelIdleDestroy();
    if (this.win && !this.win.isDestroyed()) return;

    this.isVisible = this.options.bridge.isVisible;
    const tel = this.options.bridge.currentTelemetry;
    if (tel.screenWidth >= 320 && tel.screenHeight >= 240) {
      this.mcWidth = tel.screenWidth;
      this.mcHeight = tel.screenHeight;
    }
    this.createOffscreenWindow();
    this.attachBridgeListeners();
  }

  private createOffscreenWindow(): void {
    this.loaded = false;
    const cjsPath = path.resolve(this.options.preloadDir, "preload.cjs");
    const preloadPath = existsSync(cjsPath)
      ? cjsPath
      : path.resolve(this.options.preloadDir, "preload.js");

    this.recomputeGeometry();

    const win = new BrowserWindow({
      width: this.dipWidth,
      height: this.dipHeight,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      webPreferences: {
        offscreen: true,
        backgroundThrottling: false,
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    this.win = win;

    win.webContents.setFrameRate(ACTIVE_OVERLAY_FPS);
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
    win.webContents.on("did-finish-load", () => {
      this.loaded = true;
      this.applyWindowGeometry();
      this.flushPendingMessages();
      if (this.isVisible && !this.cleanCapturePassthrough && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        this.needsFullFrame = true;
        win.webContents.setBackgroundThrottling(false);
        win.webContents.startPainting();
        this.markActive();
        this.ensureFocusEmulation(true);
        win.webContents.focus();
        win.webContents.invalidate();
      } else if (!this.isVisible && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.stopPainting();
        win.webContents.setBackgroundThrottling(true);
      }
    });

    // Recover gracefully if Chromium OSR renderer crashes without taking down the desktop app
    win.webContents.on("render-process-gone", (_ev, details) => {
      console.warn("[LoadModer Overlay] Offscreen renderer exited:", details.reason);
      if (this.win === win) {
        this.debuggerAttached = false;
        try {
          if (!win.isDestroyed()) win.destroy();
        } catch {}
        this.win = null;
        this.loaded = false;
        this.needsFullFrame = true;
        this.clearRespawnTimer();
        this.respawnTimer = setTimeout(() => {
          this.respawnTimer = null;
          if (!this.win && this.options.bridge.isRunning) {
            this.createOffscreenWindow();
          }
        }, 500);
      }
    });

    win.webContents.on("paint", (_event, dirty, image) => {
      if (!this.isVisible || this.cleanCapturePassthrough || this.options.bridge.connectedClientCount === 0) return;
      const size = image.getSize();
      if (size.width <= 0 || size.height <= 0) return;

      // Auto-calibrate actual Chromium OSR DPR so hidden windows on 125%/150% DPI monitors stay crisp Full HD
      const observedDpr = Math.max(1.0, Math.min(3.0, size.width / Math.max(1, this.dipWidth)));
      if (!this.osrDprCalibrated || Math.abs(observedDpr - this.effectiveOsrDpr) > 0.08) {
        this.osrDprCalibrated = true;
        if (Math.abs(observedDpr - this.effectiveOsrDpr) > 0.08) {
          this.effectiveOsrDpr = Math.round(observedDpr * 100) / 100;
          this.needsFullFrame = true;
          this.recomputeGeometry();
          this.applyWindowGeometry();
          return;
        }
      }

      const dimensionChanged =
        size.width !== this.lastBitmapWidth || size.height !== this.lastBitmapHeight;
      const sendFull = this.needsFullFrame || dimensionChanged;

      // Drop non-full frames under outbound TCP backpressure so IPC never starves
      if (!sendFull && this.options.bridge.hasOutboundBackpressure()) {
        this.needsFullFrame = true;
        return;
      }

      // Zero-copy bitmap view valid synchronously within this paint callback tick
      const bgra = image.getBitmap();
      if (!bgra || bgra.length < size.width * size.height * 4) return;
      this.lastBitmapWidth = size.width;
      this.lastBitmapHeight = size.height;

      let dx = 0;
      let dy = 0;
      let dw = size.width;
      let dh = size.height;

      if (!sendFull) {
        const scaleX = size.width / Math.max(1, this.dipWidth);
        const scaleY = size.height / Math.max(1, this.dipHeight);
        dx = Math.max(0, Math.min(size.width - 1, Math.floor(dirty.x * scaleX)));
        dy = Math.max(0, Math.min(size.height - 1, Math.floor(dirty.y * scaleY)));
        dw = Math.max(1, Math.min(size.width - dx, Math.ceil(dirty.width * scaleX) + 1));
        dh = Math.max(1, Math.min(size.height - dy, Math.ceil(dirty.height * scaleY) + 1));

        if (dw * dh >= size.width * size.height * 0.7) {
          dx = 0;
          dy = 0;
          dw = size.width;
          dh = size.height;
        }
      }

      const isFullPacket = dx === 0 && dy === 0 && dw === size.width && dh === size.height;
      const neededBytes = OVERLAY_FRAME_HEADER_BYTES + dw * dh * 4;
      const scratch = this.acquireScratch(neededBytes);
      const written = writeEncodedRgbaFrameInto(
        scratch,
        bgra,
        size.width,
        size.height,
        dx,
        dy,
        dw,
        dh,
      );

      if (isFullPacket) {
        this.needsFullFrame = false;
      }

      const sent = this.options.bridge.broadcastEncodedFrame(
        scratch.subarray(0, written),
        isFullPacket,
      );
      if (!sent) {
        this.needsFullFrame = true;
      }
    });

    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    if (devServerUrl) {
      const base = devServerUrl.endsWith("/") ? devServerUrl : `${devServerUrl}/`;
      win.loadURL(`${base}?windowRole=osr#/overlay`).catch(() => {});
    } else {
      const indexPath = path.resolve(this.options.rendererDir, "index.html");
      win.loadFile(indexPath, { query: { windowRole: "osr" }, hash: "/overlay" }).catch(() => {});
    }
  }

  private attachBridgeListeners(): void {
    this.detachBridgeListeners();
    const bind = (event: string, handler: (...args: any[]) => void) => {
      this.options.bridge.on(event, handler);
      this.bridgeListeners.push({ event, handler });
    };

    bind("connection", () => {
      this.needsFullFrame = true;
      if (this.isVisible && !this.cleanCapturePassthrough && this.win && !this.win.isDestroyed()) {
        this.win.webContents.startPainting();
        this.markActive();
        this.win.webContents.invalidate();
      }
    });

    bind("disconnect", () => {
      if (this.options.bridge.connectedClientCount === 0) {
        this.isVisible = false;
        this.enterStoppedState();
      }
    });

    bind("visibility", (visible: boolean) => {
      this.isVisible = visible;
      if (visible) {
        this.cancelIdleDestroy();
      }
      if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
      if (visible && !this.cleanCapturePassthrough) {
        this.needsFullFrame = true;
        this.applyWindowGeometry();
        this.win.webContents.setBackgroundThrottling(false);
        this.win.webContents.startPainting();
        this.markActive();
        this.ensureFocusEmulation(true);
        this.win.webContents.focus();
        this.win.webContents.sendInputEvent({ type: "mouseEnter", x: 1, y: 1 });
        this.win.webContents.invalidate();
      } else {
        this.ensureFocusEmulation(false);
        this.enterStoppedState();
      }
    });

    bind("resize", ({ width, height }: { width: number; height: number }) => {
      this.needsFullFrame = true;
      this.resize(width, height);
    });

    bind("scale-changed", () => {
      this.needsFullFrame = true;
      this.recomputeGeometry();
      this.applyWindowGeometry();
    });

    bind("input", (event: OverlayInputEvent) => {
      this.markActive();
      this.forwardInput(event);
    });
  }

  getFpsState(): OsrFpsState {
    return this.fpsState;
  }

  setPerformanceRenderScale(factor: number): void {
    const clamped = Math.max(0.5, Math.min(1.0, Number(factor) || 1.0));
    const rounded = Math.round(clamped * 100) / 100;
    if (Math.abs(rounded - this.performanceRenderScale) < 0.01) return;
    this.performanceRenderScale = rounded;
    this.needsFullFrame = true;
    this.recomputeGeometry();
    this.applyWindowGeometry();
  }

  setMaxOsrDpr(maxDpr: number): void {
    const clamped = Math.max(1.0, Math.min(3.0, Number(maxDpr) || 3.0));
    const rounded = Math.round(clamped * 100) / 100;
    if (Math.abs(rounded - this.maxOsrDpr) < 0.01) return;
    this.maxOsrDpr = rounded;
    this.needsFullFrame = true;
    this.recomputeGeometry();
    this.applyWindowGeometry();
  }

  setCleanCapturePassthrough(active: boolean): void {
    if (this.cleanCapturePassthrough === active) return;
    this.cleanCapturePassthrough = active;
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    if (active) {
      if (this.options.bridge.connectedClientCount > 0) {
        this.options.bridge.broadcastEncodedFrame(buildTransparentClearFrame(), true);
      }
      this.ensureFocusEmulation(false);
      this.enterStoppedState();
    } else if (this.isVisible) {
      this.needsFullFrame = true;
      this.applyWindowGeometry();
      this.win.webContents.startPainting();
      this.markActive();
      this.ensureFocusEmulation(true);
      this.win.webContents.invalidate();
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private markActive(): void {
    if (!this.isVisible || this.cleanCapturePassthrough) return;
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      if (this.fpsState !== "active") {
        this.win.webContents.setFrameRate(ACTIVE_OVERLAY_FPS);
      }
    }
    this.fpsState = "active";
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (!this.isVisible || this.cleanCapturePassthrough) return;
      this.fpsState = "idle";
      if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
        this.win.webContents.setFrameRate(IDLE_OVERLAY_FPS);
      }
    }, IDLE_DROP_DELAY_MS);
  }

  private enterStoppedState(): void {
    this.clearIdleTimer();
    this.fpsState = "stopped";
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.stopPainting();
      // Allow Chromium to throttle timers/compositor when overlay is hidden so GPU queues stay 100% free for Minecraft
      try {
        this.win.webContents.setBackgroundThrottling(true);
      } catch {}
    }
    // Reclaim multi-MB scratch frame buffers while overlay is closed
    this.scratchRing = [Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0)];
  }

  private detachBridgeListeners(): void {
    for (const item of this.bridgeListeners) {
      this.options.bridge.off(item.event, item.handler);
    }
    this.bridgeListeners = [];
  }

  private acquireScratch(minBytes: number): Buffer {
    const slot = this.scratchIdx;
    this.scratchIdx = (this.scratchIdx + 1) % FRAME_SCRATCH_RING_SIZE;
    let buf = this.scratchRing[slot];
    if (buf.length < minBytes) {
      buf = Buffer.allocUnsafe(minBytes);
      this.scratchRing[slot] = buf;
    }
    return buf;
  }

  private getDisplayScaleFactor(): number {
    try {
      return screen.getPrimaryDisplay()?.scaleFactor || 1.0;
    } catch {
      return 1.0;
    }
  }

  private recomputeGeometry(): void {
    const scaledW = Math.max(320, Math.round(this.mcWidth * this.performanceRenderScale));
    const scaledH = Math.max(240, Math.round(this.mcHeight * this.performanceRenderScale));
    const geom = computeOverlayRenderGeometry(
      scaledW,
      scaledH,
      this.options.bridge.currentOverlayScale,
      this.effectiveOsrDpr,
      this.maxOsrDpr,
    );
    this.dipWidth = geom.dipWidth;
    this.dipHeight = geom.dipHeight;
    this.zoomFactor = geom.zoomFactor;
  }

  private applyWindowGeometry(): void {
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    const [curW, curH] = this.win.getSize();
    if (curW !== this.dipWidth || curH !== this.dipHeight) {
      this.win.setSize(this.dipWidth, this.dipHeight);
    }
    this.win.webContents.setZoomFactor(this.zoomFactor);
    if (this.isVisible) {
      this.win.webContents.invalidate();
    }
  }

  resize(width: number, height: number): void {
    this.mcWidth = width;
    this.mcHeight = height;
    this.recomputeGeometry();
    this.applyWindowGeometry();
  }

  /**
   * Hidden offscreen BrowserWindows in Electron do not activate Blink's FocusController
   * via webContents.focus() alone; CDP Emulation.setFocusEmulationEnabled enables
   * document.hasFocus(), :focus styling, and blinking text carets inside <input> elements.
   */
  private ensureFocusEmulation(enabled: boolean): void {
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    const dbg = this.win.webContents.debugger;
    try {
      if (enabled) {
        if (!this.debuggerAttached && !dbg.isAttached()) {
          dbg.attach("1.3");
          this.debuggerAttached = true;
        } else if (dbg.isAttached()) {
          this.debuggerAttached = true;
        }
        void dbg.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
      } else if (dbg.isAttached()) {
        try {
          void dbg.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {});
        } catch {}
        try {
          dbg.detach();
        } catch {}
        this.debuggerAttached = false;
      }
    } catch {
      this.debuggerAttached = dbg.isAttached();
    }
  }

  forwardInput(event: OverlayInputEvent): void {
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    const wc = this.win.webContents;

    switch (event.type) {
      case "mouseMove": {
        const pos = resolveMouseCoordinates(event, this.dipWidth, this.dipHeight);
        wc.sendInputEvent({ type: "mouseMove", x: pos.x, y: pos.y });
        break;
      }
      case "mouseDown": {
        const pos = resolveMouseCoordinates(event, this.dipWidth, this.dipHeight);
        this.ensureFocusEmulation(true);
        wc.focus();
        wc.sendInputEvent({
          type: "mouseDown",
          x: pos.x,
          y: pos.y,
          button: event.button,
          clickCount: event.clickCount ?? 1,
        });
        wc.invalidate();
        break;
      }
      case "mouseUp": {
        const pos = resolveMouseCoordinates(event, this.dipWidth, this.dipHeight);
        wc.sendInputEvent({
          type: "mouseUp",
          x: pos.x,
          y: pos.y,
          button: event.button,
          clickCount: event.clickCount ?? 1,
        });
        wc.invalidate();
        break;
      }
      case "mouseWheel": {
        const pos = resolveMouseCoordinates(event, this.dipWidth, this.dipHeight);
        wc.sendInputEvent({
          type: "mouseWheel",
          x: pos.x,
          y: pos.y,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          canScroll: true,
        });
        break;
      }
      case "keyDown": {
        const mods = Array.isArray(event.modifiers) ? event.modifiers : [];
        const hasCtrl = mods.includes("control") || mods.includes("meta");
        const hasAlt = mods.includes("alt");
        const keyLower = (event.keyCode || "").toLowerCase();

        // Offscreen windows lack a native edit menu, so execute clipboard/edit shortcuts explicitly
        if (hasCtrl && !hasAlt) {
          if (keyLower === "a") {
            wc.selectAll();
            wc.invalidate();
            break;
          }
          if (keyLower === "c") {
            wc.copy();
            break;
          }
          if (keyLower === "v") {
            wc.paste();
            wc.invalidate();
            break;
          }
          if (keyLower === "x") {
            wc.cut();
            wc.invalidate();
            break;
          }
          if (keyLower === "z") {
            wc.undo();
            wc.invalidate();
            break;
          }
        }

        const normalizedKey = event.keyCode === "Enter" ? "Return" : event.keyCode;
        wc.sendInputEvent({
          type: "keyDown",
          keyCode: normalizedKey,
          modifiers: event.modifiers as any,
        });
        wc.invalidate();
        break;
      }
      case "keyUp": {
        const normalizedKey = event.keyCode === "Enter" ? "Return" : event.keyCode;
        wc.sendInputEvent({
          type: "keyUp",
          keyCode: normalizedKey,
          modifiers: event.modifiers as any,
        });
        break;
      }
      case "char":
        wc.sendInputEvent({
          type: "char",
          keyCode: event.keyCode,
          modifiers: event.modifiers as any,
        });
        wc.invalidate();
        break;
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

  scheduleIdleDestroy(delayMs: number): void {
    this.cancelIdleDestroy();
    if (!this.win || this.win.isDestroyed() || this.isVisible) return;
    this.idleDestroyTimer = setTimeout(() => {
      this.idleDestroyTimer = null;
      if (!this.isVisible) {
        this.stop();
      }
    }, Math.max(1_000, delayMs));
  }

  cancelIdleDestroy(): void {
    if (this.idleDestroyTimer) {
      clearTimeout(this.idleDestroyTimer);
      this.idleDestroyTimer = null;
    }
  }

  ensureReadyAndNotify(channel: string, payload?: unknown): void {
    this.cancelIdleDestroy();
    if (!this.win || this.win.isDestroyed()) {
      this.start();
    }
    if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
    if (this.loaded) {
      try {
        this.win.webContents.send(channel, payload);
      } catch {}
    } else {
      this.enqueuePending(channel, payload);
    }
  }

  private enqueuePending(channel: string, payload?: unknown): void {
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

  private clearRespawnTimer(): void {
    if (this.respawnTimer !== null) {
      clearTimeout(this.respawnTimer);
      this.respawnTimer = null;
    }
  }

  stop(): void {
    this.clearRespawnTimer();
    this.cancelIdleDestroy();
    this.clearIdleTimer();
    this.fpsState = "stopped";
    this.detachBridgeListeners();
    this.isVisible = false;
    this.loaded = false;
    this.pendingMessages = [];
    if (this.win && !this.win.isDestroyed()) {
      try {
        if (!this.win.webContents.isDestroyed() && this.win.webContents.debugger.isAttached()) {
          this.win.webContents.debugger.detach();
        }
      } catch {}
      this.win.destroy();
    }
    this.debuggerAttached = false;
    this.win = null;
    this.scratchRing = [Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0)];
  }
}
