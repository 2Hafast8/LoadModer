import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { waitForCondition } from "./helpers/waitFor.js";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import type net from "node:net";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";

import {
  parseLrcSyncedLyrics,
  resolveActiveLyricWindow,
  sanitizeTrackMetadata,
} from "../src/desktop/overlay/lyricsService.js";
import { getCompanionModStatus } from "../src/desktop/main/companionModService.js";
import {
  clearMusicLibraryCache,
  isSafeMusicPath,
  parseLightAudioTitle,
  resolveAudioMimeType,
  scanMusicFolders,
} from "../src/desktop/overlay/musicLibraryService.js";
import {
  buildWasapiAppVolumeScript,
  encodePowerShellBase64,
  extractSmtcAppMatchTokens,
  parseSmtcJsonOutput,
  parseWasapiAppVolumeOutput,
} from "../src/desktop/overlay/windowsSmtcService.js";
import { computeSliderValueFromRatio } from "../src/desktop/renderer/src/overlay/components/RealtimeSlider.js";
import {
  normalizeDesktopSettings,
  normalizeMusicHudConfig,
  normalizeMusicSettings,
  normalizeVoiceHudConfig,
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

describe("Fase 3 Social & Audio Hub Services", () => {
  let tempRoot = "";

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(os.tmpdir(), "lm-phase3-"));
    clearMusicLibraryCache();
  });

  afterEach(async () => {
    clearMusicLibraryCache();
    await rm(tempRoot, { recursive: true, force: true });
  });

  describe("3.3 Music Library Security, Scanning, Windows SMTC & WASAPI Volume", () => {
    it("blocks path traversal and non-audio files in isSafeMusicPath()", async () => {
      const musicDir = path.join(tempRoot, "music");
      const otherDir = path.join(tempRoot, "secret");
      await mkdir(musicDir, { recursive: true });
      await mkdir(otherDir, { recursive: true });

      expect(resolveAudioMimeType("track.flac")).toBe("audio/flac");
      expect(resolveAudioMimeType("track.mp3")).toBe("audio/mpeg");
      expect(resolveAudioMimeType("script.exe")).toBeNull();

      expect(isSafeMusicPath(path.join(musicDir, "song.mp3"), [musicDir])).toBe(true);
      expect(isSafeMusicPath(path.join(musicDir, "..", "secret", "song.mp3"), [musicDir])).toBe(false);
      expect(isSafeMusicPath(path.join(musicDir, "notes.txt"), [musicDir])).toBe(false);
      expect(isSafeMusicPath(path.join(otherDir, "song.mp3"), [musicDir])).toBe(false);
    });

    it("scans local audio folders and parses Artist - Title cleanly without buffering audio", async () => {
      const musicDir = path.join(tempRoot, "library");
      const subDir = path.join(musicDir, "OST");
      await mkdir(subDir, { recursive: true });
      await writeFile(path.join(musicDir, "01. C418 - Sweden.mp3"), Buffer.from("fake-mp3"));
      await writeFile(path.join(subDir, "Lena Raine - Pigstep.flac"), Buffer.from("fake-flac"));
      await writeFile(path.join(subDir, "cover.jpg"), Buffer.from("not-audio"));

      expect(parseLightAudioTitle("01. C418 - Sweden.mp3")).toEqual({
        artist: "C418",
        title: "Sweden",
      });

      const tracks = await scanMusicFolders([musicDir], true);
      expect(tracks).toHaveLength(2);
      expect(tracks.map((t) => t.title)).toEqual(["Pigstep", "Sweden"]);
      expect(tracks.map((t) => t.ext)).toEqual(["flac", "mp3"]);
    });

    it("parses Windows SMTC WinRT JSON outputs, WASAPI per-app volume, and RealtimeSlider math safely", () => {
      const playing = parseSmtcJsonOutput(
        JSON.stringify({
          hasSession: true,
          title: "Wet Hands",
          artist: "C418",
          album: "Minecraft Volume Alpha",
          appId: "Spotify.exe",
          status: "Playing",
          canNext: true,
          canPrevious: true,
          canPlayPause: true,
          positionMs: 42_500,
          durationMs: 185_000,
          lastUpdatedMs: 1700000000000,
        }),
      );
      expect(playing.hasSession).toBe(true);
      expect(playing.playbackStatus).toBe("playing");
      expect(playing.title).toBe("Wet Hands");
      expect(playing.positionMs).toBe(42_500);
      expect(playing.durationMs).toBe(185_000);

      const empty = parseSmtcJsonOutput('{"hasSession":false}');
      expect(empty.hasSession).toBe(false);
      expect(empty.playbackStatus).toBe("stopped");

      const invalid = parseSmtcJsonOutput("not json at all");
      expect(invalid.hasSession).toBe(false);

      const b64 = encodePowerShellBase64('Write-Output "OK"');
      expect(Buffer.from(b64, "base64").toString("utf16le")).toBe('Write-Output "OK"');

      expect(extractSmtcAppMatchTokens("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify")).toContain("spotify");
      expect(extractSmtcAppMatchTokens("308046B0AF4A39CB")).toContain("firefox");
      const psVol = buildWasapiAppVolumeScript({ mode: "set", appTokens: ["spotify"], volume: 0.65, muted: false });
      expect(psVol).toContain("LMWasapiVolume");
      expect(psVol).toContain("$true");
      expect(psVol).toContain("[float]0.650");
      expect(parseWasapiAppVolumeOutput('{"found":true,"volume":0.648,"muted":false,"processName":"spotify"}')).toEqual({
        found: true,
        volume: 0.65,
        muted: false,
        processName: "spotify",
      });
      expect(parseWasapiAppVolumeOutput('{"found":false}')).toEqual({ found: false, volume: 1, muted: false });

      expect(computeSliderValueFromRatio(0.5, 0, 100, 5)).toBe(50);
      expect(computeSliderValueFromRatio(0.333, 0.75, 1.5, 0.05)).toBe(1);
      expect(computeSliderValueFromRatio(1.4, 20, 90, 5)).toBe(90);
      expect(computeSliderValueFromRatio(-0.2, 20, 90, 5)).toBe(20);
    });

    it("sanitizes YouTube/Spotify track names, parses LRC synced lyrics, and resolves active line windows", () => {
      expect(sanitizeTrackMetadata("Rick Astley - Never Gonna Give You Up (Official Music Video) - YouTube", "")).toEqual({
        artist: "Rick Astley",
        title: "Never Gonna Give You Up",
      });

      const lrc = [
        "[00:05.00]First line of song",
        "[00:10.50]Second active lyric",
        "[00:15.250]Third upcoming lyric",
      ].join("\n");
      const parsed = parseLrcSyncedLyrics(lrc);
      expect(parsed).toHaveLength(3);
      expect(parsed[1]).toEqual({ timeMs: 10500, text: "Second active lyric" });

      const lyricObj = {
        found: true,
        trackName: "Test",
        artistName: "Artist",
        instrumental: false,
        syncedLines: parsed,
        plainLines: [],
        source: "lrclib" as const,
      };
      const win = resolveActiveLyricWindow(lyricObj, 11_000);
      expect(win).toEqual({
        activeIndex: 1,
        prevLine: "First line of song",
        activeLine: "Second active lyric",
        nextLine: "Third upcoming lyric",
      });
    });

    it("flags updateAvailable=true when duplicate old companion JARs exist alongside v2.0.0", async () => {
      const modsDir = path.join(tempRoot, "mods");
      await mkdir(modsDir, { recursive: true });
      await writeFile(path.join(modsDir, "loadmoder-companion-0.1.0-fabric+mc26.3.jar"), Buffer.from("old"));
      await writeFile(path.join(modsDir, "loadmoder-companion-2.0.0-fabric+mc26.3.jar"), Buffer.from("new"));
      const st = await getCompanionModStatus(
        { name: "Test", gameVersion: "26.3", loader: "fabric", modsDir },
        { customBundleDir: path.resolve(process.cwd(), "assets", "companion-mods"), skipNetwork: true },
      );
      expect(st.installed).toBe(true);
      expect(st.installedFile).toBe("loadmoder-companion-2.0.0-fabric+mc26.3.jar");
      expect(st.updateAvailable).toBe(true);
    });
  });

  describe("3.1 Settings Normalizers & WebSocket Bridge Round-Trip (SVC, Voice HUD, World 3D Lyrics & Melody)", () => {
    it("normalizes voiceHud, musicHud (including 4 World 3D modes), and music desktop settings cleanly", () => {
      const defaults = normalizeDesktopSettings(null);
      expect(defaults.voiceHud.position).toBe("bottom-left");
      expect(defaults.music.autoMuteGameMusic).toBe(true);
      expect(defaults.musicHud.world3dMode).toBe("camera");

      const vh = normalizeVoiceHudConfig({ pinned: true, position: "top-right", showGroup: false });
      expect(vh).toEqual({
        pinned: true,
        position: "top-right",
        compact: true,
        showGroup: false,
        showSpeakers: true,
      });

      const mus = normalizeMusicSettings({ volume: 2.5, repeatMode: "one", sourceMode: "smtc" });
      expect(mus.volume).toBe(1);
      expect(mus.repeatMode).toBe("one");
      expect(mus.sourceMode).toBe("smtc");

      const mh = normalizeMusicHudConfig({
        pinned: true,
        position: "bottom-center",
        showLyrics: false,
        style: "world3d",
        world3dMode: "overhead",
        scale: 1.25,
        maxWidth: "wide",
      });
      expect(mh).toEqual({
        pinned: true,
        position: "bottom-center",
        compact: true,
        showLyrics: false,
        style: "world3d",
        world3dMode: "overhead",
        scale: 1.25,
        maxWidth: "wide",
      });

      expect(normalizeMusicHudConfig({ world3dMode: "sky" }).world3dMode).toBe("sky");
      expect(normalizeMusicHudConfig({ world3dMode: "horizon" }).world3dMode).toBe("horizon");
      expect(normalizeMusicHudConfig({ world3dMode: "invalid" }).world3dMode).toBe("camera");
    });

    it("exchanges svc:state, svc:action, overlay:voice-hud-config, overlay:music-hud-config, and music:playback-state over WS", async () => {
      const server = new OverlayBridgeServer({
        bridgeInfoPath: path.join(tempRoot, "overlay-bridge-p3.json"),
      });
      const info = await server.start();
      const socket = await connectWsClient(info.port);
      const received: any[] = [];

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
              received.push(msg);
              if (msg.type === "auth:ok") {
                resolve();
              } else if (msg.type === "svc:state-request") {
                sendMaskedText(
                  socket,
                  JSON.stringify({
                    type: "svc:state",
                    requestId: msg.requestId,
                    state: {
                      installed: true,
                      connected: true,
                      muted: false,
                      deafened: false,
                      speakingSelf: true,
                      masterVolume: 1.25,
                      group: { id: "g1", name: "Builders", type: "OPEN", hasPassword: false },
                      speakers: ["Steve"],
                      players: [],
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

        const svcSnap = await server.sendRequest<any>(
          (requestId) => ({ type: "svc:state-request", requestId }),
          2500,
        );
        expect(svcSnap.installed).toBe(true);
        expect(svcSnap.speakingSelf).toBe(true);
        expect(svcSnap.group?.name).toBe("Builders");
        expect(server.currentSvcState.speakers).toEqual(["Steve"]);

        server.setVoiceHudConfig({
          pinned: true,
          position: "top-right",
          compact: true,
          showGroup: true,
          showSpeakers: true,
        });
        server.sendMusicPlaybackState(true, true);
        server.pushMusicHudSync({
          active: true,
          playing: true,
          title: "Ignored",
          artist: "Artist",
          source: "smtc",
          prevLine: "",
          activeLine: "Hidden",
          nextLine: "",
        });
        await new Promise((r) => setTimeout(r, 60));
        expect(received.some((m) => m.type === "music:hud-sync")).toBe(false);

        server.setMusicHudConfig({
          pinned: true,
          position: "bottom-center",
          compact: true,
          showLyrics: true,
          style: "world3d",
          world3dMode: "sky",
          scale: 1.15,
          maxWidth: "auto",
        });
        server.pushMusicHudSync({
          active: true,
          playing: true,
          title: "Sweden",
          artist: "C418",
          source: "smtc",
          prevLine: "",
          activeLine: "♪ Instrumental ♪",
          nextLine: "",
        });
        await waitForCondition(
          () =>
            received.some((m) => m.type === "overlay:voice-hud-config" && m.config?.pinned === true) &&
            received.some(
              (m) =>
                m.type === "overlay:music-hud-config" &&
                m.config?.pinned === true &&
                m.config?.world3dMode === "sky",
            ) &&
            received.some((m) => m.type === "music:hud-sync" && m.state?.title === "Sweden") &&
            received.some(
              (m) => m.type === "music:playback-state" && m.playing === true && m.autoMuteGameMusic === true,
            ),
          2000,
          5,
          "phase 3 voice/music bridge sync",
        );

        expect(
          received.some((m) => m.type === "overlay:voice-hud-config" && m.config?.pinned === true),
        ).toBe(true);
        expect(
          received.some(
            (m) =>
              m.type === "overlay:music-hud-config" &&
              m.config?.pinned === true &&
              m.config?.world3dMode === "sky",
          ),
        ).toBe(true);
        expect(
          received.some((m) => m.type === "music:hud-sync" && m.state?.title === "Sweden"),
        ).toBe(true);
        expect(
          received.some((m) => m.type === "music:playback-state" && m.playing === true && m.autoMuteGameMusic === true),
        ).toBe(true);
      } finally {
        socket.destroy();
        await server.stop();
      }
    });
  });
});
