import { afterEach, describe, expect, it, vi } from "vitest";
import { waitForCondition } from "../helpers/waitFor.js";
import crypto from "node:crypto";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: { fromWebContents: vi.fn(() => null) },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  shell: { openPath: vi.fn(), openExternal: vi.fn(), showItemInFolder: vi.fn() },
  clipboard: { writeImage: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
  desktopCapturer: { getSources: vi.fn(async () => []) },
  screen: {
    getPrimaryDisplay: vi.fn(() => ({
      scaleFactor: 1,
      bounds: { x: 0, y: 0, width: 1280, height: 720 },
    })),
  },
}));

import {
  clearFlashbackReplayCache,
  deleteFlashbackReplay,
  listFlashbackReplays,
  resolveFlashbackReplaysDir,
  resolveSafeReplayPath,
} from "../../src/desktop/overlay/flashbackService.js";
import { normalizeCompatSettings } from "../../src/desktop/main/desktopSettings.js";
import { OverlayBridgeServer } from "../../src/desktop/overlay/bridgeServer.js";
import { isFlashbackModeActive } from "../../src/desktop/renderer/src/overlay/compatResolver.js";

const tempDirs: string[] = [];

afterEach(async () => {
  clearFlashbackReplayCache();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
});

function buildZip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const compressed = zlib.deflateRawSync(entry.data);
    const crc = zlib.crc32(entry.data) >>> 0;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(entry.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(local, compressed);
    cdParts.push(cd);
    offset += local.length + compressed.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function encodeClientWsText(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  if (payload.length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = 0x80 | payload.length;
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  }
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, mask, masked]);
}

async function connectTestWsClient(port: number): Promise<{
  socket: net.Socket;
  sendJson: (obj: Record<string, unknown>) => void;
  received: Array<Record<string, unknown>>;
  close: () => Promise<void>;
}> {
  const key = crypto.randomBytes(16).toString("base64");
  const socket = net.createConnection({ host: "127.0.0.1", port });
  const received: Array<Record<string, unknown>> = [];
  let buf: Buffer = Buffer.alloc(0);

  const parseServerFrames = () => {
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f;
      let len = buf[1] & 0x7f;
      let headerLen = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        headerLen = 4;
      } else if (len === 127) {
        return;
      }
      if (buf.length < headerLen + len) return;
      const payload = buf.subarray(headerLen, headerLen + len);
      buf = buf.subarray(headerLen + len);
      if (opcode === 0x1) {
        try {
          received.push(JSON.parse(payload.toString("utf8")));
        } catch {}
      }
    }
  };

  await new Promise<void>((resolve, reject) => {
    let raw = "";
    const onData = (chunk: Buffer) => {
      raw += chunk.toString("utf8");
      const sep = raw.indexOf("\r\n\r\n");
      if (sep >= 0) {
        socket.off("data", onData);
        const leftover = raw.slice(sep + 4);
        if (leftover) {
          buf = Buffer.from(leftover, "utf8");
          parseServerFrames();
        }
        socket.on("data", (c: Buffer) => {
          buf = Buffer.concat([buf, c]);
          parseServerFrames();
        });
        resolve();
      }
    };
    socket.on("data", onData);
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.write(
        `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
  });

  return {
    socket,
    received,
    sendJson: (obj) => socket.write(encodeClientWsText(JSON.stringify(obj))),
    close: async () => {
      await new Promise<void>((resolve) => {
        if (socket.destroyed) return resolve();
        socket.once("close", () => resolve());
        socket.resetAndDestroy();
      });
    },
  };
}

const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

describe("Flashback desktop backend support", () => {
  it("resolves replays directory with reportedReplayFolder priority and fallback", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lm-fb-dir-"));
    tempDirs.push(dir);
    const customReplays = path.join(dir, "custom-replays");
    await mkdir(customReplays, { recursive: true });

    expect(resolveFlashbackReplaysDir(dir, customReplays)).toBe(path.resolve(customReplays));
    expect(resolveFlashbackReplaysDir(dir, path.join(dir, "new-child"))).toBe(
      path.resolve(path.join(dir, "new-child")),
    );
    expect(
      resolveFlashbackReplaysDir(dir, path.join(dir, "missing-parent", "missing-child")),
    ).toBe(path.join(path.resolve(dir), "flashback", "replays"));
    expect(resolveFlashbackReplaysDir("", "")).toBeNull();
  });

  it("scans replay zips, parses metadata/icon, and hits LRU cache", async () => {
    const replaysDir = await mkdtemp(path.join(os.tmpdir(), "lm-fb-replays-"));
    tempDirs.push(replaysDir);

    const metadata = {
      uuid: "1234-5678",
      name: "Boss Fight",
      world_name: "Survival SMP",
      version_string: "1.21.1 Fabric",
      total_ticks: 1200,
      markers: [{ tick: 100 }, { tick: 500 }],
      chunk_count: 42,
    };
    const zipBuf = buildZip([
      { name: "metadata.json", data: Buffer.from(JSON.stringify(metadata), "utf8") },
      { name: "icon.png", data: TINY_PNG },
    ]);
    await writeFile(path.join(replaysDir, "boss.zip"), zipBuf);
    await writeFile(path.join(replaysDir, "corrupt.zip"), Buffer.from("not a zip"));
    await writeFile(path.join(replaysDir, "ignore.txt"), Buffer.from("text"));
    await mkdir(path.join(replaysDir, "subdir.zip"), { recursive: true });

    const first = await listFlashbackReplays(replaysDir);
    expect(first).toHaveLength(2);

    const boss = first.find((r) => r.fileName === "boss.zip")!;
    expect(boss).toBeDefined();
    expect(boss.uuid).toBe("1234-5678");
    expect(boss.name).toBe("Boss Fight");
    expect(boss.worldName).toBe("Survival SMP");
    expect(boss.versionString).toBe("1.21.1 Fabric");
    expect(boss.totalTicks).toBe(1200);
    expect(boss.durationSec).toBe(60);
    expect(boss.markerCount).toBe(2);
    expect(boss.chunkCount).toBe(42);
    expect(boss.iconDataUrl).toBe(`data:image/png;base64,${TINY_PNG.toString("base64")}`);

    const corrupt = first.find((r) => r.fileName === "corrupt.zip")!;
    expect(corrupt).toBeDefined();
    expect(corrupt.name).toBe("corrupt");
    expect(corrupt.iconDataUrl).toBeNull();

    const second = await listFlashbackReplays(replaysDir);
    const bossCached = second.find((r) => r.fileName === "boss.zip")!;
    expect(bossCached).toBe(boss);
  });

  it("rejects traversal paths and safely deletes valid replay files", async () => {
    const replaysDir = await mkdtemp(path.join(os.tmpdir(), "lm-fb-del-"));
    tempDirs.push(replaysDir);

    const validFile = path.join(replaysDir, "keep.zip");
    await writeFile(validFile, Buffer.from("dummy"));

    for (const bad of [
      "../escape.zip",
      "../evil.zip",
      "..\\escape.zip",
      "a/b.zip",
      "sub/replay.zip",
      "sub\\replay.zip",
      "foo:bar.zip",
      "bad\0.zip",
      "not-a-zip.txt",
      "",
    ]) {
      expect(resolveSafeReplayPath(replaysDir, bad)).toBeNull();
      const res = await deleteFlashbackReplay(replaysDir, bad);
      expect(res.success).toBe(false);
    }

    expect(resolveSafeReplayPath(replaysDir, "clip..1.zip")).toBe(
      path.resolve(replaysDir, "clip..1.zip"),
    );
    expect(resolveSafeReplayPath(replaysDir, "keep.zip")).toBe(path.resolve(validFile));
    const ok = await deleteFlashbackReplay(replaysDir, "keep.zip");
    expect(ok.success).toBe(true);
    expect(existsSync(validFile)).toBe(false);
  });

  it("preserves flashback compat override in normalizeCompatSettings", () => {
    const normalized = normalizeCompatSettings({
      autoDisableMissingCompat: true,
      showInactiveCompatModules: false,
      moduleOverrides: { flashback: "disabled", bogus: "enabled" },
    });
    expect(normalized.moduleOverrides.flashback).toBe("disabled");
    expect((normalized.moduleOverrides as Record<string, unknown>).bogus).toBeUndefined();
  });

  it("counts object-form markers in metadata.json", async () => {
    const replaysDir = await mkdtemp(path.join(os.tmpdir(), "lm-fb-markers-"));
    tempDirs.push(replaysDir);

    const metadata = {
      name: "Marker Object Test",
      total_ticks: 400,
      markers: {
        "120": { colour: 0xff0000, description: "First" },
        "360": { colour: 0x00ff00, description: "Second" },
      },
    };
    const zipBuf = buildZip([
      { name: "metadata.json", data: Buffer.from(JSON.stringify(metadata), "utf8") },
    ]);
    await writeFile(path.join(replaysDir, "obj-markers.zip"), zipBuf);

    const entries = await listFlashbackReplays(replaysDir);
    expect(entries).toHaveLength(1);
    expect(entries[0].markerCount).toBe(2);
  });

  it("resolves isFlashbackModeActive based on capability and override", () => {
    const baseCaps = {
      modMenu: false,
      iris: false,
      oculus: false,
      optifine: false,
      litematica: false,
      simpleVoiceChat: false,
      melody: false,
      xaeroMinimap: false,
      xaeroWorldMap: false,
      controlling: false,
      searchables: false,
      spark: false,
      flashback: true,
    };
    const autoSettings = normalizeCompatSettings({
      autoDisableMissingCompat: true,
      showInactiveCompatModules: false,
      moduleOverrides: { flashback: "auto" },
    });
    const disabledSettings = normalizeCompatSettings({
      autoDisableMissingCompat: true,
      showInactiveCompatModules: false,
      moduleOverrides: { flashback: "disabled" },
    });

    expect(isFlashbackModeActive(baseCaps, autoSettings)).toBe(true);
    expect(isFlashbackModeActive({ ...baseCaps, flashback: false }, autoSettings)).toBe(false);
    expect(isFlashbackModeActive(baseCaps, disabledSettings)).toBe(false);
  });

  it("tracks Flashback capabilities/state on OverlayBridgeServer and resets on disconnect", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lm-fb-bridge-"));
    tempDirs.push(dir);
    const token = "fb-test-token";
    const bridge = new OverlayBridgeServer({
      port: 0,
      bridgeInfoPath: path.join(dir, "bridge.json"),
      token,
    });
    const info = await bridge.start();
    const states: boolean[] = [];
    bridge.on("flashback-state", (s) => states.push(s.installed));

    const disconnected = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 3000);
      bridge.once("disconnect", () => {
        clearTimeout(timer);
        resolve();
      });
    });

    const client = await connectTestWsClient(info.port);
    try {
      client.sendJson({ type: "auth", token, protocolVersion: 1 });
      await waitForCondition(
        () => client.received.some((m) => m.type === "auth:ok"),
        2000,
        5,
        "auth:ok",
      );

      client.sendJson({
        type: "compat:capabilities",
        capabilities: {
          modMenu: false,
          iris: false,
          oculus: false,
          optifine: false,
          litematica: false,
          simpleVoiceChat: false,
          melody: false,
          xaeroMinimap: false,
          xaeroWorldMap: false,
          controlling: false,
          searchables: false,
          spark: false,
          flashback: true,
        },
      });
      await waitForCondition(
        () => bridge.currentCompatCapabilities?.flashback === true,
        2000,
        5,
        "compat:capabilities",
      );

      const reqPromise = bridge.sendRequest<any>(
        (requestId) => ({ type: "flashback:state-request", requestId }),
        3000,
      );
      await waitForCondition(
        () => client.received.some((m) => m.type === "flashback:state-request"),
        2000,
        5,
        "flashback:state-request",
      );
      const stateReq = client.received.find((m) => m.type === "flashback:state-request");
      expect(stateReq).toBeDefined();
      client.sendJson({
        type: "flashback:state",
        requestId: stateReq?.requestId,
        state: {
          installed: true,
          mode: "recording",
          inWorld: true,
          recordedTicks: 240,
          chunkCount: 15,
          markerCount: 1,
          markers: [{ tick: 100, colour: 0xff0000, description: "Start" }],
          worldName: "TestWorld",
          replayTick: 0,
          replayTotalTicks: 0,
          replayPaused: false,
          replayTickRate: 20,
          exportProgress: 0,
          exportTotal: 0,
          exportWidth: 0,
          exportHeight: 0,
          replayFolder: dir,
          supportsDistantHorizons: true,
          isBobbyLoaded: false,
          incompatibleMods: [],
          config: {
            automaticallyStart: true,
            automaticallyFinish: false,
            showRecordingToasts: true,
            quicksave: false,
            markDimensionChanges: true,
            recordFirstPerson: false,
            recordVoiceChat: true,
            useSystemFFmpeg: false,
            hasSimpleVoiceChat: false,
          },
        },
      });
      const resolvedState = await reqPromise;
      expect(resolvedState.mode).toBe("recording");

      const actionPromise = bridge.sendRequest<{ success: boolean; error?: string }>(
        (requestId) => ({ type: "flashback:action", requestId, action: "pause" }),
        3000,
      );
      await waitForCondition(
        () => client.received.some((m) => m.type === "flashback:action"),
        2000,
        5,
        "flashback:action",
      );
      const actionReq = client.received.find((m) => m.type === "flashback:action");
      expect(actionReq?.action).toBe("pause");
      client.sendJson({
        type: "flashback:action-result",
        requestId: actionReq?.requestId,
        success: true,
      });
      const actionRes = await actionPromise;
      expect(actionRes.success).toBe(true);

      expect(bridge.currentCompatCapabilities?.flashback).toBe(true);
      expect(bridge.currentFlashbackState.installed).toBe(true);
      expect(bridge.currentFlashbackState.mode).toBe("recording");
      expect(bridge.currentFlashbackState.recordedTicks).toBe(240);
      expect(bridge.currentFlashbackState.markers).toHaveLength(1);
      expect(bridge.currentFlashbackState.config.automaticallyStart).toBe(true);
      expect(states).toContain(true);
    } finally {
      await client.close();
    }

    await disconnected;
    expect(bridge.currentFlashbackState.installed).toBe(false);
    expect(bridge.currentFlashbackState.mode).toBe("idle");
    expect(bridge.currentCompatCapabilities).toBeNull();
    await bridge.stop();
  });
});
