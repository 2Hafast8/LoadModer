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
        assertEquals(0xFF0000FF, abgr[0]); // R=255, G=0, B=0, A=255 -> ABGR
        assertEquals(0xFF00FF00, abgr[1]); // R=0, G=255, B=0, A=255 -> ABGR
        assertEquals(0xFFFF0000, abgr[2]); // R=0, G=0, B=255, A=255 -> ABGR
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
}
