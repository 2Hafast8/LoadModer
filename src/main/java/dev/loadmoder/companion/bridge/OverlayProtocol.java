package dev.loadmoder.companion.bridge;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public final class OverlayProtocol {
    public static final int HEADER_BYTES = 28;
    public static final int PROTOCOL_VERSION = 1;
    private static final byte[] MAGIC = new byte[]{'L', 'M', 'O', 'V'};
    private static final Gson GSON = new Gson();

    private OverlayProtocol() {}

    public record RgbaFrame(
        int width,
        int height,
        int dirtyX,
        int dirtyY,
        int dirtyWidth,
        int dirtyHeight,
        byte[] rgba
    ) {}

    public static RgbaFrame decodeRgbaFrame(byte[] packet) {
        if (packet == null || packet.length < HEADER_BYTES) {
            throw new IllegalArgumentException("Overlay frame packet too short");
        }
        for (int i = 0; i < MAGIC.length; i++) {
            if (packet[i] != MAGIC[i]) {
                throw new IllegalArgumentException("Invalid overlay frame magic header");
            }
        }

        ByteBuffer buf = ByteBuffer.wrap(packet).order(ByteOrder.BIG_ENDIAN);
        buf.position(4);
        int width = buf.getInt();
        int height = buf.getInt();
        int dirtyX = buf.getInt();
        int dirtyY = buf.getInt();
        int dirtyWidth = buf.getInt();
        int dirtyHeight = buf.getInt();

        if (width <= 0 || height <= 0) {
            throw new IllegalArgumentException("Invalid frame dimensions: " + width + "x" + height);
        }

        long expectedLenLong = (long) width * (long) height * 4L;
        int actualLen = packet.length - HEADER_BYTES;
        if (expectedLenLong != actualLen) {
            throw new IllegalArgumentException(
                "Corrupt overlay frame payload: expected " + expectedLenLong + " bytes, got " + actualLen
            );
        }

        byte[] rgba = new byte[actualLen];
        System.arraycopy(packet, HEADER_BYTES, rgba, 0, actualLen);
        return new RgbaFrame(width, height, dirtyX, dirtyY, dirtyWidth, dirtyHeight, rgba);
    }

    public static byte[] encodeRgbaFrame(RgbaFrame frame) {
        long expectedLen = (long) frame.width() * (long) frame.height() * 4L;
        if (frame.rgba().length != expectedLen) {
            throw new IllegalArgumentException("Invalid RGBA buffer length");
        }

        byte[] out = new byte[HEADER_BYTES + frame.rgba().length];
        System.arraycopy(MAGIC, 0, out, 0, MAGIC.length);
        ByteBuffer buf = ByteBuffer.wrap(out).order(ByteOrder.BIG_ENDIAN);
        buf.position(4);
        buf.putInt(frame.width());
        buf.putInt(frame.height());
        buf.putInt(frame.dirtyX());
        buf.putInt(frame.dirtyY());
        buf.putInt(frame.dirtyWidth());
        buf.putInt(frame.dirtyHeight());
        System.arraycopy(frame.rgba(), 0, out, HEADER_BYTES, frame.rgba().length);
        return out;
    }

    public static String buildAuthMessage(String token, String mcVersion, String loader) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "auth");
        obj.addProperty("token", token);
        if (mcVersion != null) obj.addProperty("mcVersion", mcVersion);
        if (loader != null) obj.addProperty("loader", loader);
        return GSON.toJson(obj);
    }

    public static String buildContextMessage(GameContextGuard.ContextMode mode, String mcVersion, String loader, String worldName) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "game:context");
        obj.addProperty("mode", mode == GameContextGuard.ContextMode.IN_WORLD ? "in_world" : "homescreen");
        if (mcVersion != null) obj.addProperty("mcVersion", mcVersion);
        if (loader != null) obj.addProperty("loader", loader);
        if (worldName != null) obj.addProperty("worldName", worldName);
        return GSON.toJson(obj);
    }

    public static String buildVisibilityMessage(boolean visible) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:visibility");
        obj.addProperty("visible", visible);
        return GSON.toJson(obj);
    }

    public static String buildResizeMessage(int width, int height) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:resize");
        obj.addProperty("width", width);
        obj.addProperty("height", height);
        return GSON.toJson(obj);
    }

    public static String buildMouseMoveMessage(int x, int y) {
        JsonObject event = new JsonObject();
        event.addProperty("type", "mouseMove");
        event.addProperty("x", x);
        event.addProperty("y", y);
        return wrapInputEvent(event);
    }

    public static String buildMouseButtonMessage(boolean down, int x, int y, String button, int clickCount) {
        JsonObject event = new JsonObject();
        event.addProperty("type", down ? "mouseDown" : "mouseUp");
        event.addProperty("x", x);
        event.addProperty("y", y);
        event.addProperty("button", button);
        event.addProperty("clickCount", clickCount);
        return wrapInputEvent(event);
    }

    public static String buildMouseWheelMessage(int x, int y, double deltaX, double deltaY) {
        JsonObject event = new JsonObject();
        event.addProperty("type", "mouseWheel");
        event.addProperty("x", x);
        event.addProperty("y", y);
        event.addProperty("deltaX", Math.round(deltaX * 120.0));
        event.addProperty("deltaY", Math.round(deltaY * 120.0));
        return wrapInputEvent(event);
    }

    public static String buildKeyMessage(String type, String keyCode) {
        JsonObject event = new JsonObject();
        event.addProperty("type", type);
        event.addProperty("keyCode", keyCode);
        return wrapInputEvent(event);
    }

    public static String buildHotswapResultMessage(String actionId, boolean success, boolean rolledBack, String error) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "hotswap:result");
        obj.addProperty("actionId", actionId);
        obj.addProperty("success", success);
        obj.addProperty("rolledBack", rolledBack);
        if (error != null) obj.addProperty("error", error);
        return GSON.toJson(obj);
    }

    public static JsonObject parseJsonObject(String json) {
        return JsonParser.parseString(json).getAsJsonObject();
    }

    private static String wrapInputEvent(JsonObject event) {
        JsonObject root = new JsonObject();
        root.addProperty("type", "overlay:input");
        root.add("event", event);
        return GSON.toJson(root);
    }
}
