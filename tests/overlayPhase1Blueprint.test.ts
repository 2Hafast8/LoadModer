import { describe, it, expect, vi, afterEach } from "vitest";
import http from "node:http";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { mkdtemp, writeFile, readFile, rm, utimes } from "node:fs/promises";
import { existsSync } from "node:fs";

vi.mock("electron", () => ({
  desktopCapturer: {
    getSources: vi.fn().mockResolvedValue([
      {
        id: "window:1:0",
        name: "Minecraft* 1.21.4",
        thumbnail: { toDataURL: () => "data:image/png;base64,AAAA" },
      },
      {
        id: "screen:0:0",
        name: "Entire Screen",
        thumbnail: { toDataURL: () => "data:image/png;base64,BBBB" },
      },
    ]),
  },
}));

import {
  ALL_PANEL_IDS,
  createDefaultWindows,
  migrateLegacyWindowsToNormalized,
  projectNormalizedLayout,
} from "../src/desktop/renderer/src/overlay/layoutEngine.js";
import {
  HUB_PANEL_IDS,
  OVERLAY_HUBS,
  OVERLAY_SUB_MODULES,
  isHubPanelId,
} from "../src/desktop/renderer/src/overlay/moduleRegistry.js";
import { ObsWebSocketClient, computeObsV5Auth } from "../src/desktop/overlay/obsClient.js";
import {
  listScreenshotsInDir,
  resolveScreenshotPathSafe,
  readScreenshotDataUrl,
  deleteScreenshotSafe,
} from "../src/desktop/overlay/screenshotService.js";
import {
  parseTwitchIrcLine,
  extractYoutubeVideoId,
} from "../src/desktop/overlay/streamChatService.js";
import {
  sanitizeRecordingName,
  saveMediaBufferToDisk,
  listCaptureSources,
  clearCaptureSourcesCache,
  startMediaFileStream,
  appendMediaFileChunk,
  finishMediaFileStream,
  abortMediaFileStream,
  getRecorderRuntimeState,
  setRecorderRuntimeState,
  resetRecorderRuntimeState,
} from "../src/desktop/overlay/mediaService.js";
import {
  resolvePreferredRecorderMimeType,
  computeMinecraftCropRect,
} from "../src/desktop/renderer/src/overlay/components/recorderEngine.js";
import { buildTransparentClearFrame } from "../src/desktop/overlay/offscreenWindow.js";
import { desktopCapturer } from "electron";

const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeWsTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

function decodeWsClientFrames(buf: Buffer): { messages: string[]; rest: Buffer } {
  const messages: string[] = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const b0 = buf[offset];
    const b1 = buf[offset + 1];
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let cursor = offset + 2;
    if (len === 126) {
      if (cursor + 2 > buf.length) break;
      len = buf.readUInt16BE(cursor);
      cursor += 2;
    } else if (len === 127) {
      if (cursor + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(cursor));
      cursor += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (cursor + maskLen + len > buf.length) break;
    const mask = masked ? buf.subarray(cursor, cursor + 4) : null;
    cursor += maskLen;
    const payload = Buffer.from(buf.subarray(cursor, cursor + len));
    if (mask) {
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= mask[i & 3];
      }
    }
    if ((b0 & 0x0f) === 0x1) {
      messages.push(payload.toString("utf8"));
    }
    offset = cursor + len;
  }
  return { messages, rest: buf.subarray(offset) };
}

describe("Phase 1 Overlay Blueprint", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  describe("Hybrid Layout Engine & Module Registry", () => {
    it("registers all 5 Hubs and 4 Phase 1 Pop-outs in ALL_PANEL_IDS", () => {
      const expectedPopouts = [
        "popout-recorder",
        "popout-screenshots",
        "popout-stream-chat",
        "popout-perf",
      ] as const;
      expect(HUB_PANEL_IDS).toEqual(["hub-game", "hub-world", "hub-social", "hub-media", "hub-perf"]);
      for (const id of [...HUB_PANEL_IDS, ...expectedPopouts]) {
        expect(ALL_PANEL_IDS).toContain(id);
      }
      expect(isHubPanelId("hub-media")).toBe(true);
      expect(isHubPanelId("mods")).toBe(false);
    });

    it("migrates legacy layout maps cleanly without dropping new hub/popout panel configs", () => {
      const legacy = {
        mods: { open: true, x: 40, y: 50, width: 620, height: 480, zIndex: 12, maximized: false },
      };
      const normalized = migrateLegacyWindowsToNormalized(legacy, 1920, 1080);
      expect(normalized.version).toBe(2);
      const projected = projectNormalizedLayout(normalized, 1920, 1080);
      expect(projected.mods.open).toBe(true);
      expect(projected["hub-media"].open).toBe(false);
      expect(projected["popout-recorder"].width).toBeGreaterThan(300);
      expect(projected["popout-stream-chat"].height).toBeGreaterThan(200);

      const defaults = createDefaultWindows(1280, 720);
      expect(Object.keys(defaults).sort()).toEqual([...ALL_PANEL_IDS].sort());
    });

    it("exposes 5 hubs and 15 sub-modules with searchable keywords", () => {
      expect(Object.keys(OVERLAY_HUBS)).toHaveLength(5);
      const allModules = Object.values(OVERLAY_SUB_MODULES);
      expect(allModules.length).toBeGreaterThanOrEqual(15);
      expect(allModules.some((m) => m.id === "recorder" && m.keywords.includes("obs"))).toBe(true);
      expect(allModules.some((m) => m.id === "screenshots" && m.keywords.includes("f2"))).toBe(true);
      expect(
        allModules.some(
          (m) => m.id === "stream-chat" && m.requiresStreamerMode === true && m.keywords.includes("twitch")
        )
      ).toBe(true);
    });
  });

  describe("OBS WebSocket v5 Client", () => {
    it("computes RFC-compliant OBS v5 SHA-256 authentication hash", () => {
      const auth = computeObsV5Auth("supersecret", "salt123", "challenge456");
      const expectedSecret = crypto.createHash("sha256").update("supersecretsalt123").digest("base64");
      const expectedAuth = crypto
        .createHash("sha256")
        .update(expectedSecret + "challenge456")
        .digest("base64");
      expect(auth).toBe(expectedAuth);
    });

    it("authenticates, fetches scenes, toggles recording, and switches scenes against a mock OBS v5 server", async () => {
      const salt = "test-salt";
      const challenge = "test-challenge";
      const password = "obs-password";
      const expectedAuth = computeObsV5Auth(password, salt, challenge);

      const receivedRequests: string[] = [];
      let currentScene = "Gameplay";
      let recording = false;

      const server = http.createServer();
      const openSockets = new Set<import("node:stream").Duplex>();
      server.on("upgrade", (req, socket) => {
        openSockets.add(socket);
        socket.on("close", () => openSockets.delete(socket));
        const wsKey = req.headers["sec-websocket-key"];
        const accept = crypto
          .createHash("sha1")
          .update(`${wsKey}${WS_MAGIC}`)
          .digest("base64");
        socket.write(
          "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
        );

        socket.write(
          encodeWsTextFrame(
            JSON.stringify({
              op: 0,
              d: {
                obsWebSocketVersion: "5.4.0",
                rpcVersion: 1,
                authentication: { challenge, salt },
              },
            })
          )
        );

        let rx: Buffer = Buffer.alloc(0);
        socket.on("data", (chunk: Buffer) => {
          rx = Buffer.concat([rx, chunk]);
          const parsed = decodeWsClientFrames(rx);
          rx = parsed.rest;
          for (const raw of parsed.messages) {
            const msg = JSON.parse(raw);
            if (msg.op === 1) {
              expect(msg.d.authentication).toBe(expectedAuth);
              socket.write(encodeWsTextFrame(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } })));
            } else if (msg.op === 6) {
              const reqType = msg.d.requestType as string;
              const reqId = msg.d.requestId as string;
              receivedRequests.push(reqType);
              let responseData: Record<string, unknown> = {};
              if (reqType === "GetRecordStatus") {
                responseData = { outputActive: recording, outputPaused: false };
              } else if (reqType === "GetSceneList") {
                responseData = {
                  currentProgramSceneName: currentScene,
                  scenes: [{ sceneName: "Gameplay" }, { sceneName: "Starting Soon" }],
                };
              } else if (reqType === "GetReplayBufferStatus") {
                responseData = { outputActive: true };
              } else if (reqType === "StartRecord") {
                recording = true;
              } else if (reqType === "StopRecord") {
                recording = false;
              } else if (reqType === "SetCurrentProgramScene") {
                currentScene = String(msg.d.requestData?.sceneName ?? currentScene);
              }
              socket.write(
                encodeWsTextFrame(
                  JSON.stringify({
                    op: 7,
                    d: {
                      requestType: reqType,
                      requestId: reqId,
                      requestStatus: { result: true, code: 100 },
                      responseData,
                    },
                  })
                )
              );
            }
          }
        });
      });

      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;

      const client = new ObsWebSocketClient();
      try {
        const status = await client.connect("127.0.0.1", port, password);
        expect(status.connected).toBe(true);
        expect(status.currentScene).toBe("Gameplay");
        expect(status.scenes).toEqual(["Starting Soon", "Gameplay"]);
        expect(status.replayBufferActive).toBe(true);

        await client.startRecord();
        await client.saveReplayBuffer();
        await client.setCurrentScene("Starting Soon");
        await client.stopRecord();

        expect(receivedRequests).toContain("StartRecord");
        expect(receivedRequests).toContain("SaveReplayBuffer");
        expect(receivedRequests).toContain("SetCurrentProgramScene");
        expect(receivedRequests).toContain("StopRecord");
        expect(client.getStatus().currentScene).toBe("Starting Soon");
      } finally {
        client.disconnect();
        for (const s of openSockets) {
          s.destroy();
        }
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });

  describe("Screenshot Service (Safe Path + Filters + CRUD)", () => {
    it("blocks directory traversal and non-image extensions", () => {
      const base = path.resolve(os.tmpdir(), "lm-shots");
      expect(() => resolveScreenshotPathSafe(base, "../secret.png")).toThrow();
      expect(() => resolveScreenshotPathSafe(base, "sub/shot.png")).toThrow();
      expect(() => resolveScreenshotPathSafe(base, "notes.txt")).toThrow();
      expect(resolveScreenshotPathSafe(base, "2026-01-01_12.00.00.png")).toBe(
        path.join(base, "2026-01-01_12.00.00.png")
      );
    });

    it("lists, filters by query & date, reads data URL, and deletes screenshots", async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "lm-shots-"));
      tempDirs.push(dir);

      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const recentPath = path.join(dir, "2026-12-08_nether.png");
      const oldPath = path.join(dir, "2025-01-01_base.png");
      await writeFile(recentPath, pngBytes);
      await writeFile(oldPath, pngBytes);
      await writeFile(path.join(dir, "ignore.txt"), "hello");

      const oldTime = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      await utimes(oldPath, oldTime, oldTime);

      const all = await listScreenshotsInDir(dir);
      expect(all.map((s) => s.fileName)).toEqual(["2026-12-08_nether.png", "2025-01-01_base.png"]);

      const todayOnly = await listScreenshotsInDir(dir, { dateFilter: "today" });
      expect(todayOnly.map((s) => s.fileName)).toEqual(["2026-12-08_nether.png"]);

      const queryMatch = await listScreenshotsInDir(dir, { query: "base" });
      expect(queryMatch.map((s) => s.fileName)).toEqual(["2025-01-01_base.png"]);

      const dataUrl = await readScreenshotDataUrl(dir, "2026-12-08_nether.png");
      expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);

      await deleteScreenshotSafe(dir, "2025-01-01_base.png");
      expect(existsSync(oldPath)).toBe(false);
    });
  });

  describe("Stream Chat Parsers (Twitch IRCv3 & YouTube Video ID)", () => {
    it("parses IRCv3 PRIVMSG with tags, badges, and color", () => {
      const line =
        "@badge-info=;badges=moderator/1,subscriber/12;color=#FF5500;display-name=SteveCraft;id=abc-123 :stevecraft!stevecraft@stevecraft.tmi.twitch.tv PRIVMSG #loadmoder :Halo streamer!";
      const parsed = parseTwitchIrcLine(line);
      expect(parsed).not.toBeNull();
      expect(parsed!.platform).toBe("twitch");
      expect(parsed!.author).toBe("SteveCraft");
      expect(parsed!.color).toBe("#FF5500");
      expect(parsed!.badges).toEqual(["moderator", "subscriber"]);
      expect(parsed!.text).toBe("Halo streamer!");
      expect(parsed!.id).toBe("abc-123");
      expect(parseTwitchIrcLine("PING :tmi.twitch.tv")).toBeNull();
    });

    it("extracts YouTube 11-char video ID from multiple URL formats", () => {
      expect(extractYoutubeVideoId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
      expect(extractYoutubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12")).toBe("dQw4w9WgXcQ");
      expect(extractYoutubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
      expect(extractYoutubeVideoId("https://www.youtube.com/live/dQw4w9WgXcQ?feature=share")).toBe(
        "dQw4w9WgXcQ"
      );
      expect(extractYoutubeVideoId("not-a-valid-id")).toBeNull();
    });
  });

  describe("Media Service (Zero-Capture Cache, Streaming Writer & Hardware-First Codecs)", () => {
    it("uses 0x0 zero-capture thumbnails, prioritizes DXGI screen over window, caches within TTL, and honors forceRefresh", async () => {
      clearCaptureSourcesCache();
      const getSourcesMock = vi.mocked(desktopCapturer.getSources);
      getSourcesMock.mockClear();

      const first = await listCaptureSources();
      expect(first[0]?.type).toBe("screen");
      expect(first[0]?.isPrimaryDisplay).toBe(true);
      expect(first[1]?.isMinecraft).toBe(true);
      expect(first[1]?.name).toContain("Minecraft");
      expect(first[0]?.thumbnailDataUrl).toBe("");
      expect(getSourcesMock).toHaveBeenCalledTimes(1);
      expect(getSourcesMock).toHaveBeenCalledWith({
        types: ["screen", "window"],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: false,
      });

      const second = await listCaptureSources();
      expect(second).toBe(first);
      expect(getSourcesMock).toHaveBeenCalledTimes(1);

      await listCaptureSources({ forceRefresh: true });
      expect(getSourcesMock).toHaveBeenCalledTimes(2);
    });

    it("tracks single-owner recorder runtime state cleanly across idle, recording, and quick-clip modes", () => {
      resetRecorderRuntimeState();
      expect(getRecorderRuntimeState()).toMatchObject({
        mode: "idle",
        recording: false,
        clipping: false,
        elapsedSec: 0,
        clipDurationSec: 0,
      });

      const clipping = setRecorderRuntimeState({
        mode: "clipping",
        elapsedSec: 12,
        clipDurationSec: 30,
        activeSourceId: "screen:0:0",
      });
      expect(clipping.clipping).toBe(true);
      expect(clipping.recording).toBe(false);
      expect(clipping.clipDurationSec).toBe(30);

      const reset = resetRecorderRuntimeState();
      expect(reset.mode).toBe("idle");
      expect(reset.clipping).toBe(false);
      expect(sanitizeRecordingName("clip", "webm")).toMatch(
        /^LoadModer_clip_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.webm$/
      );
    });

    it("streams chunks incrementally to .part and atomically renames on finish or removes on abort", async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "lm-stream-"));
      tempDirs.push(dir);

      const started = await startMediaFileStream({
        kind: "recording",
        format: "webm",
        outputDir: dir,
      });
      await appendMediaFileChunk(started.streamId, new Uint8Array([10, 20, 30]));
      await appendMediaFileChunk(started.streamId, new Uint8Array([40, 50]));
      const finished = await finishMediaFileStream(started.streamId);

      expect(finished.sizeBytes).toBe(5);
      expect(existsSync(finished.filePath)).toBe(true);
      const data = await readFile(finished.filePath);
      expect(Array.from(data)).toEqual([10, 20, 30, 40, 50]);

      const aborted = await startMediaFileStream({
        kind: "replay",
        format: "webm",
        outputDir: dir,
      });
      await appendMediaFileChunk(aborted.streamId, new Uint8Array([1, 2, 3]));
      await abortMediaFileStream(aborted.streamId);
      expect(existsSync(aborted.filePath)).toBe(false);
    });

    it("builds a valid 2x2 transparent LMOV clear frame for Clean Capture defense-in-depth", () => {
      const frame = buildTransparentClearFrame();
      expect(frame.subarray(0, 4).toString("ascii")).toBe("LMOV");
      expect(frame.readUInt32BE(4)).toBe(2);
      expect(frame.readUInt32BE(8)).toBe(2);
      expect(frame.length).toBe(28 + 2 * 2 * 4);
      const rgbaPayload = frame.subarray(28);
      expect(Array.from(rgbaPayload).every((b) => b === 0)).toBe(true);
    });

    it("computes Smart DXGI Auto-Crop rect only for windowed Minecraft and skips fullscreen/borderless", () => {
      // Fullscreen -> skip crop
      expect(
        computeMinecraftCropRect(1920, 1080, { fullscreen: true, x: 0, y: 0, width: 1920, height: 1080 })
      ).toBeNull();
      // Borderless filling >=96% of monitor -> skip crop (0 overhead)
      expect(
        computeMinecraftCropRect(1920, 1080, { fullscreen: false, x: 0, y: 0, width: 1920, height: 1080 })
      ).toBeNull();
      // Windowed Minecraft -> clamped even dimensions
      expect(
        computeMinecraftCropRect(1920, 1080, { fullscreen: false, x: 120, y: 80, width: 1281, height: 721 })
      ).toEqual({ sx: 120, sy: 80, sw: 1280, sh: 720 });
      // Partially off-screen negative origin -> clamped to 0
      expect(
        computeMinecraftCropRect(1920, 1080, { fullscreen: false, x: -30, y: -10, width: 854, height: 480 })
      ).toEqual({ sx: 0, sy: 0, sw: 854, sh: 480 });
    });

    it("prioritizes hardware-friendly H.264 and VP8 before CPU-heavy VP9", () => {
      const allSupported = () => true;
      expect(resolvePreferredRecorderMimeType("webm", allSupported)).toBe("video/webm;codecs=h264,opus");
      expect(resolvePreferredRecorderMimeType("mp4", allSupported)).toBe(
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2"
      );

      const noH264 = (mime: string) => !mime.includes("h264") && !mime.includes("avc1");
      expect(resolvePreferredRecorderMimeType("webm", noH264)).toBe("video/webm;codecs=vp8,opus");
    });

    it("saves video buffers atomically via .part fallback", async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "lm-rec-"));
      tempDirs.push(dir);
      const name = sanitizeRecordingName("replay", "webm");
      expect(name).toMatch(/^LoadModer_replay_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.webm$/);

      const bytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
      const saved = await saveMediaBufferToDisk({
        bytes,
        kind: "replay",
        format: "webm",
        outputDir: dir,
      });
      expect(saved.sizeBytes).toBe(6);
      expect(existsSync(saved.filePath)).toBe(true);
      expect(existsSync(`${saved.filePath}.part`)).toBe(false);
      const content = await readFile(saved.filePath);
      expect(Array.from(content)).toEqual([1, 2, 3, 4, 5, 6]);
    });
  });
});
