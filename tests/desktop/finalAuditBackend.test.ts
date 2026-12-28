import { afterEach, describe, expect, it, vi } from "vitest";
import { waitForCondition } from "../helpers/waitFor.js";
import crypto from "node:crypto";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { mkdtemp, rm } from "node:fs/promises";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: { fromWebContents: vi.fn(() => null) },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  shell: { openPath: vi.fn(), openExternal: vi.fn(), showItemInFolder: vi.fn() },
  clipboard: { writeImage: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
  desktopCapturer: { getSources: vi.fn(async () => []) },
  screen: { getPrimaryDisplay: vi.fn(() => ({ scaleFactor: 1, bounds: { x: 0, y: 0, width: 1280, height: 720 } })) },
}));

import { isSameModJarDuplicate } from "../../src/desktop/main/ipcHandlers.js";
import { exportWaypointsToXaeroAtomic } from "../../src/desktop/overlay/waypointService.js";
import {
  parseShaderPackOptions,
  saveShaderSettingsAtomic,
} from "../../src/desktop/overlay/shaderSettingsService.js";
import { parseNbtBuffer } from "../../src/desktop/overlay/schematicService.js";
import { readZipBufferEntries } from "../../src/desktop/overlay/zipReader.js";
import { OverlayBridgeServer } from "../../src/desktop/overlay/bridgeServer.js";
import { validateConfigContent } from "../../src/desktop/overlay/modConfigService.js";
import { isSafeMusicPath } from "../../src/desktop/overlay/musicLibraryService.js";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
});

function buildSpoofedZipBomb(entryName: string, actualPayload: Buffer, claimedUncompressedSize: number): Buffer {
  const compressed = zlib.deflateRawSync(actualPayload);
  const nameBuf = Buffer.from(entryName, "utf8");

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(0, 14);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(claimedUncompressedSize, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const cdOffset = localHeader.length + compressed.length;
  const cdHeader = Buffer.alloc(46 + nameBuf.length);
  cdHeader.writeUInt32LE(0x02014b50, 0);
  cdHeader.writeUInt16LE(20, 4);
  cdHeader.writeUInt16LE(20, 6);
  cdHeader.writeUInt16LE(0, 8);
  cdHeader.writeUInt16LE(8, 10);
  cdHeader.writeUInt32LE(0, 16);
  cdHeader.writeUInt32LE(compressed.length, 20);
  cdHeader.writeUInt32LE(claimedUncompressedSize, 24);
  cdHeader.writeUInt16LE(nameBuf.length, 28);
  cdHeader.writeUInt16LE(0, 30);
  cdHeader.writeUInt16LE(0, 32);
  cdHeader.writeUInt32LE(0, 42);
  nameBuf.copy(cdHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([localHeader, compressed, cdHeader, eocd]);
}

function buildNestedNbtCompound(depth: number): Buffer {
  const parts: Buffer[] = [];
  parts.push(Buffer.from([10, 0, 0]));
  for (let i = 0; i < depth; i++) {
    parts.push(Buffer.from([10, 0, 1, 0x61]));
  }
  for (let i = 0; i < depth + 1; i++) {
    parts.push(Buffer.from([0]));
  }
  return Buffer.concat(parts);
}

describe("Final audit backend fixes", () => {
  describe("isSameModJarDuplicate (addon-safe JAR matching)", () => {
    it("matches older versions of the same mod across loaders and version styles", () => {
      expect(isSameModJarDuplicate("sodium-fabric-0.5.11+mc1.20.1.jar", "sodium")).toBe(true);
      expect(isSameModJarDuplicate("sodium-neoforge-0.6.0-beta.2+mc1.21.1.jar", "sodium")).toBe(true);
      expect(isSameModJarDuplicate("sodium-mc1.20.1-0.5.8.jar", "sodium")).toBe(true);
      expect(isSameModJarDuplicate("sodium-fabric-mc1.20.1-0.5.11.jar", "sodium")).toBe(true);
      expect(isSameModJarDuplicate("sodium-0.5.8.jar", "sodium")).toBe(true);
      expect(isSameModJarDuplicate("sodium-v0.5.8.jar", "sodium")).toBe(true);
      expect(isSameModJarDuplicate("create-1.20.1-0.5.1.f.jar", "create")).toBe(true);
      expect(isSameModJarDuplicate("fabric-api-0.92.2+1.20.1.jar", "fabric-api")).toBe(true);
      expect(isSameModJarDuplicate("fabricapi-0.92.2.jar", "fabric-api")).toBe(true);
    });

    it("never matches distinct addon mods or non-jar files", () => {
      expect(isSameModJarDuplicate("sodium-extra-0.5.4+mc1.20.1.jar", "sodium")).toBe(false);
      expect(isSameModJarDuplicate("sodium-extra-fabric-0.5.4.jar", "sodium")).toBe(false);
      expect(isSameModJarDuplicate("sodium-options-api-1.0.0.jar", "sodium")).toBe(false);
      expect(isSameModJarDuplicate("create-steam-n-rails-1.6.4.jar", "create")).toBe(false);
      expect(isSameModJarDuplicate("mod2-1.0.0.jar", "mod")).toBe(false);
      expect(isSameModJarDuplicate("sodium-fabric-0.5.11.zip", "sodium")).toBe(false);
    });
  });

  describe("Path traversal and shader key injection guards", () => {
    it("blocks traversal in Xaero waypoint exports", async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "lm-xaero-sec-"));
      tempDirs.push(dir);
      const wp = [
        {
          id: "w1",
          name: "Base",
          x: 10,
          y: 64,
          z: -20,
          dimension: "overworld" as const,
          color: "#34D399",
          isDeath: false,
          createdAt: new Date().toISOString(),
        },
      ];

      await expect(exportWaypointsToXaeroAtomic(dir, wp, "../escape")).rejects.toThrow();
      await expect(exportWaypointsToXaeroAtomic(dir, wp, "ok", "../../evil.txt")).rejects.toThrow();
      await expect(exportWaypointsToXaeroAtomic(dir, wp, "bad\0name")).rejects.toThrow();
      await expect(exportWaypointsToXaeroAtomic(dir, wp, ".")).rejects.toThrow();
    });

    it("blocks invalid shader pack names and injected option keys", async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "lm-shader-sec-"));
      tempDirs.push(dir);

      await expect(parseShaderPackOptions(dir, ".")).rejects.toThrow();
      await expect(parseShaderPackOptions(dir, "..")).rejects.toThrow();
      await expect(parseShaderPackOptions(dir, "pack\0.zip")).rejects.toThrow();

      await expect(
        saveShaderSettingsAtomic(dir, {
          stack: "iris",
          activePack: "BSL.zip",
          enabled: true,
          packName: "BSL.zip",
          overrides: { "SHADOW_RES\nINJECTED=1": "2048" },
        })
      ).rejects.toThrow(/Invalid shader option key/);
    });

    it("rejects null bytes in music paths and preserves JSON5 string literals", () => {
      expect(isSafeMusicPath("C:\\Music\\song.mp3\0.mp3", ["C:\\Music"])).toBe(false);

      const json5 = `{
        // comment
        label: "hello, world: { foo: 1, }",
        enabled: true,
      }`;
      expect(validateConfigContent("json5", json5).valid).toBe(true);
    });
  });

  describe("ZIP maxOutputLength and NBT depth/bounds guards", () => {
    it("blocks spoofed ZIP deflate entries exceeding maxUncompressedBytes", () => {
      const payload = Buffer.alloc(4096, 0x41);
      const zipBuf = buildSpoofedZipBomb("shaders/shaders.properties", payload, 16);
      const entries = readZipBufferEntries(zipBuf, () => true, { maxUncompressedBytes: 64 });
      expect(entries).toHaveLength(0);
    });

    it("rejects NBT payloads exceeding nesting depth 64 or truncated buffers", async () => {
      const deepNbt = buildNestedNbtCompound(70);
      await expect(parseNbtBuffer(deepNbt)).rejects.toThrow(/depth/i);

      const truncatedNbt = Buffer.from([10, 0, 5, 0x61, 0x62]);
      await expect(parseNbtBuffer(truncatedNbt)).rejects.toThrow(/Unexpected end of NBT buffer/i);
    });
  });

  describe("OverlayBridgeServer pre-auth parity and single disconnect", () => {
    it("sends full auth:ok payload on pre-auth upgrade and emits disconnect only once", async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "lm-bridge-audit-"));
      tempDirs.push(dir);
      const server = new OverlayBridgeServer({
        port: 0,
        bridgeInfoPath: path.join(dir, "bridge.json"),
      });
      const info = await server.start();

      let disconnectCount = 0;
      server.on("disconnect", () => {
        disconnectCount++;
      });

      const receivedJson = await new Promise<any>((resolve, reject) => {
        const sock = net.createConnection({ host: info.host, port: info.port }, () => {
          const wsKey = crypto.randomBytes(16).toString("base64");
          sock.write(
            [
              "GET / HTTP/1.1",
              `Host: ${info.host}:${info.port}`,
              "Upgrade: websocket",
              "Connection: Upgrade",
              `Sec-WebSocket-Key: ${wsKey}`,
              "Sec-WebSocket-Version: 13",
              `x-loadmoder-token: ${info.token}`,
              "",
              "",
            ].join("\r\n")
          );
        });

        let rx = Buffer.alloc(0);
        let handshakeDone = false;
        sock.on("data", (chunk) => {
          rx = Buffer.concat([rx, chunk]);
          if (!handshakeDone) {
            const sep = rx.indexOf("\r\n\r\n");
            if (sep === -1) return;
            handshakeDone = true;
            rx = rx.subarray(sep + 4);
          }
          if (rx.length >= 2) {
            let len = rx[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (rx.length < 4) return;
              len = rx.readUInt16BE(2);
              offset = 4;
            }
            if (rx.length >= offset + len) {
              const msg = JSON.parse(rx.subarray(offset, offset + len).toString("utf8"));
              sock.resetAndDestroy();
              resolve(msg);
            }
          }
        });
        sock.on("error", reject);
      });

      expect(receivedJson.type).toBe("auth:ok");
      expect(receivedJson.voiceHud).toBeDefined();
      expect(receivedJson.musicHud).toBeDefined();
      expect(receivedJson.waypointHud).toBeDefined();
      expect(receivedJson.chatHistory).toBeDefined();
      expect(typeof receivedJson.autoMuteGameMusic).toBe("boolean");
      expect(receivedJson.overlayRenderMode).toBeDefined();
      expect(receivedJson.blurMode).toBeDefined();

      await waitForCondition(() => disconnectCount >= 1, 2000, 5, "single disconnect");
      await new Promise((r) => setTimeout(r, 50));
      expect(disconnectCount).toBe(1);

      await server.stop();
    });
  });
});
