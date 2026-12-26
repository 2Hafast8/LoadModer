package dev.loadmoder.companion;

import dev.loadmoder.companion.bridge.OverlayBridgeClient;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.config.OverlayClientConfig;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.lang.reflect.Proxy;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FinalAuditCoreTest {

    private static WebSocket stubWebSocket() {
        return (WebSocket) Proxy.newProxyInstance(
            WebSocket.class.getClassLoader(),
            new Class<?>[]{WebSocket.class},
            (proxy, method, args) -> switch (method.getName()) {
                case "isInputClosed", "isOutputClosed" -> false;
                case "getSubprotocol" -> "";
                case "sendText", "sendBinary", "sendPing", "sendPong", "sendClose" ->
                    CompletableFuture.completedFuture(proxy);
                default -> null;
            }
        );
    }

    private static OverlayBridgeClient.BridgeEventHandler noopHandler() {
        return new OverlayBridgeClient.BridgeEventHandler() {
            @Override public void onRgbaFrame(OverlayProtocol.RgbaFrame frame) {}
            @Override public void onAssetReloadRequested(String assetType) {}
            @Override public void onHotswapApplyRequested(String actionId, String action, String target, List<String> targetPaths, String oldTargetPath, boolean enable) {}
            @Override public void onOverlayConfigUpdated(boolean pauseOnOpen, OverlayClientConfig.OverlayKeybind keybind) {}
            @Override public void onOverlayCloseRequested() {}
            @Override public void onMinecraftRelaunchRequested() {}
        };
    }

    @Test
    void configLoadSurvivesJsonNullFields(@TempDir Path tempDir) throws Exception {
        Path cfgFile = tempDir.resolve("overlay-config.json");
        String json = """
            {
              "pauseOnOpen": null,
              "overlayEnabled": null,
              "powerProfile": null,
              "overlayRenderMode": null,
              "blurMode": null,
              "gpuUploadMode": null,
              "shaderCompatMode": null,
              "frameQueueLimit": null,
              "showDebugHud": null,
              "autoMuteGameMusic": null,
              "world3dLyricsEnabled": null,
              "keybind": { "key": null, "shift": null, "ctrl": null, "alt": null },
              "radialKeybind": { "key": null, "shift": null, "ctrl": null, "alt": null },
              "radialSlots": [null, "screenshot", null],
              "privacyGuard": { "enabled": null, "censorCoords": null, "censorServerIp": null, "censorWorldName": null, "censorChatAndPlayers": null },
              "hudConfig": { "pinned": null, "position": null, "compact": null, "showFps": null, "showCoords": null, "showBiome": null, "showMemory": null, "showClock": null, "showPing": null },
              "streamChatHud": { "pinned": null, "position": null, "compact": null, "maxMessages": null },
              "voiceHud": { "pinned": null, "position": null, "compact": null, "showGroup": null, "showSpeakers": null },
              "musicHud": { "pinned": null, "position": null, "compact": null, "showLyrics": null, "style": null, "world3dMode": null, "scale": null, "maxWidth": null },
              "waypointHud": { "pinned": null, "position": null, "compact": null, "autoDeathPin": null, "activeWaypointId": null },
              "chatHistory": { "mentionAlertEnabled": null, "mentionKeywords": [null, "raid"] }
            }
            """;
        Files.writeString(cfgFile, json, StandardCharsets.UTF_8);

        OverlayClientConfig cfg = new OverlayClientConfig(cfgFile);
        assertTrue(cfg.isPauseOnOpen());
        assertTrue(cfg.isOverlayEnabled());
        assertEquals("Tab", cfg.getKeybind().key());
        assertEquals("Q", cfg.getRadialKeybind().key());
        assertEquals(OverlayClientConfig.PowerProfilePref.BALANCED, cfg.getPowerProfile());
        assertEquals(OverlayClientConfig.RenderModePref.AUTO, cfg.getOverlayRenderMode());
        assertEquals(OverlayClientConfig.BlurModePref.AUTO, cfg.getBlurMode());
        assertEquals(4, cfg.getFrameQueueLimit());
        assertEquals("top-left", cfg.getHudConfig().position());
        assertEquals(6, cfg.getStreamChatHud().maxMessages());
        assertEquals("floating", cfg.getMusicHud().style());
        assertEquals("camera", cfg.getMusicHud().world3dMode());
        assertEquals(1.0f, cfg.getMusicHud().scale(), 0.001f);
        assertEquals("", cfg.getWaypointHud().activeWaypointId());
        assertEquals(List.of("raid"), cfg.getChatHistory().mentionKeywords());
    }

    @Test
    void bridgeClientHandlesJsonNullControlPayloadsWithoutThrowing() {
        AtomicBoolean authFired = new AtomicBoolean(false);
        AtomicReference<OverlayProtocol.MusicHudState> musicRef = new AtomicReference<>();
        AtomicReference<OverlayProtocol.ActiveWaypointTarget> wpRef = new AtomicReference<>();
        AtomicReference<List<OverlayProtocol.StreamChatEntry>> chatRef = new AtomicReference<>();

        OverlayBridgeClient.BridgeEventHandler handler = new OverlayBridgeClient.BridgeEventHandler() {
            @Override public void onRgbaFrame(OverlayProtocol.RgbaFrame frame) {}
            @Override public void onAssetReloadRequested(String assetType) {}
            @Override public void onHotswapApplyRequested(String actionId, String action, String target, List<String> targetPaths, String oldTargetPath, boolean enable) {}
            @Override public void onOverlayConfigUpdated(boolean pauseOnOpen, OverlayClientConfig.OverlayKeybind keybind) {}
            @Override public void onOverlayCloseRequested() {}
            @Override public void onMinecraftRelaunchRequested() {}
            @Override public void onBridgeAuthenticated() { authFired.set(true); }
            @Override public void onMusicHudSynced(OverlayProtocol.MusicHudState state) { musicRef.set(state); }
            @Override public void onActiveWaypointSynced(OverlayProtocol.ActiveWaypointTarget target) { wpRef.set(target); }
            @Override public void onStreamChatSync(List<OverlayProtocol.StreamChatEntry> messages, boolean connected) { chatRef.set(messages); }
        };

        OverlayBridgeClient client = new OverlayBridgeClient("26.4", "fabric", handler);
        WebSocket ws = stubWebSocket();
        try {
            client.onText(ws, """
                {
                  "type": "auth:ok",
                  "pauseOnOpen": null,
                  "overlayEnabled": null,
                  "renderMode": null,
                  "powerProfile": null,
                  "hudConfig": { "pinned": true, "position": null },
                  "musicHud": { "pinned": true, "scale": null, "style": null }
                }
                """, true);
            assertTrue(authFired.get());

            client.onText(ws, """
                {
                  "type": "music:hud-sync",
                  "state": {
                    "active": true,
                    "playing": null,
                    "title": "Track A",
                    "artist": null,
                    "positionMs": null,
                    "durationMs": null,
                    "updatedAtMs": null,
                    "syncedLines": [null, { "timeMs": null, "text": "Line 1" }]
                  }
                }
                """, true);
            assertNotNull(musicRef.get());
            assertTrue(musicRef.get().active());
            assertFalse(musicRef.get().playing());
            assertEquals("Track A", musicRef.get().title());
            assertEquals("", musicRef.get().artist());
            assertEquals(1, musicRef.get().syncedLines().size());

            client.onText(ws, """
                {
                  "type": "waypoint:active-sync",
                  "target": {
                    "active": true,
                    "id": null,
                    "name": "Base",
                    "x": null,
                    "y": 64,
                    "z": null,
                    "dimension": null,
                    "color": null
                  }
                }
                """, true);
            assertNotNull(wpRef.get());
            assertTrue(wpRef.get().active());
            assertEquals("Base", wpRef.get().name());
            assertEquals(0, wpRef.get().x());
            assertEquals(64, wpRef.get().y());
            assertEquals("overworld", wpRef.get().dimension());

            client.onText(ws, """
                {
                  "type": "streamchat:sync",
                  "connected": null,
                  "messages": [null, { "id": null, "platform": null, "author": null, "color": null, "text": "hello" }]
                }
                """, true);
            assertNotNull(chatRef.get());
            assertEquals(1, chatRef.get().size());
            assertEquals("hello", chatRef.get().get(0).text());
        } finally {
            client.shutdown();
        }
    }

    @Test
    void bridgeClientShortCircuitsTextAndBinaryWhenPaused() {
        AtomicInteger textHits = new AtomicInteger(0);
        AtomicInteger frameHits = new AtomicInteger(0);
        OverlayBridgeClient.BridgeEventHandler handler = new OverlayBridgeClient.BridgeEventHandler() {
            @Override public void onRgbaFrame(OverlayProtocol.RgbaFrame frame) { frameHits.incrementAndGet(); }
            @Override public void onAssetReloadRequested(String assetType) { textHits.incrementAndGet(); }
            @Override public void onHotswapApplyRequested(String actionId, String action, String target, List<String> targetPaths, String oldTargetPath, boolean enable) {}
            @Override public void onOverlayConfigUpdated(boolean pauseOnOpen, OverlayClientConfig.OverlayKeybind keybind) {}
            @Override public void onOverlayCloseRequested() {}
            @Override public void onMinecraftRelaunchRequested() {}
        };

        OverlayBridgeClient client = new OverlayBridgeClient("26.4", "fabric", handler);
        WebSocket ws = stubWebSocket();
        try {
            client.pauseAndDisconnect();
            client.onText(ws, "{\"type\":\"assets:reload\",\"assetType\":\"all\"}", true);

            byte[] pixels = new byte[16];
            byte[] packet = OverlayProtocol.encodeRgbaFrame(new OverlayProtocol.RgbaFrame(2, 2, 0, 0, 2, 2, pixels));
            client.onBinary(ws, ByteBuffer.wrap(packet), true);

            assertEquals(0, textHits.get());
            assertEquals(0, frameHits.get());
        } finally {
            client.shutdown();
        }
    }
}
