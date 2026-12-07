package dev.loadmoder.companion.bridge;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.List;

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
    ) {
        public boolean isFullFrame() {
            return (long) rgba.length == (long) width * (long) height * 4L;
        }

        /**
         * Packs tightly-packed RGBA bytes into NativeImage-native ABGR ints using bulk little-endian IntBuffer transfer.
         */
        public int[] toAbgrPixels() {
            int count = rgba.length >>> 2;
            int[] out = new int[count];
            ByteBuffer.wrap(rgba).order(ByteOrder.LITTLE_ENDIAN).asIntBuffer().get(out);
            return out;
        }

        public int[] toArgbPixels() {
            int[] abgr = toAbgrPixels();
            for (int i = 0; i < abgr.length; i++) {
                int p = abgr[i];
                abgr[i] = (p & 0xFF00FF00) | ((p & 0x00FF0000) >>> 16) | ((p & 0x000000FF) << 16);
            }
            return abgr;
        }
    }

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

        long fullLenLong = (long) width * (long) height * 4L;
        long dirtyLenLong = (long) dirtyWidth * (long) dirtyHeight * 4L;
        int actualLen = packet.length - HEADER_BYTES;
        boolean isFull = fullLenLong == actualLen;
        boolean isPartial = dirtyWidth > 0
            && dirtyHeight > 0
            && dirtyX >= 0
            && dirtyY >= 0
            && (long) dirtyX + dirtyWidth <= width
            && (long) dirtyY + dirtyHeight <= height
            && dirtyLenLong == actualLen;

        if (!isFull && !isPartial) {
            throw new IllegalArgumentException(
                "Corrupt overlay frame payload: expected " + fullLenLong + " or " + dirtyLenLong + " bytes, got " + actualLen
            );
        }

        byte[] rgba = new byte[actualLen];
        System.arraycopy(packet, HEADER_BYTES, rgba, 0, actualLen);
        return new RgbaFrame(width, height, dirtyX, dirtyY, dirtyWidth, dirtyHeight, rgba);
    }

    public static byte[] encodeRgbaFrame(RgbaFrame frame) {
        long fullLen = (long) frame.width() * (long) frame.height() * 4L;
        long dirtyLen = (long) frame.dirtyWidth() * (long) frame.dirtyHeight() * 4L;
        boolean isFull = frame.rgba().length == fullLen;
        boolean isPartial = frame.dirtyWidth() > 0
            && frame.dirtyHeight() > 0
            && frame.dirtyX() >= 0
            && frame.dirtyY() >= 0
            && (long) frame.dirtyX() + frame.dirtyWidth() <= frame.width()
            && (long) frame.dirtyY() + frame.dirtyHeight() <= frame.height()
            && frame.rgba().length == dirtyLen;
        if (!isFull && !isPartial) {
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
        return buildAuthMessage(
            token,
            mcVersion,
            loader,
            dev.loadmoder.companion.hotswap.HotSwapAgent.isEnhancedRedefinitionActive(),
            dev.loadmoder.companion.hotswap.HotSwapAgent.getJvmVendorLabel()
        );
    }

    public static String buildAuthMessage(
        String token,
        String mcVersion,
        String loader,
        boolean enhancedHotSwap,
        String jvmVendor
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "auth");
        obj.addProperty("token", token);
        if (mcVersion != null) obj.addProperty("mcVersion", mcVersion);
        if (loader != null) obj.addProperty("loader", loader);
        obj.addProperty("enhancedHotSwap", enhancedHotSwap);
        if (jvmVendor != null) obj.addProperty("jvmVendor", jvmVendor);
        return GSON.toJson(obj);
    }

    public static String buildContextMessage(GameContextGuard.ContextMode mode, String mcVersion, String loader, String worldName) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "game:context");
        obj.addProperty("mode", mode == GameContextGuard.ContextMode.IN_WORLD ? "in_world" : "homescreen");
        if (mcVersion != null) obj.addProperty("mcVersion", mcVersion);
        if (loader != null) obj.addProperty("loader", loader);
        if (worldName != null) obj.addProperty("worldName", worldName);
        obj.addProperty("enhancedHotSwap", dev.loadmoder.companion.hotswap.HotSwapAgent.isEnhancedRedefinitionActive());
        obj.addProperty("jvmVendor", dev.loadmoder.companion.hotswap.HotSwapAgent.getJvmVendorLabel());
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

    public record HudTelemetry(
        int fps,
        int screenWidth,
        int screenHeight,
        int memoryUsedMb,
        int memoryMaxMb,
        int memoryPercent,
        boolean inWorld,
        int x,
        int y,
        int z,
        String facing,
        String biome,
        String dimension,
        long day,
        String timeFormatted,
        boolean isDay,
        int pingMs,
        int entityCount
    ) {}

    public static String buildTelemetryMessage(int fps, int screenWidth, int screenHeight) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:telemetry");
        obj.addProperty("fps", fps);
        obj.addProperty("screenWidth", screenWidth);
        obj.addProperty("screenHeight", screenHeight);
        return GSON.toJson(obj);
    }

    public static String buildTelemetryMessage(HudTelemetry t) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:telemetry");
        obj.addProperty("fps", t.fps());
        obj.addProperty("screenWidth", t.screenWidth());
        obj.addProperty("screenHeight", t.screenHeight());
        obj.addProperty("memoryUsedMb", t.memoryUsedMb());
        obj.addProperty("memoryMaxMb", t.memoryMaxMb());
        obj.addProperty("memoryPercent", t.memoryPercent());
        obj.addProperty("inWorld", t.inWorld());
        if (t.inWorld()) {
            obj.addProperty("x", t.x());
            obj.addProperty("y", t.y());
            obj.addProperty("z", t.z());
            if (t.facing() != null) obj.addProperty("facing", t.facing());
            if (t.biome() != null) obj.addProperty("biome", t.biome());
            if (t.dimension() != null) obj.addProperty("dimension", t.dimension());
            obj.addProperty("day", t.day());
            if (t.timeFormatted() != null) obj.addProperty("timeFormatted", t.timeFormatted());
            obj.addProperty("isDay", t.isDay());
            obj.addProperty("pingMs", t.pingMs());
            obj.addProperty("entityCount", t.entityCount());
        }
        return GSON.toJson(obj);
    }

    public static String formatFacing(float yRot) {
        float norm = ((yRot % 360.0f) + 360.0f) % 360.0f;
        int idx = Math.round(norm / 45.0f) % 8;
        return switch (idx) {
            case 0 -> "S";
            case 1 -> "SW";
            case 2 -> "W";
            case 3 -> "NW";
            case 4 -> "N";
            case 5 -> "NE";
            case 6 -> "E";
            default -> "SE";
        };
    }

    public static String formatClockTime(long dayTime) {
        long wrapped = ((dayTime % 24000L) + 24000L) % 24000L;
        long shifted = (wrapped + 6000L) % 24000L;
        int hours = (int) (shifted / 1000L);
        int minutes = (int) (((shifted % 1000L) * 60L) / 1000L);
        return String.format("%02d:%02d", hours, minutes);
    }

    public static String formatRegistryName(String rawId) {
        if (rawId == null || rawId.isBlank()) return "Unknown";
        String pathPart = rawId.contains(":") ? rawId.substring(rawId.indexOf(':') + 1) : rawId;
        if ("overworld".equalsIgnoreCase(pathPart)) return "Overworld";
        if ("the_nether".equalsIgnoreCase(pathPart)) return "Nether";
        if ("the_end".equalsIgnoreCase(pathPart)) return "The End";
        String[] words = pathPart.replace('/', ' ').split("[_\\s]+");
        StringBuilder sb = new StringBuilder();
        for (String w : words) {
            if (w.isEmpty()) continue;
            if (!sb.isEmpty()) sb.append(' ');
            sb.append(Character.toUpperCase(w.charAt(0)));
            if (w.length() > 1) sb.append(w.substring(1).toLowerCase(java.util.Locale.ROOT));
        }
        return sb.isEmpty() ? pathPart : sb.toString();
    }

    public static String buildMouseMoveMessage(int x, int y, double xNorm, double yNorm) {
        JsonObject event = new JsonObject();
        event.addProperty("type", "mouseMove");
        event.addProperty("x", x);
        event.addProperty("y", y);
        event.addProperty("xNorm", xNorm);
        event.addProperty("yNorm", yNorm);
        return wrapInputEvent(event);
    }

    public static String buildMouseButtonMessage(
        boolean down,
        int x,
        int y,
        double xNorm,
        double yNorm,
        String button,
        int clickCount
    ) {
        JsonObject event = new JsonObject();
        event.addProperty("type", down ? "mouseDown" : "mouseUp");
        event.addProperty("x", x);
        event.addProperty("y", y);
        event.addProperty("xNorm", xNorm);
        event.addProperty("yNorm", yNorm);
        event.addProperty("button", button);
        event.addProperty("clickCount", clickCount);
        return wrapInputEvent(event);
    }

    public static String buildMouseWheelMessage(
        int x,
        int y,
        double xNorm,
        double yNorm,
        double deltaX,
        double deltaY
    ) {
        JsonObject event = new JsonObject();
        event.addProperty("type", "mouseWheel");
        event.addProperty("x", x);
        event.addProperty("y", y);
        event.addProperty("xNorm", xNorm);
        event.addProperty("yNorm", yNorm);
        event.addProperty("deltaX", Math.round(deltaX * 120.0));
        event.addProperty("deltaY", Math.round(deltaY * 120.0));
        return wrapInputEvent(event);
    }

    public static String buildKeyMessage(String type, String keyCode) {
        return buildKeyMessage(type, keyCode, List.of());
    }

    public static String buildKeyMessage(String type, String keyCode, List<String> modifiers) {
        JsonObject event = new JsonObject();
        event.addProperty("type", type);
        event.addProperty("keyCode", keyCode);
        if (modifiers != null && !modifiers.isEmpty()) {
            JsonArray arr = new JsonArray();
            for (String m : modifiers) {
                arr.add(m);
            }
            event.add("modifiers", arr);
        }
        return wrapInputEvent(event);
    }

    public static String buildHotswapResultMessage(
        String actionId,
        String target,
        boolean success,
        boolean requiresRestart,
        List<String> loadedModIds,
        boolean rolledBack,
        String error
    ) {
        return buildHotswapResultMessage(actionId, null, target, success, requiresRestart, loadedModIds, rolledBack, error);
    }

    public static String buildHotswapResultMessage(
        String actionId,
        String action,
        String target,
        boolean success,
        boolean requiresRestart,
        List<String> loadedModIds,
        boolean rolledBack,
        String error
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "hotswap:result");
        obj.addProperty("actionId", actionId);
        if (action != null && !action.isBlank()) obj.addProperty("action", action);
        if (target != null) obj.addProperty("target", target);
        obj.addProperty("success", success);
        obj.addProperty("requiresRestart", requiresRestart);
        if (loadedModIds != null && !loadedModIds.isEmpty()) {
            JsonArray arr = new JsonArray();
            for (String modId : loadedModIds) {
                arr.add(modId);
            }
            obj.add("loadedModIds", arr);
        }
        obj.addProperty("rolledBack", rolledBack);
        if (error != null) obj.addProperty("error", error);
        return GSON.toJson(obj);
    }

    public static String buildHotswapResultMessage(String actionId, boolean success, boolean rolledBack, String error) {
        return buildHotswapResultMessage(actionId, null, success, false, List.of(), rolledBack, error);
    }

    public static String buildRelaunchSpecMessage(dev.loadmoder.companion.hotswap.RuntimeRelauncher.LaunchSpec spec) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "minecraft:relaunch-spec");
        obj.addProperty("pid", spec.pid());
        obj.addProperty("javaExe", spec.javaExe());
        JsonArray vmArr = new JsonArray();
        for (String arg : spec.vmArgs()) {
            vmArr.add(arg);
        }
        obj.add("vmArgs", vmArr);
        obj.addProperty("classPath", spec.classPath());
        obj.addProperty("mainClass", spec.mainClass());
        JsonArray gameArr = new JsonArray();
        for (String arg : spec.gameArgs()) {
            gameArr.add(arg);
        }
        obj.add("gameArgs", gameArr);
        obj.addProperty("workDir", spec.workDir());
        return GSON.toJson(obj);
    }

    public static String buildConfigSyncMessage(
        boolean pauseOnOpen,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind
    ) {
        return buildConfigSyncMessage(pauseOnOpen, keybind, null);
    }

    public static String buildConfigSyncMessage(
        boolean pauseOnOpen,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind,
        dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:config-sync");
        obj.addProperty("pauseOnOpen", pauseOnOpen);
        if (keybind != null) {
            JsonObject kb = new JsonObject();
            kb.addProperty("key", keybind.key());
            kb.addProperty("shift", keybind.shift());
            kb.addProperty("ctrl", keybind.ctrl());
            kb.addProperty("alt", keybind.alt());
            obj.add("keybind", kb);
        }
        if (hudConfig != null) {
            JsonObject hc = new JsonObject();
            hc.addProperty("pinned", hudConfig.pinned());
            hc.addProperty("position", hudConfig.position());
            hc.addProperty("compact", hudConfig.compact());
            hc.addProperty("showFps", hudConfig.showFps());
            hc.addProperty("showCoords", hudConfig.showCoords());
            hc.addProperty("showBiome", hudConfig.showBiome());
            hc.addProperty("showMemory", hudConfig.showMemory());
            hc.addProperty("showClock", hudConfig.showClock());
            hc.addProperty("showPing", hudConfig.showPing());
            obj.add("hudConfig", hc);
        }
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
