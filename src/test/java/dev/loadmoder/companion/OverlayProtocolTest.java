package dev.loadmoder.companion;

import com.google.gson.JsonObject;
import dev.loadmoder.companion.bridge.GameContextGuard;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class OverlayProtocolTest {
    @Test
    void encodesAndDecodesRgbaFramesLosslessly() {
        byte[] pixels = new byte[]{
            (byte) 255, 0, 0, (byte) 255,
            0, (byte) 255, 0, (byte) 255,
            0, 0, (byte) 255, (byte) 255,
            10, 20, 30, 40
        };
        OverlayProtocol.RgbaFrame frame = new OverlayProtocol.RgbaFrame(2, 2, 0, 0, 2, 2, pixels);
        byte[] packet = OverlayProtocol.encodeRgbaFrame(frame);

        assertEquals(OverlayProtocol.HEADER_BYTES + 16, packet.length);
        OverlayProtocol.RgbaFrame decoded = OverlayProtocol.decodeRgbaFrame(packet);
        assertEquals(2, decoded.width());
        assertEquals(2, decoded.height());
        assertEquals(2, decoded.dirtyWidth());
        assertEquals(2, decoded.dirtyHeight());
        assertArrayEquals(pixels, decoded.rgba());
        int[] abgr = decoded.toAbgrPixels();
        assertEquals(0xFF0000FF, abgr[0]);
        assertEquals(0xFF00FF00, abgr[1]);
        assertEquals(0xFFFF0000, abgr[2]);
    }

    @Test
    void encodesAndDecodesPartialDirtyRectFrames() {
        byte[] dirtyPixels = new byte[]{
            10, 20, 30, (byte) 255,
            40, 50, 60, (byte) 200
        };
        OverlayProtocol.RgbaFrame frame = new OverlayProtocol.RgbaFrame(4, 2, 2, 1, 2, 1, dirtyPixels);
        byte[] packet = OverlayProtocol.encodeRgbaFrame(frame);
        assertEquals(OverlayProtocol.HEADER_BYTES + 8, packet.length);

        OverlayProtocol.RgbaFrame decoded = OverlayProtocol.decodeRgbaFrame(packet);
        assertEquals(4, decoded.width());
        assertEquals(2, decoded.height());
        assertEquals(2, decoded.dirtyX());
        assertEquals(1, decoded.dirtyY());
        assertEquals(2, decoded.dirtyWidth());
        assertEquals(1, decoded.dirtyHeight());
        assertArrayEquals(dirtyPixels, decoded.rgba());
        assertEquals(false, decoded.isFullFrame());
    }

    @Test
    void rejectsInvalidMagicOrShortPackets() {
        byte[] badMagic = new byte[OverlayProtocol.HEADER_BYTES + 4];
        badMagic[0] = 'X';
        assertThrows(IllegalArgumentException.class, () -> OverlayProtocol.decodeRgbaFrame(badMagic));
        assertThrows(IllegalArgumentException.class, () -> OverlayProtocol.decodeRgbaFrame(new byte[8]));
    }

    @Test
    void buildsContextAndAuthMessagesMatchingDesktopProtocol() {
        JsonObject auth = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildAuthMessage("secret-token", "26.3", "fabric")
        );
        assertEquals("auth", auth.get("type").getAsString());
        assertEquals("secret-token", auth.get("token").getAsString());
        assertEquals("26.3", auth.get("mcVersion").getAsString());

        JsonObject ctx = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildContextMessage(GameContextGuard.ContextMode.IN_WORLD, "1.20.1", "fabric", "Survival")
        );
        assertEquals("game:context", ctx.get("type").getAsString());
        assertEquals("in_world", ctx.get("mode").getAsString());
        assertEquals("Survival", ctx.get("worldName").getAsString());

        JsonObject res = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildHotswapResultMessage(
                "act-1",
                "remove",
                "modmenu-18.0.0.jar",
                true,
                false,
                java.util.List.of("modmenu"),
                false,
                null
            )
        );
        assertEquals("hotswap:result", res.get("type").getAsString());
        assertEquals("remove", res.get("action").getAsString());
        assertEquals("modmenu-18.0.0.jar", res.get("target").getAsString());

        assertEquals("S", OverlayProtocol.formatFacing(0f));
        assertEquals("W", OverlayProtocol.formatFacing(90f));
        assertEquals("N", OverlayProtocol.formatFacing(180f));
        assertEquals("E", OverlayProtocol.formatFacing(-90f));
        assertEquals("06:00", OverlayProtocol.formatClockTime(0L));
        assertEquals("12:00", OverlayProtocol.formatClockTime(6000L));
        assertEquals("Cherry Grove", OverlayProtocol.formatRegistryName("minecraft:cherry_grove"));
        assertEquals("Nether", OverlayProtocol.formatRegistryName("minecraft:the_nether"));

        OverlayProtocol.HudTelemetry snap = new OverlayProtocol.HudTelemetry(
            144, 1920, 1080, 1800, 4096, 44,
            true, 120, 64, -35, "NE", "Plains", "Overworld", 4L, "14:30", true, 24, 38
        );
        JsonObject tel = OverlayProtocol.parseJsonObject(OverlayProtocol.buildTelemetryMessage(snap));
        assertEquals("overlay:telemetry", tel.get("type").getAsString());
        assertEquals(144, tel.get("fps").getAsInt());
        assertEquals("Plains", tel.get("biome").getAsString());
        assertEquals(24, tel.get("pingMs").getAsInt());
    }

    @Test
    void buildsRadialStateAndDisplayStateMessages() {
        JsonObject radial = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildRadialStateMessage(true, false)
        );
        assertEquals("overlay:radial-state", radial.get("type").getAsString());
        assertEquals(true, radial.get("open").getAsBoolean());
        assertEquals(false, radial.get("execute").getAsBoolean());

        JsonObject display = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildDisplayStateMessage(true, 100, 50, 1920, 1080)
        );
        assertEquals("game:display-state", display.get("type").getAsString());
        assertEquals(true, display.get("fullscreen").getAsBoolean());
        assertEquals(100, display.get("x").getAsInt());
        assertEquals(50, display.get("y").getAsInt());
        assertEquals(1920, display.get("width").getAsInt());
        assertEquals(1080, display.get("height").getAsInt());

        JsonObject action = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildRadialActionMessage("save-replay")
        );
        assertEquals("overlay:radial-action", action.get("type").getAsString());
        assertEquals("save-replay", action.get("action").getAsString());

        int[][] rects = OverlayProtocol.computeRadialSlotRects(960, 540, 8);
        assertEquals(8, rects.length);
        // Center deadzone must not hit any slot
        assertEquals(-1, OverlayProtocol.hitTestRadialSlot(960, 540, 480, 270, 8));
        // Clicking the center of slot 0 (top) hits slot 0
        double slot0Cx = rects[0][0] + rects[0][2] / 2.0;
        double slot0Cy = rects[0][1] + rects[0][3] / 2.0;
        assertEquals(0, OverlayProtocol.hitTestRadialSlot(960, 540, slot0Cx, slot0Cy, 8));
        assertEquals("Quick Clip", OverlayProtocol.formatRadialActionLabel("save-replay"));

        JsonObject cfgSync = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildConfigSyncMessage(
                false,
                new dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind("RightShift", false, false, false),
                null,
                new dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind("Grave", false, false, false),
                new dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig(true, false, true, false, false)
            )
        );
        assertEquals("overlay:config-sync", cfgSync.get("type").getAsString());
        assertEquals("RightShift", cfgSync.getAsJsonObject("keybind").get("key").getAsString());
        assertEquals("Grave", cfgSync.getAsJsonObject("radialKeybind").get("key").getAsString());
        JsonObject syncedPriv = cfgSync.getAsJsonObject("privacyGuard");
        assertEquals(true, syncedPriv.get("enabled").getAsBoolean());
        assertEquals(false, syncedPriv.get("censorCoords").getAsBoolean());
        assertEquals(true, syncedPriv.get("censorServerIp").getAsBoolean());
        assertEquals(false, syncedPriv.get("censorWorldName").getAsBoolean());
        assertEquals(false, syncedPriv.get("censorChatAndPlayers").getAsBoolean());

        assertEquals("Shift + Tab", OverlayProtocol.formatComboLabel("Tab", true, false, false));
        assertEquals("Ctrl + Alt + Q", OverlayProtocol.formatComboLabel("Q", false, true, true));
        assertEquals("Right Shift", OverlayProtocol.formatComboLabel("Right Shift", false, false, false));

        JsonObject perfSync = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildConfigSyncMessage(
                true,
                dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind.defaultBind(),
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                Boolean.TRUE,
                Boolean.FALSE,
                "eco",
                "native",
                "reduced"
            )
        );
        assertEquals("eco", perfSync.get("powerProfile").getAsString());
        assertEquals("native", perfSync.get("overlayRenderMode").getAsString());
        assertEquals("reduced", perfSync.get("blurMode").getAsString());
    }

    @Test
    void decodesPartialRgbaFrameFromReusableBufferSliceWithNonZeroOffset() {
        byte[] dirtyRgba = new byte[]{10, 20, 30, (byte) 255, 40, 50, 60, (byte) 200};
        OverlayProtocol.RgbaFrame src = new OverlayProtocol.RgbaFrame(10, 10, 3, 4, 2, 1, dirtyRgba);
        byte[] encoded = OverlayProtocol.encodeRgbaFrame(src);

        int pad = 16;
        byte[] reusableBuf = new byte[pad + encoded.length + 24];
        System.arraycopy(encoded, 0, reusableBuf, pad, encoded.length);

        OverlayProtocol.RgbaFrame decoded = OverlayProtocol.decodeRgbaFrame(reusableBuf, pad, encoded.length);
        assertEquals(10, decoded.width());
        assertEquals(10, decoded.height());
        assertEquals(3, decoded.dirtyX());
        assertEquals(4, decoded.dirtyY());
        assertEquals(2, decoded.dirtyWidth());
        assertEquals(1, decoded.dirtyHeight());
        assertArrayEquals(dirtyRgba, decoded.rgba());
    }

    @Test
    void buildsPhase2GameHubStatusAndResultMessages() {
        var stack = new dev.loadmoder.companion.compat.GraphicsCompatDetector.DetectedGraphicsStack(
            true, false, false, true, false, false, false, true, true, true, false, true, true, true, false, true, false
        );
        assertEquals("Sodium + Iris", stack.summaryLabel());
        //? if fabric {
        assertEquals("ModMenu, Litematica, Controlling, SimpleVoiceChat, Melody, Xaero, Spark", stack.ecosystemSummaryLabel());
        //?} else {
        /*assertEquals("ModList, Litematica, Controlling, SimpleVoiceChat, Melody, Xaero, Spark", stack.ecosystemSummaryLabel());*/
        //?}

        JsonObject graphics = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildGraphicsStatusMessage("req-gfx-1", stack)
        );
        assertEquals("graphics:status", graphics.get("type").getAsString());
        assertEquals("req-gfx-1", graphics.get("requestId").getAsString());
        JsonObject st = graphics.getAsJsonObject("stack");
        assertEquals(true, st.get("iris").getAsBoolean());
        assertEquals(true, st.get("litematica").getAsBoolean());
        assertEquals(true, st.get("controlling").getAsBoolean());
        assertEquals(false, st.get("searchables").getAsBoolean());
        assertEquals(true, st.get("voicechat").getAsBoolean());
        assertEquals(true, st.get("melody").getAsBoolean());
        assertEquals(true, st.get("xaeroMinimap").getAsBoolean());
        assertEquals(false, st.get("xaeroWorldMap").getAsBoolean());
        assertEquals(true, st.get("spark").getAsBoolean());
        assertEquals("Sodium + Iris", st.get("summaryLabel").getAsString());

        JsonObject cfgRes = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildOpenConfigResultMessage("req-mod-1", "sodium", true, null)
        );
        assertEquals("mods:open-config-result", cfgRes.get("type").getAsString());
        assertEquals("sodium", cfgRes.get("modId").getAsString());
        assertEquals(true, cfgRes.get("success").getAsBoolean());

        JsonObject rpRes = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildSimpleResultMessage("resourcepacks:apply-result", "req-rp-1", false, "Pack missing")
        );
        assertEquals("resourcepacks:apply-result", rpRes.get("type").getAsString());
        assertEquals("req-rp-1", rpRes.get("requestId").getAsString());
        assertEquals(false, rpRes.get("success").getAsBoolean());
        assertEquals("Pack missing", rpRes.get("error").getAsString());

        assertEquals(0xFF34D399, OverlayProtocol.parseHexColorArgb("#34D399", 0xFFFFFFFF));
        assertEquals(0xFFF87171, OverlayProtocol.parseHexColorArgb("invalid", 0xFFF87171));
        JsonObject scSync = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildConfigSyncMessage(
                true,
                dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind.defaultBind(),
                null,
                null,
                null,
                new dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig(true, "top-right", false, 8)
            )
        );
        JsonObject scObj = scSync.getAsJsonObject("streamChatHud");
        assertEquals(true, scObj.get("pinned").getAsBoolean());
        assertEquals("top-right", scObj.get("position").getAsString());
        assertEquals(false, scObj.get("compact").getAsBoolean());
        assertEquals(8, scObj.get("maxMessages").getAsInt());
    }

    @Test
    void buildsPhase4WorldHubAndWaypointMessages() {
        assertEquals("↑", OverlayProtocol.computeWaypointArrow(0, 0, 0f, 0, 50));
        assertEquals("→", OverlayProtocol.computeWaypointArrow(0, 0, 0f, -50, 0));
        assertEquals("←", OverlayProtocol.computeWaypointArrow(0, 0, 0f, 50, 0));
        assertEquals("↓", OverlayProtocol.computeWaypointArrow(0, 0, 0f, 0, -50));

        JsonObject death = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildPlayerDeathMessage(100, 64, -200, "the_nether", "SMP")
        );
        assertEquals("world:player-death", death.get("type").getAsString());
        assertEquals(100, death.get("x").getAsInt());
        assertEquals("the_nether", death.get("dimension").getAsString());
        assertEquals("SMP", death.get("worldName").getAsString());

        JsonObject sync = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildConfigSyncMessage(
                true,
                dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind.defaultBind(),
                null,
                null,
                null,
                null,
                null,
                null,
                true,
                new dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig(true, "top-right", false, true, "wp-1"),
                new dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig(true, java.util.List.of("raid", "boss"))
            )
        );
        assertEquals(true, sync.getAsJsonObject("waypointHud").get("pinned").getAsBoolean());
        assertEquals("wp-1", sync.getAsJsonObject("waypointHud").get("activeWaypointId").getAsString());
        assertEquals(true, sync.getAsJsonObject("chatHistory").get("mentionAlertEnabled").getAsBoolean());
        assertEquals(2, sync.getAsJsonObject("chatHistory").getAsJsonArray("mentionKeywords").size());

        var scopeA = new dev.loadmoder.companion.compat.WorldScopeResolver.WorldScope(
            dev.loadmoder.companion.compat.WorldScopeResolver.buildSingleplayerKey("Survival One"),
            "Survival One",
            "singleplayer",
            "Survival One"
        );
        var scopeB = new dev.loadmoder.companion.compat.WorldScopeResolver.WorldScope(
            dev.loadmoder.companion.compat.WorldScopeResolver.buildMultiplayerKey("play.nordic.net:25565", "skyblock"),
            "Nordic SMP (skyblock)",
            "server-world",
            "Multiplayer_play.nordic.net"
        );
        assertEquals("sp:survival_one", scopeA.worldKey());
        assertEquals("mp:play.nordic.net/skyblock", scopeB.worldKey());
        assertEquals("play.nordic.net", dev.loadmoder.companion.compat.WorldScopeResolver.toXaeroServerDirSegment("play.nordic.net:25565"));

        JsonObject ctxScoped = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildContextMessage(GameContextGuard.ContextMode.IN_WORLD, "26.3", "fabric", null, scopeB)
        );
        assertEquals("mp:play.nordic.net/skyblock", ctxScoped.get("worldKey").getAsString());
        assertEquals("Multiplayer_play.nordic.net", ctxScoped.get("xaeroDirHint").getAsString());

        dev.loadmoder.companion.compat.ChatHistoryBuffer.clearAll();
        dev.loadmoder.companion.compat.ChatHistoryBuffer.record("<Steve> Hello World A", true, scopeA);
        dev.loadmoder.companion.compat.ChatHistoryBuffer.record("<Alex> Hello Skyblock", true, scopeB);
        assertEquals(1, dev.loadmoder.companion.compat.ChatHistoryBuffer.snapshot(scopeA.worldKey()).size());
        assertEquals(1, dev.loadmoder.companion.compat.ChatHistoryBuffer.snapshot(scopeB.worldKey()).size());
        assertEquals("<Steve> Hello World A", dev.loadmoder.companion.compat.ChatHistoryBuffer.snapshot(scopeA.worldKey()).get(0).text());
        dev.loadmoder.companion.compat.ChatHistoryBuffer.clear(scopeA.worldKey());
        assertEquals(0, dev.loadmoder.companion.compat.ChatHistoryBuffer.snapshot(scopeA.worldKey()).size());
        assertEquals(1, dev.loadmoder.companion.compat.ChatHistoryBuffer.snapshot(scopeB.worldKey()).size());
        dev.loadmoder.companion.compat.ChatHistoryBuffer.clearAll();
    }
}
