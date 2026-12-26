package dev.loadmoder.companion;

import com.google.gson.JsonObject;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.compat.GraphicsCompatDetector;
import dev.loadmoder.companion.config.OverlayClientConfig;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class UltraLightOptimizationTest {

    @Test
    void localLyricsInterpolationTracksElapsedPlaybackWithoutWsPolling() {
        List<OverlayProtocol.SyncedLyricLine> lines = List.of(
            new OverlayProtocol.SyncedLyricLine(1000L, "Line One"),
            new OverlayProtocol.SyncedLyricLine(5000L, "Line Two"),
            new OverlayProtocol.SyncedLyricLine(10000L, "Line Three")
        );
        OverlayProtocol.MusicHudState state = new OverlayProtocol.MusicHudState(
            true,
            true,
            "Test Song",
            "Test Artist",
            "smtc",
            "",
            "Line One",
            "Line Two",
            2000L,
            15000L,
            100_000L,
            lines
        );

        // At t = 100_000 + 3500ms -> effectivePos = 5500ms -> Line Two active
        OverlayProtocol.ResolvedLyricWindow win = state.resolveLinesAt(103_500L);
        assertEquals("Line One", win.prevLine());
        assertEquals("Line Two", win.activeLine());
        assertEquals("Line Three", win.nextLine());

        // When paused, elapsed time must NOT advance lyrics
        OverlayProtocol.MusicHudState paused = new OverlayProtocol.MusicHudState(
            true, false, "Test Song", "Test Artist", "smtc", "", "", "", 2000L, 15000L, 100_000L, lines
        );
        OverlayProtocol.ResolvedLyricWindow pausedWin = paused.resolveLinesAt(120_000L);
        assertEquals("Line One", pausedWin.activeLine());
        assertEquals("Line Two", pausedWin.nextLine());
    }

    @Test
    void compatCapabilitiesMessageContainsAll12ModFlags() {
        GraphicsCompatDetector.DetectedGraphicsStack stack = new GraphicsCompatDetector.DetectedGraphicsStack(
            true, false, false, true, false, false, false,
            true, false, true, false, true, false, true, false, true, false
        );
        String json = OverlayProtocol.buildCompatCapabilitiesMessage(stack);
        JsonObject obj = OverlayProtocol.parseJsonObject(json);
        assertEquals("compat:capabilities", obj.get("type").getAsString());
        JsonObject caps = obj.getAsJsonObject("capabilities");
        assertTrue(caps.get("modMenu").getAsBoolean());
        assertTrue(caps.get("iris").getAsBoolean());
        assertFalse(caps.get("oculus").getAsBoolean());
        assertFalse(caps.get("optifine").getAsBoolean());
        assertFalse(caps.get("litematica").getAsBoolean());
        assertTrue(caps.get("simpleVoiceChat").getAsBoolean());
        assertFalse(caps.get("melody").getAsBoolean());
        assertTrue(caps.get("xaeroMinimap").getAsBoolean());
        assertFalse(caps.get("xaeroWorldMap").getAsBoolean());
        assertTrue(caps.get("controlling").getAsBoolean());
        assertFalse(caps.get("searchables").getAsBoolean());
        assertTrue(caps.get("spark").getAsBoolean());
    }

    @Test
    void configDefaultsWorld3dLyricsOffAndPersistsKillSwitch(@TempDir Path tempDir) {
        Path cfgFile = tempDir.resolve("overlay-config.json");
        OverlayClientConfig cfg = new OverlayClientConfig(cfgFile);
        assertTrue(cfg.isOverlayEnabled());
        assertFalse(cfg.isWorld3dLyricsEnabled());

        cfg.setOverlayEnabled(false);
        cfg.setWorld3dLyricsEnabled(true);
        cfg.save();

        OverlayClientConfig reloaded = new OverlayClientConfig(cfgFile);
        assertFalse(reloaded.isOverlayEnabled());
        assertTrue(reloaded.isWorld3dLyricsEnabled());
        assertThrows(UnsupportedOperationException.class, () -> reloaded.getRadialSlots().add("extra"));
    }

    @Test
    void floatingLyricsFastActiveFlagRequiresAllConditions(@TempDir Path tempDir) {
        Path cfgFile = tempDir.resolve("overlay-config-3d.json");
        OverlayClientConfig cfg = new OverlayClientConfig(cfgFile);
        OverlayProtocol.MusicHudState activeMusic = new OverlayProtocol.MusicHudState(
            true, true, "Track", "Artist", "smtc", "", "Lyric", "", 0L, 10_000L, 1_000L, List.of()
        );

        cfg.setWorld3dLyricsEnabled(false);
        cfg.setMusicHud(new OverlayClientConfig.MusicHudConfig(true, "bottom-center", true, true, "world3d", "camera", 1.0f, "auto"));
        assertFalse(OverlayProtocol.isWorld3dLyricsFastActive(true, cfg.isWorld3dLyricsEnabled(), cfg.getMusicHud(), activeMusic));

        cfg.setWorld3dLyricsEnabled(true);
        assertFalse(OverlayProtocol.isWorld3dLyricsFastActive(false, cfg.isWorld3dLyricsEnabled(), cfg.getMusicHud(), activeMusic));
        assertTrue(OverlayProtocol.isWorld3dLyricsFastActive(true, cfg.isWorld3dLyricsEnabled(), cfg.getMusicHud(), activeMusic));
        assertFalse(OverlayProtocol.isWorld3dLyricsFastActive(true, cfg.isWorld3dLyricsEnabled(), cfg.getMusicHud(), OverlayProtocol.MusicHudState.empty()));
    }

    @Test
    void graphicsStatusMessageCarriesLiveShaderState() {
        GraphicsCompatDetector.DetectedGraphicsStack stack = new GraphicsCompatDetector.DetectedGraphicsStack(
            true, false, false, true, false, false, false,
            true, false, false, false, false, false, false, false, false, false
        );
        GraphicsCompatDetector.LiveShaderState live = new GraphicsCompatDetector.LiveShaderState(
            true, true, "superDuperVanilla.zip"
        );
        JsonObject msg = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildGraphicsStatusMessage("req-1", stack, live)
        );
        assertEquals("graphics:status", msg.get("type").getAsString());
        JsonObject st = msg.getAsJsonObject("stack");
        assertTrue(st.get("shaderStateKnown").getAsBoolean());
        assertTrue(st.get("shadersEnabled").getAsBoolean());
        assertEquals("superDuperVanilla.zip", st.get("activeShaderPack").getAsString());
    }
}
