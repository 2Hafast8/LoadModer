package dev.loadmoder.companion;

import com.google.gson.JsonObject;
import dev.loadmoder.companion.bridge.GameContextGuard;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.compat.FlashbackBridge;
import dev.loadmoder.companion.compat.GraphicsCompatDetector;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlashbackBridgeTest {
    @Test
    void returnsNotInstalledSafelyWhenFlashbackAbsent() {
        FlashbackBridge.resetInstalledCache();
        assertFalse(FlashbackBridge.isInstalled());
        assertFalse(FlashbackBridge.isActivelyBusy());
        FlashbackBridge.FlashbackStateSnapshot snap = FlashbackBridge.FlashbackStateSnapshot.notInstalled();
        assertFalse(snap.installed());
        assertEquals("idle", snap.mode());
        assertEquals(20.0, snap.replayTickRate(), 1e-9);
    }

    @Test
    void normalizesMarkerColourToOpaqueArgb() {
        assertEquals(0xFFEF4444, FlashbackBridge.normalizeMarkerColour(0xEF4444));
        assertEquals(0xFF10B981, FlashbackBridge.normalizeMarkerColour(0x0010B981));
    }

    @Test
    void diffSignatureTracksModeSecondsMarkersReplayExportAndConfig() {
        var baseCfg = FlashbackBridge.FlashbackConfigSnapshot.defaults();
        var base = new FlashbackBridge.FlashbackStateSnapshot(
            true, "recording", true, 40, 10, 0, List.of(), "World",
            0, 0, false, 20.0, 0, 0, 0, 0, "", false, false, List.of(), baseCfg
        );
        // Same recorded second (40 ticks vs 55 ticks -> both 2s) keeps identical signature
        var sameSecond = new FlashbackBridge.FlashbackStateSnapshot(
            true, "recording", true, 55, 10, 0, List.of(), "World",
            0, 0, false, 20.0, 0, 0, 0, 0, "", false, false, List.of(), baseCfg
        );
        assertEquals(base.diffSignature(), sameSecond.diffSignature());

        var nextSecond = new FlashbackBridge.FlashbackStateSnapshot(
            true, "recording", true, 60, 10, 0, List.of(), "World",
            0, 0, false, 20.0, 0, 0, 0, 0, "", false, false, List.of(), baseCfg
        );
        var paused = new FlashbackBridge.FlashbackStateSnapshot(
            true, "paused", true, 40, 10, 0, List.of(), "World",
            0, 0, false, 20.0, 0, 0, 0, 0, "", false, false, List.of(), baseCfg
        );
        var withMarker = new FlashbackBridge.FlashbackStateSnapshot(
            true, "recording", true, 40, 10, 1,
            List.of(new FlashbackBridge.FlashbackMarkerEntry(40, 0x10B981, "Boss")),
            "World", 0, 0, false, 20.0, 0, 0, 0, 0, "", false, false, List.of(), baseCfg
        );
        var inReplay = new FlashbackBridge.FlashbackStateSnapshot(
            true, "in-replay", true, 0, 0, 0, List.of(), "World",
            100, 500, true, 2.0, 0, 0, 0, 0, "", false, false, List.of(), baseCfg
        );
        var exporting = new FlashbackBridge.FlashbackStateSnapshot(
            true, "exporting", true, 0, 0, 0, List.of(), "World",
            0, 0, false, 20.0, 50, 200, 1920, 1080, "", false, false, List.of(), baseCfg
        );

        assertNotEquals(base.diffSignature(), nextSecond.diffSignature());
        assertNotEquals(base.diffSignature(), paused.diffSignature());
        assertNotEquals(base.diffSignature(), withMarker.diffSignature());
        assertNotEquals(base.diffSignature(), inReplay.diffSignature());
        assertNotEquals(base.diffSignature(), exporting.diffSignature());
    }

    @Test
    void toStateJsonSanitizesNonFiniteTickRateAndBuildsStateMessage() {
        var snap = new FlashbackBridge.FlashbackStateSnapshot(
            true, "in-replay", true, 0, 0, 0, List.of(), "SMP",
            20, 200, false, Double.NaN, 0, 0, 0, 0, "C:/replays", true, false,
            List.of("optifine"), FlashbackBridge.FlashbackConfigSnapshot.defaults()
        );
        JsonObject msg = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildFlashbackStateMessage("req-fb-1", snap)
        );
        assertEquals("flashback:state", msg.get("type").getAsString());
        assertEquals("req-fb-1", msg.get("requestId").getAsString());
        JsonObject st = msg.getAsJsonObject("state");
        assertTrue(st.get("installed").getAsBoolean());
        assertEquals("in-replay", st.get("mode").getAsString());
        assertEquals(20.0, st.get("replayTickRate").getAsDouble(), 1e-9);
        assertTrue(st.get("supportsDistantHorizons").getAsBoolean());
        assertEquals(1, st.getAsJsonArray("incompatibleMods").size());
    }

    @Test
    void compatCapabilitiesAndRadialLabelsSupportFlashback() {
        var stack = new GraphicsCompatDetector.DetectedGraphicsStack(
            true, false, false, true, false, false, false,
            false, false, false, false, false, false, false, false, false, true
        );
        assertTrue(stack.ecosystemSummaryLabel().contains("Flashback"));

        JsonObject capsMsg = OverlayProtocol.parseJsonObject(OverlayProtocol.buildCompatCapabilitiesMessage(stack));
        assertTrue(capsMsg.getAsJsonObject("capabilities").get("flashback").getAsBoolean());

        JsonObject ctxMsg = OverlayProtocol.parseJsonObject(
            OverlayProtocol.buildContextMessage(GameContextGuard.ContextMode.HOMESCREEN, "26.4", "fabric", null)
        );
        assertTrue(ctxMsg.has("flashback"));

        assertEquals("Flashback", OverlayProtocol.formatRadialActionLabel("record-toggle", true));
        assertEquals("Add Marker", OverlayProtocol.formatRadialActionLabel("save-replay", true));
        assertEquals("Record", OverlayProtocol.formatRadialActionLabel("record-toggle", false));
        assertEquals("Quick Clip", OverlayProtocol.formatRadialActionLabel("save-replay"));
    }
}
