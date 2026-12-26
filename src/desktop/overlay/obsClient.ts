import { EventEmitter } from "node:events";
import http from "node:http";
import crypto from "node:crypto";
import type net from "node:net";

const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_OBS_FRAME_BYTES = 4 * 1024 * 1024;

export interface ObsStatusSnapshot {
  connected: boolean;
  connecting: boolean;
  host: string;
  port: number;
  recording: boolean;
  paused: boolean;
  replayBufferActive: boolean;
  currentScene: string;
  scenes: string[];
  lastError?: string;
}

interface PendingObsRequest {
  resolve: (data: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Pure RFC 6455 helper for computing OBS WebSocket v5 SHA-256 auth string.
 */
export function computeObsV5Auth(password: string, salt: string, challenge: string): string {
  const secret = crypto
    .createHash("sha256")
    .update(password + salt)
    .digest("base64");
  return crypto
    .createHash("sha256")
    .update(secret + challenge)
    .digest("base64");
}

/**
 * Zero-dependency OBS WebSocket v5 client (Node 20+ compatible, RFC 6455 over node:http/net).
 */
export class ObsWebSocketClient extends EventEmitter {
  private socket: net.Socket | null = null;
  private rxBuf: Buffer = Buffer.alloc(0);
  private pending = new Map<string, PendingObsRequest>();
  private status: ObsStatusSnapshot = {
    connected: false,
    connecting: false,
    host: "127.0.0.1",
    port: 4455,
    recording: false,
    paused: false,
    replayBufferActive: false,
    currentScene: "",
    scenes: [],
  };
  private password = "";
  private connectEpoch = 0;
  private identifyResolver: (() => void) | null = null;
  private identifyRejecter: ((err: Error) => void) | null = null;

  getStatus(): ObsStatusSnapshot {
    return {
      ...this.status,
      scenes: [...this.status.scenes],
    };
  }

  async connect(host = "127.0.0.1", port = 4455, password = ""): Promise<ObsStatusSnapshot> {
    this.disconnect();
    const epoch = ++this.connectEpoch;
    this.password = password;
    this.status = {
      ...this.status,
      host: host || "127.0.0.1",
      port: port || 4455,
      connecting: true,
      connected: false,
      lastError: undefined,
    };
    this.emitStatus();

    await new Promise<void>((resolve, reject) => {
      const key = crypto.randomBytes(16).toString("base64");
      const expectedAccept = crypto
        .createHash("sha1")
        .update(key + WS_MAGIC_GUID)
        .digest("base64");

      const timeout = setTimeout(() => {
        if (epoch !== this.connectEpoch) return;
        this.disconnect("Timed out connecting to OBS WebSocket");
        reject(new Error("Timed out connecting to OBS WebSocket"));
      }, 5000);

      this.identifyResolver = () => {
        clearTimeout(timeout);
        this.identifyResolver = null;
        this.identifyRejecter = null;
        resolve();
      };
      this.identifyRejecter = (err: Error) => {
        clearTimeout(timeout);
        this.identifyResolver = null;
        this.identifyRejecter = null;
        reject(err);
      };

      const req = http.request({
        hostname: this.status.host,
        port: this.status.port,
        path: "/",
        method: "GET",
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": key,
          "Sec-WebSocket-Protocol": "obswebsocket.json",
        },
      });

      req.on("upgrade", (res, socket, head) => {
        if (epoch !== this.connectEpoch) {
          socket.destroy();
          return;
        }
        if (res.headers["sec-websocket-accept"] !== expectedAccept) {
          socket.destroy();
          const err = new Error("OBS WebSocket handshake verification failed");
          this.disconnect(err.message);
          this.identifyRejecter?.(err);
          return;
        }
        this.socket = socket;
        this.rxBuf = Buffer.alloc(0);

        socket.on("data", (chunk: Buffer) => {
          if (this.socket !== socket) return;
          this.handleData(chunk);
        });
        socket.on("close", () => {
          if (this.socket !== socket) return;
          const err = new Error("OBS WebSocket connection closed");
          if (this.identifyRejecter) {
            this.identifyRejecter(err);
          }
          this.cleanupSocket();
        });
        socket.on("error", (err) => {
          if (this.socket !== socket) return;
          this.status.lastError = err.message;
          if (this.identifyRejecter) {
            this.identifyRejecter(err);
          }
          this.cleanupSocket();
        });

        if (head && head.length > 0) {
          this.handleData(head);
        }
      });

      req.on("response", (res) => {
        if (epoch !== this.connectEpoch) return;
        const err = new Error(`OBS WebSocket rejected upgrade (HTTP ${res.statusCode})`);
        this.disconnect(err.message);
        this.identifyRejecter?.(err);
      });

      req.on("error", (err) => {
        if (epoch !== this.connectEpoch) return;
        this.disconnect(err.message);
        this.identifyRejecter?.(err);
      });

      req.end();
    });

    await this.refreshObsState().catch(() => {});
    return this.getStatus();
  }

  disconnect(reason?: string): void {
    this.connectEpoch++;
    if (this.socket) {
      try {
        this.writeMaskedFrame(0x8, Buffer.alloc(0));
      } catch {}
    }
    if (reason) {
      this.status.lastError = reason;
    }
    this.cleanupSocket();
  }

  async refreshObsState(): Promise<ObsStatusSnapshot> {
    if (!this.status.connected) return this.getStatus();
    const [recRes, sceneRes, replayRes] = await Promise.allSettled([
      this.sendRequest("GetRecordStatus"),
      this.sendRequest("GetSceneList"),
      this.sendRequest("GetReplayBufferStatus"),
    ]);

    if (recRes.status === "fulfilled") {
      this.status.recording = Boolean(recRes.value.outputActive);
      this.status.paused = Boolean(recRes.value.outputPaused);
    }
    if (sceneRes.status === "fulfilled") {
      this.status.currentScene = String(sceneRes.value.currentProgramSceneName ?? "");
      const rawScenes = Array.isArray(sceneRes.value.scenes) ? sceneRes.value.scenes : [];
      this.status.scenes = rawScenes
        .map((s: any) => String(s?.sceneName ?? ""))
        .filter(Boolean)
        .reverse();
    }
    if (replayRes.status === "fulfilled") {
      this.status.replayBufferActive = Boolean(replayRes.value.outputActive);
    }
    this.emitStatus();
    return this.getStatus();
  }

  async startRecord(): Promise<ObsStatusSnapshot> {
    await this.sendRequest("StartRecord");
    this.status.recording = true;
    this.status.paused = false;
    this.emitStatus();
    return this.getStatus();
  }

  async stopRecord(): Promise<ObsStatusSnapshot> {
    await this.sendRequest("StopRecord");
    this.status.recording = false;
    this.status.paused = false;
    this.emitStatus();
    return this.getStatus();
  }

  async toggleRecordPause(): Promise<ObsStatusSnapshot> {
    await this.sendRequest("ToggleRecordPause");
    await this.refreshObsState();
    return this.getStatus();
  }

  async saveReplayBuffer(): Promise<ObsStatusSnapshot> {
    await this.sendRequest("SaveReplayBuffer");
    return this.getStatus();
  }

  async setCurrentScene(sceneName: string): Promise<ObsStatusSnapshot> {
    await this.sendRequest("SetCurrentProgramScene", { sceneName });
    this.status.currentScene = sceneName;
    this.emitStatus();
    return this.getStatus();
  }

  sendRequest(requestType: string, requestData?: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.socket || !this.status.connected) {
      return Promise.reject(new Error("OBS WebSocket is not connected"));
    }
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`OBS request timed out: ${requestType}`));
      }, 5000);
      this.pending.set(requestId, { resolve, reject, timer });
      this.sendJson({
        op: 6,
        d: {
          requestType,
          requestId,
          ...(requestData ? { requestData } : {}),
        },
      });
    });
  }

  private handleJsonMessage(rawText: string): void {
    let parsed: { op?: number; d?: Record<string, any> };
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return;
    }

    switch (parsed.op) {
      case 0: {
        // Hello -> respond with Identify (op: 1)
        const d = parsed.d ?? {};
        const identifyPayload: Record<string, unknown> = {
          rpcVersion: 1,
          eventSubscriptions: 0x3ff,
        };
        if (d.authentication && d.authentication.challenge && d.authentication.salt) {
          identifyPayload.authentication = computeObsV5Auth(
            this.password,
            String(d.authentication.salt),
            String(d.authentication.challenge),
          );
        }
        this.sendJson({ op: 1, d: identifyPayload });
        break;
      }
      case 2: {
        // Identified
        this.status.connecting = false;
        this.status.connected = true;
        this.status.lastError = undefined;
        this.emitStatus();
        this.identifyResolver?.();
        break;
      }
      case 5: {
        // Event
        const d = parsed.d ?? {};
        const eventType = String(d.eventType ?? "");
        const ed = (d.eventData ?? {}) as Record<string, any>;
        if (eventType === "RecordStateChanged") {
          if (typeof ed.outputActive === "boolean") this.status.recording = ed.outputActive;
          if (ed.outputState === "OBS_WEBSOCKET_OUTPUT_PAUSED") this.status.paused = true;
          if (ed.outputState === "OBS_WEBSOCKET_OUTPUT_RESUMED" || !this.status.recording) {
            this.status.paused = false;
          }
          this.emitStatus();
        } else if (eventType === "CurrentProgramSceneChanged" && typeof ed.sceneName === "string") {
          this.status.currentScene = ed.sceneName;
          this.emitStatus();
        } else if (eventType === "ReplayBufferStateChanged" && typeof ed.outputActive === "boolean") {
          this.status.replayBufferActive = ed.outputActive;
          this.emitStatus();
        }
        break;
      }
      case 7: {
        // RequestResponse
        const d = parsed.d ?? {};
        const reqId = String(d.requestId ?? "");
        const waiter = this.pending.get(reqId);
        if (!waiter) return;
        this.pending.delete(reqId);
        clearTimeout(waiter.timer);
        if (d.requestStatus?.result) {
          waiter.resolve((d.responseData ?? {}) as Record<string, unknown>);
        } else {
          waiter.reject(
            new Error(String(d.requestStatus?.comment || `OBS request failed (${d.requestStatus?.code ?? "?"})`))
          );
        }
        break;
      }
    }
  }

  private sendJson(payload: unknown): void {
    if (!this.socket || this.socket.destroyed) return;
    this.writeMaskedFrame(0x1, Buffer.from(JSON.stringify(payload), "utf8"));
  }

  private writeMaskedFrame(opcode: number, payload: Buffer): void {
    const len = payload.length;
    let header: Buffer;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 0x80 | len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    const mask = crypto.randomBytes(4);
    const masked = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) {
      masked[i] = payload[i] ^ mask[i & 3];
    }
    this.socket?.write(Buffer.concat([header, mask, masked]));
  }

  private handleData(chunk: Buffer): void {
    this.rxBuf = this.rxBuf.length === 0 ? chunk : Buffer.concat([this.rxBuf, chunk]);
    while (this.rxBuf.length >= 2) {
      const opcode = this.rxBuf[0] & 0x0f;
      const masked = (this.rxBuf[1] & 0x80) !== 0;
      let len = this.rxBuf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.rxBuf.length < offset + 2) break;
        len = this.rxBuf.readUInt16BE(offset);
        offset += 2;
      } else if (len === 127) {
        if (this.rxBuf.length < offset + 8) break;
        const bigLen = this.rxBuf.readBigUInt64BE(offset);
        if (bigLen > BigInt(MAX_OBS_FRAME_BYTES)) {
          this.disconnect("OBS WebSocket frame exceeded size limit");
          return;
        }
        len = Number(bigLen);
        offset += 8;
      }
      if (len > MAX_OBS_FRAME_BYTES) {
        this.disconnect("OBS WebSocket frame exceeded size limit");
        return;
      }
      let maskKey: Buffer | null = null;
      if (masked) {
        if (this.rxBuf.length < offset + 4) break;
        maskKey = this.rxBuf.subarray(offset, offset + 4);
        offset += 4;
      }
      if (this.rxBuf.length < offset + len) break;

      const payload = Buffer.from(this.rxBuf.subarray(offset, offset + len));
      this.rxBuf = this.rxBuf.subarray(offset + len);
      if (maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      }
      if (opcode === 0x1) {
        this.handleJsonMessage(payload.toString("utf8"));
      } else if (opcode === 0x8) {
        this.cleanupSocket();
        break;
      } else if (opcode === 0x9) {
        this.writeMaskedFrame(0xa, payload);
      }
    }
  }

  private cleanupSocket(): void {
    const wasConnected = this.status.connected || this.status.connecting;
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {}
      this.socket = null;
    }
    this.rxBuf = Buffer.alloc(0);
    for (const [id, waiter] of this.pending.entries()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("OBS WebSocket disconnected"));
      this.pending.delete(id);
    }
    this.status.connected = false;
    this.status.connecting = false;
    this.status.recording = false;
    this.status.paused = false;
    if (wasConnected) {
      this.emitStatus();
    }
  }

  private emitStatus(): void {
    this.emit("status", this.getStatus());
  }
}

export const obsWebSocketClient = new ObsWebSocketClient();
