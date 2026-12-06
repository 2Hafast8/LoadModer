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
    }
}
