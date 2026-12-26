export interface RecorderRuntimeState {
  mode: 'idle' | 'recording' | 'clipping';
  recording: boolean;
  clipping: boolean;
  elapsedSec: number;
  clipDurationSec: number;
  activeSourceId: string;
}

export interface RecorderResultEvent {
  kind: 'recording' | 'clip';
  success: boolean;
  fileName?: string;
  filePath?: string;
  sizeBytes?: number;
  error?: string;
}

export interface StartCaptureOptions {
  sourceId: string;
  fps: number;
  bitrateMbps: number;
  format: 'webm' | 'mp4';
  captureSystemAudio: boolean;
  captureMic: boolean;
  cleanCapture: boolean;
  restoreFullscreenAfterRecord?: boolean;
  outputDir?: string;
}

type StateListener = (state: RecorderRuntimeState) => void;
type ResultListener = (result: RecorderResultEvent) => void;

const RECORDER_TIMESLICE_MS = 2000;

/**
 * Selects the lightest available MediaRecorder MIME type, prioritizing hardware-accelerated
 * H.264 and low-CPU VP8 before falling back to software VP9.
 */
export function resolvePreferredRecorderMimeType(
  format: 'webm' | 'mp4',
  isSupported?: (mime: string) => boolean
): string {
  const check =
    isSupported ??
    ((mime: string) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime));

  const candidates =
    format === 'mp4'
      ? [
          'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
          'video/webm;codecs=h264,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp9,opus',
          'video/webm',
        ]
      : [
          'video/webm;codecs=h264,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp9,opus',
          'video/webm',
        ];

  for (const mime of candidates) {
    if (check(mime)) {
      return mime;
    }
  }
  return '';
}

export interface MinecraftCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Computes a clamped, even-dimension crop rectangle matching the Minecraft window inside a
 * DXGI Display Capture stream. Returns `null` when Minecraft already fills >=96% of the display
 * (Borderless/Fullscreen) so full-screen recording pays 0% canvas overhead.
 */
export function computeMinecraftCropRect(
  streamW: number,
  streamH: number,
  display?: { fullscreen?: boolean; x?: number; y?: number; width?: number; height?: number } | null
): MinecraftCropRect | null {
  if (!display || display.fullscreen) return null;
  if (streamW < 320 || streamH < 240) return null;
  const dw = Number(display.width ?? 0);
  const dh = Number(display.height ?? 0);
  if (dw < 320 || dh < 240) return null;

  // Already fills the entire monitor (Borderless Fullscreen / Maximized) -> skip canvas crop
  if (dw >= streamW * 0.96 && dh >= streamH * 0.96) {
    return null;
  }

  const sx = Math.max(0, Math.min(streamW - 320, Math.round(display.x ?? 0)));
  const sy = Math.max(0, Math.min(streamH - 240, Math.round(display.y ?? 0)));
  const rawW = Math.min(streamW - sx, Math.round(dw));
  const rawH = Math.min(streamH - sy, Math.round(dh));
  const sw = Math.max(320, rawW & ~1);
  const sh = Math.max(240, rawH & ~1);

  if (sw >= streamW * 0.96 && sh >= streamH * 0.96) {
    return null;
  }
  return { sx, sy, sw, sh };
}

/**
 * Both NativeOverlayWindow (`?windowRole=native`) and OffscreenOverlayWindow (`?windowRole=osr`)
 * can serve as the single MediaRecorder capture host when explicitly commanded by Main Process.
 * Main Process routes `media:recorderCommand` to exactly one active host window so double-recording
 * is impossible without keeping an idle OSR Chromium process alive.
 */
export function isCaptureHostWindow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('windowRole') !== 'clean-capture';
  } catch {
    return true;
  }
}

/**
 * Single-owner recorder engine synchronized via Electron Main Process.
 * - Supports Manual Recording (Start -> Stop) and On-Demand Quick Clip (Start -> Auto-Stop after 15/30/60/120s).
 * - Zero background/auto-recording when idle.
 * - Streams chunks incrementally to `.part` files on disk every 2s so RAM stays flat.
 */
class OverlayRecorderEngine {
  private initialized = false;
  private hostBusy = false;
  private mediaRecorder: MediaRecorder | null = null;
  private activeStream: MediaStream | null = null;
  private rawCaptureStream: MediaStream | null = null;
  private cropCleanup: (() => void) | null = null;
  private activeStreamId: string | null = null;
  private activeWriteChain: Promise<void> = Promise.resolve();
  private activeWriteError: string | null = null;
  private fallbackChunks: Blob[] = [];
  private activeKind: 'recording' | 'clip' = 'recording';
  private activeFormat: 'webm' | 'mp4' = 'webm';
  private activeOutputDir: string | undefined = undefined;
  private activeRestoreFullscreen = true;
  private elapsedTimer: number | null = null;
  private clipAutoStopTimer: number | null = null;
  private startedAt = 0;

  private state: RecorderRuntimeState = {
    mode: 'idle',
    recording: false,
    clipping: false,
    elapsedSec: 0,
    clipDurationSec: 0,
    activeSourceId: '',
  };
  private listeners = new Set<StateListener>();
  private resultListeners = new Set<ResultListener>();

  ensureInitialized(): void {
    if (this.initialized || typeof window === 'undefined' || !window.api?.media) return;
    this.initialized = true;

    void window.api.media
      .getRecorderState()
      .then((st: any) => {
        if (st && typeof st.mode === 'string') {
          this.applySyncedState(st);
        }
      })
      .catch(() => {});

    window.api.media.onRecorderStateChanged((st: any) => {
      if (st && typeof st.mode === 'string') {
        this.applySyncedState(st);
      }
    });

    window.api.media.onRecorderResult((res: RecorderResultEvent) => {
      if (!res) return;
      for (const listener of this.resultListeners) {
        try {
          listener(res);
        } catch {}
      }
    });

    if (isCaptureHostWindow()) {
      window.api.media.onRecorderCommand((cmd: any) => {
        void this.handleHostCommand(cmd);
      });
    }
  }

  getState(): RecorderRuntimeState {
    return { ...this.state };
  }

  subscribe(listener: StateListener): () => void {
    this.ensureInitialized();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeResults(listener: ResultListener): () => void {
    this.ensureInitialized();
    this.resultListeners.add(listener);
    return () => {
      this.resultListeners.delete(listener);
    };
  }

  private applySyncedState(next: RecorderRuntimeState): void {
    this.state = {
      mode: next.mode,
      recording: next.mode === 'recording',
      clipping: next.mode === 'clipping',
      elapsedSec: next.elapsedSec ?? 0,
      clipDurationSec: next.clipDurationSec ?? 0,
      activeSourceId: next.activeSourceId ?? '',
    };
    this.emitLocal();
  }

  private emitLocal(): void {
    const snap = this.getState();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {}
    }
  }

  private pushHostState(next: RecorderRuntimeState): void {
    this.applySyncedState(next);
    void window.api?.media?.reportRecorderState(next).catch(() => {});
  }

  private pushHostResult(result: RecorderResultEvent): void {
    void window.api?.media?.reportRecorderResult(result).catch(() => {});
  }

  async requestStartRecording(options: StartCaptureOptions): Promise<void> {
    this.ensureInitialized();
    await window.api.media.dispatchRecorderCommand({
      type: 'start-record',
      ...options,
    });
  }

  async requestQuickClip(options: StartCaptureOptions & { durationSec: number }): Promise<void> {
    this.ensureInitialized();
    await window.api.media.dispatchRecorderCommand({
      type: 'quick-clip',
      ...options,
    });
  }

  async requestStop(options?: {
    format?: 'webm' | 'mp4';
    outputDir?: string;
    restoreFullscreenAfterRecord?: boolean;
  }): Promise<void> {
    this.ensureInitialized();
    await window.api.media.dispatchRecorderCommand({
      type: 'stop',
      ...options,
    });
  }

  private async handleHostCommand(cmd: any): Promise<void> {
    if (!cmd || !isCaptureHostWindow()) return;
    if (cmd.type === 'stop') {
      await this.stopActiveCapture(cmd.restoreFullscreenAfterRecord);
      return;
    }
    if (cmd.type === 'start-record') {
      await this.startCaptureInternal('recording', cmd, 0);
      return;
    }
    if (cmd.type === 'quick-clip') {
      const durationSec = Math.max(5, Math.min(120, Number(cmd.durationSec) || 30));
      await this.startCaptureInternal('clip', cmd, durationSec);
    }
  }

  private async acquireDesktopStream(options: {
    sourceId: string;
    fps: number;
    captureSystemAudio: boolean;
    captureMic: boolean;
  }): Promise<MediaStream> {
    const videoConstraints: any = {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: options.sourceId,
        maxFrameRate: options.fps,
      },
    };
    const audioConstraints: any = options.captureSystemAudio
      ? {
          mandatory: {
            chromeMediaSource: 'desktop',
          },
        }
      : false;

    const baseStream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: videoConstraints,
    });

    if (options.captureMic) {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        for (const track of micStream.getAudioTracks()) {
          baseStream.addTrack(track);
        }
      } catch {}
    }
    return baseStream;
  }

  private async wrapWithMinecraftWindowCropIfNeeded(
    baseStream: MediaStream,
    sourceId: string,
    fps: number
  ): Promise<{ stream: MediaStream; cleanup: (() => void) | null }> {
    if (!sourceId.startsWith('screen:') || typeof document === 'undefined') {
      return { stream: baseStream, cleanup: null };
    }
    const status = await window.api?.overlay?.getStatus?.().catch(() => null);
    const display = status?.displayState;
    if (!display || display.fullscreen) {
      return { stream: baseStream, cleanup: null };
    }

    const videoTrack = baseStream.getVideoTracks()[0];
    const trackSettings = videoTrack?.getSettings?.();
    const initialW = trackSettings?.width || 0;
    const initialH = trackSettings?.height || 0;

    if (initialW > 0 && initialH > 0 && !computeMinecraftCropRect(initialW, initialH, display)) {
      return { stream: baseStream, cleanup: null };
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = baseStream;
    try {
      await video.play();
    } catch {
      video.srcObject = null;
      return { stream: baseStream, cleanup: null };
    }

    const streamW = video.videoWidth || initialW;
    const streamH = video.videoHeight || initialH;
    const crop = computeMinecraftCropRect(streamW, streamH, display);
    if (!crop) {
      video.pause();
      video.srcObject = null;
      return { stream: baseStream, cleanup: null };
    }

    const canvas = document.createElement('canvas');
    canvas.width = crop.sw;
    canvas.height = crop.sh;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) {
      video.pause();
      video.srcObject = null;
      return { stream: baseStream, cleanup: null };
    }

    let stopped = false;
    let rafHandle: number | null = null;
    let intervalHandle: number | null = null;
    let lastDrawMs = 0;
    const minFrameIntervalMs = Math.max(12, Math.floor((1000 / Math.max(15, fps)) * 0.9));

    const drawFrame = () => {
      if (stopped) return;
      const now = performance.now();
      if (lastDrawMs > 0 && now - lastDrawMs < minFrameIntervalMs) return;
      lastDrawMs = now;
      ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh);
    };

    const anyVideo = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    if (typeof anyVideo.requestVideoFrameCallback === 'function') {
      const pump = () => {
        if (stopped) return;
        drawFrame();
        rafHandle = anyVideo.requestVideoFrameCallback!(pump);
      };
      drawFrame();
      rafHandle = anyVideo.requestVideoFrameCallback(pump);
    } else {
      drawFrame();
      intervalHandle = window.setInterval(drawFrame, Math.max(16, Math.round(1000 / Math.max(15, fps))));
    }

    const croppedStream = canvas.captureStream(fps);
    for (const audioTrack of baseStream.getAudioTracks()) {
      croppedStream.addTrack(audioTrack);
    }

    const cleanup = () => {
      stopped = true;
      if (rafHandle !== null && typeof anyVideo.cancelVideoFrameCallback === 'function') {
        try {
          anyVideo.cancelVideoFrameCallback(rafHandle);
        } catch {}
      }
      if (intervalHandle !== null) {
        window.clearInterval(intervalHandle);
      }
      try {
        video.pause();
        video.srcObject = null;
      } catch {}
      croppedStream.getVideoTracks().forEach((t) => t.stop());
    };

    return { stream: croppedStream, cleanup };
  }

  private async startCaptureInternal(
    kind: 'recording' | 'clip',
    options: StartCaptureOptions,
    clipDurationSec: number
  ): Promise<void> {
    if (this.hostBusy || this.mediaRecorder || this.state.mode !== 'idle') {
      return;
    }
    this.hostBusy = true;

    try {
      if (options.cleanCapture) {
        const curStatus = await window.api.overlay.getStatus().catch(() => null);
        if (!curStatus?.cleanCaptureActive) {
          await window.api.overlay.beginCleanCapture({ enableCleanCapture: true }).catch(() => {});
        }
      }

      const baseStream = await this.acquireDesktopStream({
        sourceId: options.sourceId,
        fps: options.fps || 60,
        captureSystemAudio: Boolean(options.captureSystemAudio),
        captureMic: Boolean(options.captureMic),
      });

      this.rawCaptureStream = baseStream;
      const wrapped = await this.wrapWithMinecraftWindowCropIfNeeded(
        baseStream,
        options.sourceId,
        options.fps || 60
      );
      const stream = wrapped.stream;
      this.cropCleanup = wrapped.cleanup;
      this.activeStream = stream;
      this.activeKind = kind;
      this.activeFormat = options.format === 'mp4' ? 'mp4' : 'webm';
      this.activeOutputDir = options.outputDir;
      this.activeRestoreFullscreen = options.restoreFullscreenAfterRecord ?? true;
      this.fallbackChunks = [];
      this.activeWriteChain = Promise.resolve();
      this.activeWriteError = null;
      this.activeStreamId = null;

      const streamStart = await window.api.media
        .startStream({
          kind,
          format: this.activeFormat,
          outputDir: this.activeOutputDir,
        })
        .catch(() => null);
      if (streamStart?.success && streamStart.streamId) {
        this.activeStreamId = streamStart.streamId;
      }

      const mimeType = resolvePreferredRecorderMimeType(this.activeFormat);
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: Math.max(2, options.bitrateMbps || 12) * 1_000_000,
      });

      const streamId = this.activeStreamId;
      recorder.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        if (streamId) {
          const chunkBlob = ev.data;
          this.activeWriteChain = this.activeWriteChain.then(async () => {
            if (this.activeWriteError) return;
            try {
              const bytes = new Uint8Array(await chunkBlob.arrayBuffer());
              const res = await window.api.media.appendStreamChunk({ streamId, bytes });
              if (res && res.success === false) {
                this.activeWriteError = res.error || 'Failed to write recording chunk';
                void this.stopActiveCapture();
              }
            } catch (err: any) {
              this.activeWriteError = err?.message || 'Failed to write recording chunk';
              void this.stopActiveCapture();
            }
          });
        } else {
          this.fallbackChunks.push(ev.data);
        }
      };

      this.mediaRecorder = recorder;
      this.startedAt = Date.now();
      const mode = kind === 'clip' ? 'clipping' : 'recording';

      this.pushHostState({
        mode,
        recording: mode === 'recording',
        clipping: mode === 'clipping',
        elapsedSec: 0,
        clipDurationSec,
        activeSourceId: options.sourceId,
      });

      if (this.elapsedTimer !== null) window.clearInterval(this.elapsedTimer);
      this.elapsedTimer = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - this.startedAt) / 1000);
        this.pushHostState({
          mode,
          recording: mode === 'recording',
          clipping: mode === 'clipping',
          elapsedSec: clipDurationSec > 0 ? Math.min(clipDurationSec, elapsed) : elapsed,
          clipDurationSec,
          activeSourceId: options.sourceId,
        });
      }, 1000);

      if (this.clipAutoStopTimer !== null) {
        window.clearTimeout(this.clipAutoStopTimer);
        this.clipAutoStopTimer = null;
      }
      if (kind === 'clip' && clipDurationSec > 0) {
        this.clipAutoStopTimer = window.setTimeout(() => {
          this.clipAutoStopTimer = null;
          void this.stopActiveCapture();
        }, clipDurationSec * 1000);
      }

      recorder.start(RECORDER_TIMESLICE_MS);
    } catch (err: any) {
      if (this.activeStreamId) {
        await window.api.media.abortStream(this.activeStreamId).catch(() => {});
        this.activeStreamId = null;
      }
      this.cropCleanup?.();
      this.cropCleanup = null;
      this.activeStream?.getTracks().forEach((t) => t.stop());
      this.activeStream = null;
      this.rawCaptureStream?.getTracks().forEach((t) => t.stop());
      this.rawCaptureStream = null;
      await window.api.overlay
        .endCleanCapture({ restoreFullscreenAfterRecord: options.restoreFullscreenAfterRecord ?? true })
        .catch(() => {});
      this.pushHostState({
        mode: 'idle',
        recording: false,
        clipping: false,
        elapsedSec: 0,
        clipDurationSec: 0,
        activeSourceId: '',
      });
      this.pushHostResult({
        kind,
        success: false,
        error: err?.message || 'Capture failed',
      });
    } finally {
      this.hostBusy = false;
    }
  }

  private async stopActiveCapture(restoreFullscreenOverride?: boolean): Promise<void> {
    if (!this.mediaRecorder || this.state.mode === 'idle') {
      return;
    }
    const recorder = this.mediaRecorder;
    const streamId = this.activeStreamId;
    const kind = this.activeKind;
    const format = this.activeFormat;
    const outputDir = this.activeOutputDir;
    const restoreFullscreen = restoreFullscreenOverride ?? this.activeRestoreFullscreen;

    this.mediaRecorder = null;
    this.activeStreamId = null;

    if (this.clipAutoStopTimer !== null) {
      window.clearTimeout(this.clipAutoStopTimer);
      this.clipAutoStopTimer = null;
    }
    if (this.elapsedTimer !== null) {
      window.clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }

    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      try {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          resolve();
        }
      } catch {
        resolve();
      }
    });

    this.cropCleanup?.();
    this.cropCleanup = null;
    this.activeStream?.getTracks().forEach((t) => t.stop());
    this.activeStream = null;
    this.rawCaptureStream?.getTracks().forEach((t) => t.stop());
    this.rawCaptureStream = null;

    this.pushHostState({
      mode: 'idle',
      recording: false,
      clipping: false,
      elapsedSec: 0,
      clipDurationSec: 0,
      activeSourceId: '',
    });

    await window.api.overlay
      .endCleanCapture({ restoreFullscreenAfterRecord: restoreFullscreen })
      .catch(() => {});

    if (streamId) {
      try {
        await this.activeWriteChain;
        if (this.activeWriteError) {
          throw new Error(this.activeWriteError);
        }
        const saved = await window.api.media.finishStream(streamId);
        this.pushHostResult({
          kind,
          success: Boolean(saved?.success),
          fileName: saved?.fileName,
          filePath: saved?.filePath,
          sizeBytes: saved?.sizeBytes,
          error: saved?.error,
        });
      } catch (err: any) {
        await window.api.media.abortStream(streamId).catch(() => {});
        this.pushHostResult({
          kind,
          success: false,
          error: err?.message || 'Failed to finalize recording stream',
        });
      }
      return;
    }

    try {
      const blob = new Blob(this.fallbackChunks, {
        type: format === 'mp4' ? 'video/mp4' : 'video/webm',
      });
      this.fallbackChunks = [];
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const saved = await window.api.media.saveRecording({
        bytes,
        kind,
        format,
        outputDir,
      });
      this.pushHostResult({
        kind,
        success: Boolean(saved?.success),
        fileName: saved?.fileName,
        filePath: saved?.filePath,
        sizeBytes: saved?.sizeBytes,
        error: saved?.error,
      });
    } catch (err: any) {
      this.fallbackChunks = [];
      this.pushHostResult({
        kind,
        success: false,
        error: err?.message || 'Failed to save recording',
      });
    }
  }
}

export const overlayRecorderEngine = new OverlayRecorderEngine();
