import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { waitForCondition } from "./helpers/waitFor.js";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import type net from "node:net";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";

import {
  computeWaypointDistanceAndArrow,
  deleteWaypointAtomic,
  discoverXaeroWaypointFiles,
  exportWaypointsToXaeroAtomic,
  filterWaypointsByScope,
  importXaeroWaypoints,
  loadWaypoints,
  matchXaeroGroupForScope,
  normalizeWaypointDimension,
  parseXaeroWaypointsText,
  serializeXaeroWaypointLine,
  upsertWaypointAtomic,
} from "../src/desktop/overlay/waypointService.js";
import {
  normalizeChatHistoryConfig,
  normalizeDesktopSettings,
  normalizeWaypointHudConfig,
} from "../src/desktop/main/desktopSettings.js";
import { OverlayBridgeServer } from "../src/desktop/overlay/bridgeServer.js";

function sendMaskedText(socket: net.Socket, text: string): void {
  const payload = Buffer.from(text, "utf8");
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  if (payload.length < 126) {
    header = Buffer.from([0x81, 0x80 | payload.length]);
  } else {
    header = Buffer.from([0x81, 0x80 | 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
  }
  const masked = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
  socket.write(Buffer.concat([header, mask, masked]));
}

async function connectWsClient(port: number): Promise<net.Socket> {
  return await new Promise<net.Socket>((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port,
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
        "Sec-WebSocket-Version": "13",
      },
    });
    req.on("upgrade", (_res, socket) => resolve(socket));
    req.on("error", reject);
    req.end();
  });
}

describe("Fase 4 World Hub, Waypoints, Xaero Compat & Diagnostics", () => {
  let tempRoot = "";

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "lm-phase4-"));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  describe("4.3 Waypoints Atomic Store, Compass Math & Xaero 2-Way Sync", () => {
    it("persists waypoints atomically via upsert/delete and normalizes dimensions", async () => {
      expect(normalizeWaypointDimension("minecraft:the_nether")).toBe("the_nether");
      expect(normalizeWaypointDimension("dim%-1")).toBe("the_nether");
      expect(normalizeWaypointDimension("dim%1")).toBe("the_end");
      expect(normalizeWaypointDimension("minecraft:overworld")).toBe("overworld");

      const first = await upsertWaypointAtomic(
        {
          name: "Main Base",
          x: 120.4,
          y: 68,
          z: -340.6,
          dimension: "overworld",
          color: "#10B981",
          isDeath: false,
        },
        tempRoot,
      );
      expect(first.waypoints).toHaveLength(1);
      expect(first.saved.x).toBe(120);
      expect(first.saved.z).toBe(-341);

      const second = await upsertWaypointAtomic(
        {
          name: "Death (12:00)",
          x: -50,
          y: 32,
          z: 80,
          dimension: "the_nether",
          color: "#EF4444",
          isDeath: true,
        },
        tempRoot,
      );
      expect(second.waypoints).toHaveLength(2);

      const reloaded = await loadWaypoints(tempRoot);
      expect(reloaded).toHaveLength(2);
      expect(reloaded[0].isDeath).toBe(true);

      const afterDelete = await deleteWaypointAtomic(first.saved.id, tempRoot);
      expect(afterDelete).toHaveLength(1);
      expect(afterDelete[0].id).toBe(second.saved.id);
    });

    it("parses, imports, and atomically exports Xaero's Minimap/World Map .txt waypoints", async () => {
      const sampleTxt = [
        "#",
        "#waypoint:name:initials:x:y:z:color:disabled:type:set:rotate_on_tp:tp_yaw:visibility_type:destination",
        "#",
        "waypoint:Village Home:VH:250:71:-120:10:false:0:gui.xaero_default:false:0:0:false",
        "waypoint:Death Point:DP:-18:64:42:12:false:1:gui.xaero_default:false:0:0:false",
      ].join("\n");

      const parsed = parseXaeroWaypointsText(sampleTxt, "overworld", "Multiplayer_smp.example.net");
      expect(parsed).toHaveLength(2);
      expect(parsed[0].name).toBe("Village Home");
      expect(parsed[0].x).toBe(250);
      expect(parsed[0].isDeath).toBe(false);
      expect(parsed[1].isDeath).toBe(true);

      const xaeroDimDir = path.join(tempRoot, "xaero", "minimap", "Singleplayer_Test", "dim%0");
      const otherServerDir = path.join(tempRoot, "xaero", "minimap", "Multiplayer_other.smp.net", "dim%0");
      await mkdir(xaeroDimDir, { recursive: true });
      await mkdir(otherServerDir, { recursive: true });
      await writeFile(path.join(xaeroDimDir, "mw$default_1.txt"), sampleTxt, "utf8");
      await writeFile(
        path.join(otherServerDir, "mw$lobby.txt"),
        "waypoint:Lobby Spawn:LS:0:64:0:6:false:0:gui.xaero_default:false:0:0:false\n",
        "utf8",
      );

      const discovered = await discoverXaeroWaypointFiles(tempRoot);
      expect(discovered.detected).toBe(true);
      expect(discovered.worldGroups).toHaveLength(2);
      expect(matchXaeroGroupForScope(discovered.worldGroups, "sp:singleplayer_test", "Singleplayer_Test")?.worldDirName).toBe(
        "Singleplayer_Test",
      );

      // Scoped import must ONLY import Singleplayer_Test and NEVER leak Multiplayer_other.smp.net
      const imported = await importXaeroWaypoints(tempRoot, {
        worldKey: "sp:singleplayer_test",
        xaeroWorldDir: "Singleplayer_Test",
      });
      expect(imported.xaeroDetected).toBe(true);
      expect(imported.importedCount).toBe(2);
      expect(filterWaypointsByScope(imported.waypoints, "sp:singleplayer_test")).toHaveLength(2);
      expect(filterWaypointsByScope(imported.waypoints, "mp:other.smp.net")).toHaveLength(0);

      // Re-importing same worldKey should deduplicate cleanly
      const importedAgain = await importXaeroWaypoints(tempRoot, {
        worldKey: "sp:singleplayer_test",
        xaeroWorldDir: "Singleplayer_Test",
      });
      expect(importedAgain.importedCount).toBe(0);

      // Round-trip export scoped strictly to active world
      const scopedWps = filterWaypointsByScope(imported.waypoints, "sp:singleplayer_test");
      const exported = await exportWaypointsToXaeroAtomic(tempRoot, scopedWps, "Singleplayer_Test", "mw$default_1.txt");
      expect(exported.exportedCount).toBe(2);
      const outContent = await readFile(path.join(exported.targetDir, "dim%0", "mw$default_1.txt"), "utf8");
      expect(outContent).toContain("waypoint:Village Home:VI:250:71:-120:");
      expect(serializeXaeroWaypointLine(parsed[1])).toContain(":false:1:gui.xaero_default:");
    });

    it("computes accurate horizontal distance and 8-way compass arrows for Minecraft yaw", () => {
      // Facing South (yaw=0 -> +Z): target at (0, 64, 100) is straight ahead
      const ahead = computeWaypointDistanceAndArrow(0, 64, 0, 0, 0, 64, 100);
      expect(ahead.distance2d).toBe(100);
      expect(ahead.arrow).toBe("↑");

      // Facing South (yaw=0): West (-X) is to the player's right
      const right = computeWaypointDistanceAndArrow(0, 64, 0, 0, -50, 64, 0);
      expect(right.distance2d).toBe(50);
      expect(right.arrow).toBe("→");

      // Facing South (yaw=0): East (+X) is to the player's left
      const left = computeWaypointDistanceAndArrow(0, 64, 0, 0, 50, 64, 0);
      expect(left.arrow).toBe("←");

      // Facing South (yaw=0): North (-Z) is behind
      const behind = computeWaypointDistanceAndArrow(0, 64, 0, 0, 0, 64, -80);
      expect(behind.arrow).toBe("↓");
    });
  });

  describe("4.1-4.4 Settings Normalizers & WebSocket Bridge Round-Trip", () => {
    it("normalizes waypointHud and chatHistory settings cleanly", () => {
      const defaults = normalizeDesktopSettings(null);
      expect(defaults.waypointHud).toEqual({
        pinned: false,
        position: "top-right",
        compact: true,
        autoDeathPin: true,
        activeWaypointId: "",
      });
      expect(defaults.chatHistory).toEqual({
        mentionAlertEnabled: true,
        mentionKeywords: [],
      });

      expect(
        normalizeWaypointHudConfig({
          pinned: true,
          position: "bottom-left",
          compact: false,
          autoDeathPin: false,
          activeWaypointId: "wp-123",
        }),
      ).toEqual({
        pinned: true,
        position: "bottom-left",
        compact: false,
        autoDeathPin: false,
        activeWaypointId: "wp-123",
      });

      expect(
        normalizeChatHistoryConfig({
          mentionAlertEnabled: false,
          mentionKeywords: ["admin", "  ", "boss"],
        }),
      ).toEqual({
        mentionAlertEnabled: false,
        mentionKeywords: ["admin", "boss"],
      });
    });

    it("handles server:info, chat:history, chat:message, world:player-death, waypoint sync, and diagnostics over WS", async () => {
      const server = new OverlayBridgeServer({
        bridgeInfoPath: path.join(tempRoot, "overlay-bridge-p4.json"),
      });
      const info = await server.start();
      const socket = await connectWsClient(info.port);
      const receivedByMod: any[] = [];
      const deathEvents: any[] = [];
      const liveChatEvents: any[] = [];
      server.on("player-death", (ev) => deathEvents.push(ev));
      server.on("chat-message", (entry) => liveChatEvents.push(entry));

      try {
        let rxBuf = Buffer.alloc(0);
        await new Promise<void>((resolve) => {
          socket.on("data", (chunk: Buffer) => {
            rxBuf = Buffer.concat([rxBuf, chunk]);
            while (rxBuf.length >= 2) {
              let len = rxBuf[1] & 0x7f;
              let off = 2;
              if (len === 126) {
                if (rxBuf.length < 4) break;
                len = rxBuf.readUInt16BE(2);
                off = 4;
              }
              if (rxBuf.length < off + len) break;
              const body = rxBuf.subarray(off, off + len).toString("utf8");
              rxBuf = rxBuf.subarray(off + len);
              const msg = JSON.parse(body);
              receivedByMod.push(msg);
              if (msg.type === "auth:ok") {
                resolve();
              } else if (msg.type === "server:info-request") {
                sendMaskedText(
                  socket,
                  JSON.stringify({
                    type: "server:info",
                    requestId: msg.requestId,
                    info: {
                      inWorld: true,
                      isSingleplayer: false,
                      name: "Nordic SMP",
                      ip: "play.nordicsmp.net",
                      motd: "Welcome!",
                      version: "26.3",
                      serverBrand: "Paper",
                      pingMs: 32,
                      estimatedTps: 19.9,
                      playerCount: 1,
                      players: [{ name: "Alex", uuid: "u-1", pingMs: 28, gameMode: "survival" }],
                    },
                  }),
                );
              } else if (msg.type === "chat:history-request") {
                sendMaskedText(
                  socket,
                  JSON.stringify({
                    type: "chat:history-list",
                    requestId: msg.requestId,
                    activeWorldKey: "mp:play.nordicsmp.net",
                    activeWorldLabel: "Nordic SMP",
                    selectedWorldKey: msg.worldKey || "mp:play.nordicsmp.net",
                    availableWorlds: [{ worldKey: "mp:play.nordicsmp.net", worldLabel: "Nordic SMP", count: 1 }],
                    entries: [
                      {
                        id: "c1",
                        timestampMs: Date.now(),
                        text: "<Alex> Hey Steve!",
                        sender: "Alex",
                        category: "player",
                        mentioned: true,
                        worldKey: "mp:play.nordicsmp.net",
                      },
                    ],
                  }),
                );
              } else if (msg.type === "diagnostics:scan-request") {
                sendMaskedText(
                  socket,
                  JSON.stringify({
                    type: "diagnostics:scan-result",
                    requestId: msg.requestId,
                    result: {
                      inWorld: true,
                      fps: 118,
                      estimatedTps: 20.0,
                      memoryUsedMb: 1200,
                      memoryMaxMb: 4096,
                      memoryPercent: 29,
                      loadedChunksScanned: 81,
                      totalEntities: 142,
                      totalBlockEntities: 64,
                      topEntities: [{ type: "villager", count: 40 }],
                      topEntityChunks: [
                        { chunkX: 2, chunkZ: -3, blockX: 40, blockZ: -40, count: 35, distanceBlocks: 24, topType: "villager" },
                      ],
                      topBlockEntities: [{ type: "hopper", count: 22 }],
                      topBlockEntityChunks: [],
                      spark: { installed: true, apiAvailable: true, tps10s: 20.0, msptMean: 12.4 },
                    },
                  }),
                );
              }
            }
          });
          sendMaskedText(
            socket,
            JSON.stringify({ type: "auth", token: info.token, mcVersion: "26.3", loader: "fabric" }),
          );
        });

        const srvInfo = await server.sendRequest<any>(
          (requestId) => ({ type: "server:info-request", requestId }),
          2500,
        );
        expect(srvInfo.name).toBe("Nordic SMP");
        expect(srvInfo.serverBrand).toBe("Paper");
        expect(srvInfo.players).toHaveLength(1);

        const chatHist = await server.sendRequest<any>(
          (requestId) => ({ type: "chat:history-request", requestId, worldKey: "mp:play.nordicsmp.net" }),
          2500,
        );
        expect(chatHist.selectedWorldKey).toBe("mp:play.nordicsmp.net");
        expect(chatHist.entries).toHaveLength(1);
        expect(chatHist.entries[0].mentioned).toBe(true);

        const diag = await server.sendRequest<any>(
          (requestId) => ({ type: "diagnostics:scan-request", requestId }),
          2500,
        );
        expect(diag.totalEntities).toBe(142);
        expect(diag.spark.installed).toBe(true);
        expect(diag.topEntityChunks[0].topType).toBe("villager");

        // Push Waypoint HUD config & active target
        server.setWaypointHudConfig({
          pinned: true,
          position: "top-right",
          compact: false,
          autoDeathPin: true,
          activeWaypointId: "wp-base",
        });
        server.pushActiveWaypointTarget({
          active: true,
          id: "wp-base",
          name: "Base",
          x: 100,
          y: 64,
          z: -200,
          dimension: "overworld",
          color: "#10B981",
        });

        // Client sends live chat mention & death event
        sendMaskedText(
          socket,
          JSON.stringify({
            type: "chat:message",
            entry: {
              id: "c2",
              timestampMs: Date.now(),
              text: "<Bob> ping Steve",
              sender: "Bob",
              category: "player",
              mentioned: true,
            },
          }),
        );
        sendMaskedText(
          socket,
          JSON.stringify({
            type: "world:player-death",
            x: 12,
            y: 63,
            z: -44,
            dimension: "overworld",
            worldName: "Survival",
          }),
        );

        await waitForCondition(
          () =>
            receivedByMod.some((m) => m.type === "overlay:waypoint-hud-config" && m.config?.pinned === true) &&
            receivedByMod.some((m) => m.type === "waypoint:active-sync" && m.target?.name === "Base") &&
            liveChatEvents.length >= 1 &&
            deathEvents.length >= 1,
          2000,
          5,
          "phase 4 waypoint/chat/death sync",
        );

        expect(receivedByMod.some((m) => m.type === "overlay:waypoint-hud-config" && m.config?.pinned === true)).toBe(true);
        expect(receivedByMod.some((m) => m.type === "waypoint:active-sync" && m.target?.name === "Base")).toBe(true);
        expect(liveChatEvents).toHaveLength(1);
        expect(liveChatEvents[0].sender).toBe("Bob");
        expect(deathEvents).toHaveLength(1);
        expect(deathEvents[0]).toMatchObject({ x: 12, y: 63, z: -44, dimension: "overworld" });
      } finally {
        socket.destroy();
        await server.stop();
      }
    });
  });
});
