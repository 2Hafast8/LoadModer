import { describe, it, expect, afterEach } from 'vitest';
import path from 'node:path';
import os from 'node:os';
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

function waitForMessage(ws: WebSocket): Promise<string | ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket message')), 4000);
    const onMessage = (ev: MessageEvent) => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('error', onError);
      if (ev.data instanceof Blob) {
        ev.data.arrayBuffer().then(resolve, reject);
      } else {
        resolve(ev.data);
      }
    };
    const onError = () => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('error', onError);
      reject(new Error('WebSocket error'));
    };
    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', onError);
  });
}

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket open')), 4000);
    ws.addEventListener(
      'open',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
    ws.addEventListener(
      'error',
      () => {
        clearTimeout(timer);
        reject(new Error('WebSocket failed to open'));
      },
      { once: true }
    );
  });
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
  const sockets: WebSocket[] = [];

  afterEach(async () => {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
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

    const badWs = new WebSocket(`ws://${info.host}:${info.port}`);
    sockets.push(badWs);
    await waitForOpen(badWs);
    const badRespPromise = waitForMessage(badWs);
    badWs.send(JSON.stringify({ type: 'auth', token: 'wrong-token' }));
    const badResp = JSON.parse(String(await badRespPromise));
    expect(badResp.type).toBe('auth:error');
    expect(server.connectedClientCount).toBe(0);

    const goodWs = new WebSocket(`ws://${info.host}:${info.port}`);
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

    const ws = new WebSocket(`ws://${info.host}:${info.port}/?token=${info.token}`);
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

    const ws = new WebSocket(`ws://${info.host}:${info.port}/?token=${info.token}`);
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
    await new Promise((r) => setTimeout(r, 30));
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

    const ws = new WebSocket(`ws://${info.host}:${info.port}/?token=${info.token}`);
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
  });
});
