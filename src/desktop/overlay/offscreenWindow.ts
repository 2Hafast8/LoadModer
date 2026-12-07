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

const ACTIVE_OVERLAY_FPS = 60;
const FRAME_SCRATCH_RING_SIZE = 3;

/**
 * Hidden offscreen Electron BrowserWindow streaming RGBA paint frames to the Companion Mod over OverlayBridgeServer.
 * Uses zero-copy NativeImage.getBitmap() + triple-buffered scratch packets + stopPainting() when hidden.
 */
export class OffscreenOverlayWindow {
  private win: BrowserWindow | null = null;
  private mcWidth = 1280;
  private mcHeight = 720;
  private dipWidth = 1280;
  private dipHeight = 720;
  private zoomFactor = 0.8;
  private effectiveOsrDpr = 1.0;
  private osrDprCalibrated = false;
  private isVisible = false;
  private needsFullFrame = true;
  private lastBitmapWidth = 0;
  private lastBitmapHeight = 0;
  private debuggerAttached = false;

  // Triple-buffered reusable scratch buffers eliminate multi-MB per-frame GC allocations
  private scratchRing: Buffer[] = [Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0)];
  private scratchIdx = 0;
  private bridgeListeners: Array<{ event: string; handler: (...args: any[]) => void }> = [];

  constructor(private readonly options: OffscreenOverlayOptions) {
    this.effectiveOsrDpr = this.getDisplayScaleFactor();
  }

  start(): void {
    if (this.win && !this.win.isDestroyed()) return;

    this.createOffscreenWindow();
    this.attachBridgeListeners();
  }

  private createOffscreenWindow(): void {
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
      this.applyWindowGeometry();
      if (!this.isVisible && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.stopPainting();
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
        this.needsFullFrame = true;
        setTimeout(() => {
          if (!this.win && this.options.bridge.isRunning) {
            this.createOffscreenWindow();
          }
        }, 500);
      }
    });

    win.webContents.on("paint", (_event, dirty, image) => {
      if (!this.isVisible || this.options.bridge.connectedClientCount === 0) return;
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
      const targetUrl = devServerUrl.endsWith("/")
        ? `${devServerUrl}#/overlay`
        : `${devServerUrl}/#/overlay`;
      win.loadURL(targetUrl).catch(() => {});
    } else {
      const indexPath = path.resolve(this.options.rendererDir, "index.html");
      win.loadFile(indexPath, { hash: "/overlay" }).catch(() => {});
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
      if (this.isVisible && this.win && !this.win.isDestroyed()) {
        this.win.webContents.startPainting();
        this.win.webContents.setFrameRate(ACTIVE_OVERLAY_FPS);
        this.win.webContents.invalidate();
      }
    });

    bind("disconnect", () => {
      if (this.options.bridge.connectedClientCount === 0) {
        this.isVisible = false;
        if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
          this.win.webContents.stopPainting();
        }
      }
    });

    bind("visibility", (visible: boolean) => {
      this.isVisible = visible;
      if (!this.win || this.win.isDestroyed() || this.win.webContents.isDestroyed()) return;
      if (visible) {
        this.needsFullFrame = true;
        this.applyWindowGeometry();
        this.win.webContents.startPainting();
        this.win.webContents.setFrameRate(ACTIVE_OVERLAY_FPS);
        this.ensureFocusEmulation(true);
        this.win.webContents.focus();
        this.win.webContents.sendInputEvent({ type: "mouseEnter", x: 1, y: 1 });
        this.win.webContents.invalidate();
      } else {
        this.ensureFocusEmulation(false);
        this.win.webContents.stopPainting();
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
      this.forwardInput(event);
    });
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
    const geom = computeOverlayRenderGeometry(
      this.mcWidth,
      this.mcHeight,
      this.options.bridge.currentOverlayScale,
      this.effectiveOsrDpr,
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
        void dbg.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {});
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
      try {
        this.win.webContents.send(channel, payload);
      } catch {}
    }
  }

  stop(): void {
    this.detachBridgeListeners();
    this.isVisible = false;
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
