import { describe, it, expect, afterEach } from 'vitest';
import { waitForCondition } from './helpers/waitFor.js';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import crypto from 'node:crypto';
import type net from 'node:net';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import {
  OVERLAY_FRAME_HEADER_BYTES,
  OVERLAY_PROTOCOL_VERSION,
  bgraToRgba,
  computeOverlayRenderGeometry,
  decodeRgbaFrame,
  encodeRgbaFrame,
  extractDirtyRgba,
  resolveMouseCoordinates,
  type OverlayBridgeInfo,
  type OverlayInputEvent,
} from '../src/desktop/overlay/protocol.js';
import { OverlayBridgeServer } from '../src/desktop/overlay/bridgeServer.js';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * Minimal zero-dependency RFC 6455 WebSocket client for Node 20+ test parity
 * (Node 20 does not enable globalThis.WebSocket without an experimental flag).
 */
class TestWebSocketClient {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState: number = TestWebSocketClient.CONNECTING;
  binaryType: 'arraybuffer' | 'blob' = 'arraybuffer';

  private socket: net.Socket | null = null;
  private rxBuf: Buffer = Buffer.alloc(0);
  private messageQueue: Array<string | ArrayBuffer> = [];
  private messageWaiters: Array<{
    resolve: (data: string | ArrayBuffer) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  private openPromise: Promise<void>;

  constructor(urlStr: string) {
    const parsed = new URL(urlStr);
    const key = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto
      .createHash('sha1')
      .update(key + WS_MAGIC_GUID)
      .digest('base64');

    this.openPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for WebSocket open'));
      }, 4000);

      const req = http.request({
        hostname: parsed.hostname,
        port: Number(parsed.port || 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': key,
        },
      });

      req.on('upgrade', (res, socket, head) => {
        clearTimeout(timer);
        if (res.headers['sec-websocket-accept'] !== expectedAccept) {
          socket.destroy();
          this.readyState = TestWebSocketClient.CLOSED;
          reject(new Error('Invalid Sec-WebSocket-Accept header'));
          return;
        }
        this.socket = socket;
        this.readyState = TestWebSocketClient.OPEN;

        socket.on('data', (chunk: Buffer) => this.handleData(chunk));
        socket.on('close', () => {
          this.readyState = TestWebSocketClient.CLOSED;
        });
        socket.on('error', () => {
          this.readyState = TestWebSocketClient.CLOSED;
          this.rejectAllWaiters(new Error('WebSocket error'));
        });

        if (head && head.length > 0) {
          this.handleData(head);
        }
        resolve();
      });

      req.on('response', (res) => {
        clearTimeout(timer);
        this.readyState = TestWebSocketClient.CLOSED;
        reject(new Error(`Unexpected HTTP status ${res.statusCode}`));
      });

      req.on('error', (err) => {
        clearTimeout(timer);
        this.readyState = TestWebSocketClient.CLOSED;
        this.rejectAllWaiters(err);
        reject(err);
      });

      req.end();
    });
  }

  waitForOpen(): Promise<void> {
    return this.openPromise;
  }

  waitForMessage(): Promise<string | ArrayBuffer> {
    if (this.messageQueue.length > 0) {
      return Promise.resolve(this.messageQueue.shift()!);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.messageWaiters = this.messageWaiters.filter((w) => w.timer !== timer);
        reject(new Error('Timed out waiting for WebSocket message'));
      }, 4000);
      this.messageWaiters.push({ resolve, reject, timer });
    });
  }

  send(text: string): void {
    if (!this.socket || this.readyState !== TestWebSocketClient.OPEN) {
      throw new Error('WebSocket is not open');
    }
    this.writeMaskedFrame(0x1, Buffer.from(text, 'utf8'));
  }

  close(): void {
    if (this.readyState === TestWebSocketClient.CLOSED) return;
    if (this.socket && this.readyState === TestWebSocketClient.OPEN) {
      try {
        this.writeMaskedFrame(0x8, Buffer.alloc(0));
      } catch {}
    }
    this.readyState = TestWebSocketClient.CLOSED;
    this.socket?.destroy();
    this.socket = null;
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
        len = Number(this.rxBuf.readBigUInt64BE(offset));
        offset += 8;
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
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x1) {
        this.deliverMessage(payload.toString('utf8'));
      } else if (opcode === 0x2) {
        const ab = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);
        this.deliverMessage(ab);
      } else if (opcode === 0x8) {
        this.close();
        break;
      } else if (opcode === 0x9) {
        this.writeMaskedFrame(0xa, payload);
      }
    }
  }

  private deliverMessage(data: string | ArrayBuffer): void {
    const waiter = this.messageWaiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(data);
    } else {
      this.messageQueue.push(data);
    }
  }

  private rejectAllWaiters(err: Error): void {
    while (this.messageWaiters.length > 0) {
      const waiter = this.messageWaiters.shift()!;
      clearTimeout(waiter.timer);
      waiter.reject(err);
    }
  }
}

function waitForMessage(ws: TestWebSocketClient): Promise<string | ArrayBuffer> {
  return ws.waitForMessage();
}

function waitForOpen(ws: TestWebSocketClient): Promise<void> {
  return ws.waitForOpen();
}

describe('Overlay RGBA Binary Protocol', () => {
  it('converts BGRA pixels to RGBA accurately', () => {
    const bgra = Buffer.from([10, 20, 30, 255, 1, 2, 3, 128]);
    const rgba = bgraToRgba(bgra);
    expect(Array.from(rgba)).toEqual([30, 20, 10, 255, 3, 2, 1, 128]);
  });

  it('encodes and decodes RGBA frames losslessly', () => {
    const rgba = Buffer.from([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      255, 255, 255, 128,
    ]);
    const encoded = encodeRgbaFrame({
      width: 2,
      height: 2,
      dirtyX: 0,
      dirtyY: 0,
      dirtyWidth: 2,
      dirtyHeight: 2,
      rgba,
    });

    expect(encoded.length).toBe(OVERLAY_FRAME_HEADER_BYTES + 16);
    const decoded = decodeRgbaFrame(encoded);
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect(decoded.dirtyWidth).toBe(2);
    expect(decoded.dirtyHeight).toBe(2);
    expect(decoded.rgba.equals(rgba)).toBe(true);
  });

  it('extracts and round-trips partial dirty-rect RGBA frames accurately', () => {
    // 4x2 BGRA image where bottom-right 2x1 pixels (x=2, y=1) are distinct
    const fullBgra = Buffer.alloc(4 * 2 * 4, 0);
    const p1 = (1 * 4 + 2) * 4;
    fullBgra[p1] = 10; fullBgra[p1 + 1] = 20; fullBgra[p1 + 2] = 30; fullBgra[p1 + 3] = 255;
    const p2 = (1 * 4 + 3) * 4;
    fullBgra[p2] = 40; fullBgra[p2 + 1] = 50; fullBgra[p2 + 2] = 60; fullBgra[p2 + 3] = 200;

    const dirtyRgba = extractDirtyRgba(fullBgra, 4, 2, 1, 2, 1);
    expect(Array.from(dirtyRgba)).toEqual([30, 20, 10, 255, 60, 50, 40, 200]);

    const packet = encodeRgbaFrame({
      width: 4,
      height: 2,
      dirtyX: 2,
      dirtyY: 1,
      dirtyWidth: 2,
      dirtyHeight: 1,
      rgba: dirtyRgba,
    });
    expect(packet.length).toBe(OVERLAY_FRAME_HEADER_BYTES + 2 * 1 * 4);

    const decoded = decodeRgbaFrame(packet);
    expect(decoded.width).toBe(4);
    expect(decoded.height).toBe(2);
    expect(decoded.dirtyX).toBe(2);
    expect(decoded.dirtyY).toBe(1);
    expect(decoded.dirtyWidth).toBe(2);
    expect(decoded.dirtyHeight).toBe(1);
    expect(decoded.rgba.equals(dirtyRgba)).toBe(true);
  });

  it('rejects malformed frames with invalid magic or truncated payload', () => {
    const badMagic = Buffer.alloc(OVERLAY_FRAME_HEADER_BYTES + 4);
    badMagic.write('XXXX', 0, 'ascii');
    expect(() => decodeRgbaFrame(badMagic)).toThrow(/magic/i);

    const shortBuf = Buffer.alloc(12);
    expect(() => decodeRgbaFrame(shortBuf)).toThrow(/too short/i);
  });

  it('computes consistent ~900px CSS visual scale across 720p, 1080p, 1440p, and Windows DPI', () => {
    const g720 = computeOverlayRenderGeometry(1280, 720, 1.0, 1.0);
    const g1080 = computeOverlayRenderGeometry(1920, 1080, 1.0, 1.0);
    const g1440 = computeOverlayRenderGeometry(2560, 1440, 1.0, 1.0);
    const g1080Dpi125 = computeOverlayRenderGeometry(1920, 1080, 1.0, 1.25);

    expect(Math.round(g720.dipHeight / g720.zoomFactor)).toBe(900);
    expect(Math.round(g1080.dipHeight / g1080.zoomFactor)).toBe(900);
    expect(g1440).toEqual(g1080);
    expect(Math.round(g1080Dpi125.dipHeight / g1080Dpi125.zoomFactor)).toBe(900);

    const gLarge = computeOverlayRenderGeometry(1920, 1080, 1.15, 1.0);
    expect(gLarge.zoomFactor).toBeGreaterThan(g1080.zoomFactor);
  });

  it('resolves normalized mouse coordinates accurately and clamps bounds', () => {
    expect(resolveMouseCoordinates({ x: 10, y: 10, xNorm: 0.5, yNorm: 0.25 }, 1600, 900)).toEqual({
      x: 800,
      y: 225,
    });
    expect(resolveMouseCoordinates({ x: 0, y: 0, xNorm: 1.5, yNorm: -0.2 }, 1280, 720)).toEqual({
      x: 1279,
      y: 0,
    });
    expect(resolveMouseCoordinates({ x: 320, y: 180 }, 1280, 720)).toEqual({
      x: 320,
      y: 180,
    });
  });
});

describe('OverlayBridgeServer', () => {
  const servers: OverlayBridgeServer[] = [];
  const tempDirs: string[] = [];
  const sockets: TestWebSocketClient[] = [];

  afterEach(async () => {
    for (const ws of sockets) {
      if (ws.readyState === TestWebSocketClient.OPEN || ws.readyState === TestWebSocketClient.CONNECTING) {
        ws.close();
      }
    }
    sockets.length = 0;

    for (const server of servers) {
      await server.stop();
    }
    servers.length = 0;

    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  async function createTestBridge() {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'lm-overlay-test-'));
    tempDirs.push(dir);
    const infoPath = path.join(dir, 'overlay-bridge.json');
    const server = new OverlayBridgeServer({
      host: '127.0.0.1',
      port: 0,
      bridgeInfoPath: infoPath,
    });
    servers.push(server);
    const info = await server.start();
    return { server, info, infoPath };
  }

  it('writes overlay-bridge.json atomically on start and cleans it up on stop', async () => {
    const { server, info, infoPath } = await createTestBridge();

    expect(info.host).toBe('127.0.0.1');
    expect(info.port).toBeGreaterThan(0);
    expect(info.protocolVersion).toBe(OVERLAY_PROTOCOL_VERSION);
    expect(info.token.length).toBeGreaterThanOrEqual(32);

    const diskRaw = await readFile(infoPath, 'utf8');
    const diskInfo = JSON.parse(diskRaw) as OverlayBridgeInfo;
    expect(diskInfo).toEqual(info);

    await server.stop();
    await expect(stat(infoPath)).rejects.toThrow();
  });

  it('rejects clients with invalid token and accepts valid session token', async () => {
    const { server, info } = await createTestBridge();

    const badWs = new TestWebSocketClient(`ws://${info.host}:${info.port}`);
    sockets.push(badWs);
    await waitForOpen(badWs);
    const badRespPromise = waitForMessage(badWs);
    badWs.send(JSON.stringify({ type: 'auth', token: 'wrong-token' }));
    const badResp = JSON.parse(String(await badRespPromise));
    expect(badResp.type).toBe('auth:error');
    expect(server.connectedClientCount).toBe(0);

    const goodWs = new TestWebSocketClient(`ws://${info.host}:${info.port}`);
    sockets.push(goodWs);
    await waitForOpen(goodWs);
    const authOkPromise = waitForMessage(goodWs);
    goodWs.send(
      JSON.stringify({
        type: 'auth',
        token: info.token,
        mcVersion: '1.21.4',
        loader: 'fabric',
      })
    );
    const authOk = JSON.parse(String(await authOkPromise));
    expect(authOk.type).toBe('auth:ok');
    expect(authOk.context.mcVersion).toBe('1.21.4');
    expect(authOk.context.loader).toBe('fabric');
    expect(server.connectedClientCount).toBe(1);
  });

  it('streams binary RGBA frames and forwards visibility, resize, and input events', async () => {
    const { server, info } = await createTestBridge();

    const ws = new TestWebSocketClient(`ws://${info.host}:${info.port}/?token=${info.token}`);
    ws.binaryType = 'arraybuffer';
    sockets.push(ws);

    const firstMsgPromise = waitForMessage(ws);
    await waitForOpen(ws);
    const authOk = JSON.parse(String(await firstMsgPromise));
    expect(authOk.type).toBe('auth:ok');

    const receivedEvents: {
      visibility?: boolean;
      resize?: { width: number; height: number };
      input?: OverlayInputEvent;
    } = {};

    server.on('visibility', (v: boolean) => {
      receivedEvents.visibility = v;
    });
    server.on('resize', (r: { width: number; height: number }) => {
      receivedEvents.resize = r;
    });
    server.on('input', (ev: OverlayInputEvent) => {
      receivedEvents.input = ev;
    });

    const resizePromise = new Promise<{ width: number; height: number }>((resolve) => {
      server.once('resize', resolve);
    });
    const inputPromise = new Promise<OverlayInputEvent>((resolve) => {
      server.once('input', resolve);
    });

    const stateMsgPromise = waitForMessage(ws);
    ws.send(JSON.stringify({ type: 'overlay:visibility', visible: true }));
    const stateMsg = JSON.parse(String(await stateMsgPromise));
    expect(stateMsg.type).toBe('overlay:state');
    expect(stateMsg.visible).toBe(true);
    expect(receivedEvents.visibility).toBe(true);

    ws.send(JSON.stringify({ type: 'overlay:resize', width: 1920, height: 1080 }));
    ws.send(
      JSON.stringify({
        type: 'overlay:input',
        event: { type: 'mouseDown', x: 100, y: 200, button: 'left', clickCount: 1 },
      })
    );

    const rgba = Buffer.from([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 1, 2, 3, 255]);
    const framePromise = waitForMessage(ws);
    server.broadcastFrame({
      width: 2,
      height: 2,
      dirtyX: 0,
      dirtyY: 0,
      dirtyWidth: 2,
      dirtyHeight: 2,
      rgba,
    });

    const [rawFrame, resizeEv, inputEv] = await Promise.all([
      framePromise,
      resizePromise,
      inputPromise,
    ]);
    expect(rawFrame).toBeInstanceOf(ArrayBuffer);
    const decoded = decodeRgbaFrame(Buffer.from(rawFrame as ArrayBuffer));
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect(decoded.rgba.equals(rgba)).toBe(true);

    expect(resizeEv).toEqual({ width: 1920, height: 1080 });
    expect(inputEv).toEqual({
      type: 'mouseDown',
      x: 100,
      y: 200,
      button: 'left',
      clickCount: 1,
    });
  });

  it('enforces Context Guard: live reload always, mod actions staged in-world and flushed on homescreen', async () => {
    const { server, info } = await createTestBridge();

    const ws = new TestWebSocketClient(`ws://${info.host}:${info.port}/?token=${info.token}`);
    sockets.push(ws);
    const authPromise = waitForMessage(ws);
    await waitForOpen(ws);
    await authPromise;

    // 1. Homescreen mode -> immediate hotswap:apply
    const immediateMsgPromise = waitForMessage(ws);
    const immediateRes = server.dispatchModAction({
      action: 'install',
      target: 'sodium.jar',
      reason: 'Installed at homescreen',
    });
    expect(immediateRes.appliedImmediately).toBe(true);
    const immediateMsg = JSON.parse(String(await immediateMsgPromise));
    expect(immediateMsg.type).toBe('hotswap:apply');
    expect(immediateMsg.action.target).toBe('sodium.jar');
    expect(server.getStagedQueue()).toHaveLength(0);

    // 2. Switch to in_world
    ws.send(JSON.stringify({ type: 'game:context', mode: 'in_world', worldName: 'Survival' }));
    await waitForCondition(() => server.context.mode === 'in_world', 2000, 5, 'game:context in_world');
    expect(server.context.mode).toBe('in_world');

    // 3. Shader/RP reload still executes live in_world
    const reloadMsgPromise = waitForMessage(ws);
    server.triggerAssetReload('shader');
    const reloadMsg = JSON.parse(String(await reloadMsgPromise));
    expect(reloadMsg.type).toBe('assets:reload');
    expect(reloadMsg.assetType).toBe('shader');

    // 4. Mod action in_world gets staged instead of applied immediately
    const stagedMsgPromise = waitForMessage(ws);
    const stagedRes = server.dispatchModAction({
      action: 'install',
      target: 'lithium.jar',
      reason: 'In-world session active',
    });
    expect(stagedRes.appliedImmediately).toBe(false);
    const stagedMsg = JSON.parse(String(await stagedMsgPromise));
    expect(stagedMsg.type).toBe('hotswap:staged');
    expect(stagedMsg.action.target).toBe('lithium.jar');
    expect(server.getStagedQueue()).toHaveLength(1);

    // 5. Return to homescreen -> stagedQueue automatically flushes via hotswap:apply
    const flushMsgPromise = waitForMessage(ws);
    ws.send(JSON.stringify({ type: 'game:context', mode: 'homescreen' }));
    const flushMsg = JSON.parse(String(await flushMsgPromise));
    expect(flushMsg.type).toBe('hotswap:apply');
    expect(flushMsg.action.target).toBe('lithium.jar');
    expect(server.getStagedQueue()).toHaveLength(0);
  });

  it('syncs pauseOnOpen config, overlay:close command, targetPaths, and hotswap results', async () => {
    const { server, info } = await createTestBridge();

    const ws = new TestWebSocketClient(`ws://${info.host}:${info.port}/?token=${info.token}`);
    sockets.push(ws);
    const authPromise = waitForMessage(ws);
    await waitForOpen(ws);
    const authOk = JSON.parse(String(await authPromise));
    expect(authOk.type).toBe('auth:ok');
    expect(authOk.pauseOnOpen).toBe(true);

    const cfgPromise = waitForMessage(ws);
    server.setPauseOnOpen(false);
    const cfgMsg = JSON.parse(String(await cfgPromise));
    expect(cfgMsg).toEqual({
      type: 'overlay:config',
      pauseOnOpen: false,
      keybind: { key: 'Tab', shift: true, ctrl: false, alt: false },
    });
    expect(server.isPauseOnOpen).toBe(false);

    const closePromise = waitForMessage(ws);
    server.requestCloseOverlay();
    const closeMsg = JSON.parse(String(await closePromise));
    expect(closeMsg).toEqual({ type: 'overlay:close' });

    const applyPromise = waitForMessage(ws);
    server.dispatchModAction({
      action: 'install',
      target: 'zoomify.jar',
      targetPaths: ['C:\\mods\\fabric-api.jar', 'C:\\mods\\zoomify.jar'],
      enable: true,
      reason: 'Installed from overlay',
    });
    const applyMsg = JSON.parse(String(await applyPromise));
    expect(applyMsg.action.targetPaths).toEqual([
      'C:\\mods\\fabric-api.jar',
      'C:\\mods\\zoomify.jar',
    ]);

    const resultRecorded = new Promise<any>((resolve) => {
      server.once('hotswap-result', resolve);
    });
    ws.send(
      JSON.stringify({
        type: 'hotswap:result',
        actionId: applyMsg.action.id,
        target: 'zoomify.jar',
        success: true,
        requiresRestart: false,
        loadedModIds: ['zoomify'],
      })
    );
    const recorded = await resultRecorded;
    expect(recorded.loadedModIds).toEqual(['zoomify']);
    expect(recorded.requiresRestart).toBe(false);
    expect(server.getRecentHotswapResults()).toHaveLength(1);

    const telemetryUpdated = new Promise<any>((resolve) => {
      server.once('telemetry', resolve);
    });
    ws.send(JSON.stringify({ type: 'overlay:telemetry', fps: 144, screenWidth: 1920, screenHeight: 1080 }));
    const tel = await telemetryUpdated;
    expect(tel.fps).toBe(144);
    expect(tel.screenWidth).toBe(1920);
    expect(tel.screenHeight).toBe(1080);

    server.setOverlayScale(1.15);
    expect(server.currentOverlayScale).toBe(1.15);

    const relaunchPromise = waitForMessage(ws);
    expect(server.requestMinecraftRelaunch()).toBe(true);
    const relaunchMsg = JSON.parse(String(await relaunchPromise));
    expect(relaunchMsg).toEqual({ type: 'minecraft:relaunch' });

    const radialCfgPromise = waitForMessage(ws);
    server.setRadialKeybind(
      { key: 'R', shift: false, ctrl: false, alt: true },
      ['save-replay', 'record-toggle', 'screenshot', 'privacy-toggle', 'mute-svc', 'perf-toggle', 'reload-shaders', 'open-apps']
    );
    const radialCfgMsg = JSON.parse(String(await radialCfgPromise));
    expect(radialCfgMsg.type).toBe('overlay:radial-config');
    expect(radialCfgMsg.keybind.key).toBe('R');
    expect(radialCfgMsg.slots[0]).toBe('save-replay');

    const radialActionPromise = new Promise<string>((resolve) => {
      server.once('radial-action', resolve);
    });
    ws.send(JSON.stringify({ type: 'overlay:radial-action', action: 'save-replay' }));
    expect(await radialActionPromise).toBe('save-replay');

    const configSyncPromise = new Promise<any>((resolve) => {
      server.once('config-synced-from-client', resolve);
    });
    ws.send(
      JSON.stringify({
        type: 'overlay:config-sync',
        pauseOnOpen: false,
        keybind: { key: 'RightShift', shift: false, ctrl: false, alt: false },
        radialKeybind: { key: 'Grave', shift: false, ctrl: false, alt: false },
        privacyGuard: {
          enabled: true,
          censorCoords: false,
          censorServerIp: true,
          censorWorldName: false,
          censorChatAndPlayers: false,
        },
      })
    );
    const syncedCfg = await configSyncPromise;
    expect(syncedCfg.keybind.key).toBe('RightShift');
    expect(syncedCfg.radialKeybind.key).toBe('Grave');
    expect(syncedCfg.privacyGuard).toMatchObject({
      enabled: true,
      autoOnRecord: false,
      streamerMode: false,
      censorCoords: false,
      censorServerIp: true,
      censorWorldName: false,
      censorChatAndPlayers: false,
    });
  });
});
