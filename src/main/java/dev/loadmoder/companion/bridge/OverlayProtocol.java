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
    }

    public static RgbaFrame decodeRgbaFrame(byte[] packet) {
        return decodeRgbaFrame(packet, 0, packet == null ? 0 : packet.length);
    }

    public static RgbaFrame decodeRgbaFrame(byte[] packet, int offset, int length) {
        if (packet == null || offset < 0 || length < HEADER_BYTES || offset + length > packet.length) {
            throw new IllegalArgumentException("Overlay frame packet too short");
        }
        for (int i = 0; i < MAGIC.length; i++) {
            if (packet[offset + i] != MAGIC[i]) {
                throw new IllegalArgumentException("Invalid overlay frame magic header");
            }
        }

        ByteBuffer buf = ByteBuffer.wrap(packet, offset + 4, HEADER_BYTES - 4).order(ByteOrder.BIG_ENDIAN);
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
        int actualLen = length - HEADER_BYTES;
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
        System.arraycopy(packet, offset + HEADER_BYTES, rgba, 0, actualLen);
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
        return buildContextMessage(mode, mcVersion, loader, worldName, null);
    }

    public static String buildContextMessage(
        GameContextGuard.ContextMode mode,
        String mcVersion,
        String loader,
        String worldName,
        dev.loadmoder.companion.compat.WorldScopeResolver.WorldScope scope
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "game:context");
        obj.addProperty("mode", mode == GameContextGuard.ContextMode.IN_WORLD ? "in_world" : "homescreen");
        if (mcVersion != null) obj.addProperty("mcVersion", mcVersion);
        if (loader != null) obj.addProperty("loader", loader);
        String effectiveName = (worldName != null && !worldName.isBlank())
            ? worldName
            : (scope != null && scope.isPresent() ? scope.worldLabel() : null);
        if (effectiveName != null && !effectiveName.isBlank()) obj.addProperty("worldName", effectiveName);
        if (scope != null && scope.isPresent()) {
            obj.addProperty("worldKey", scope.worldKey());
            obj.addProperty("worldLabel", scope.worldLabel());
            obj.addProperty("scopeKind", scope.scopeKind());
            if (scope.xaeroDirHint() != null && !scope.xaeroDirHint().isBlank()) {
                obj.addProperty("xaeroDirHint", scope.xaeroDirHint());
            }
        }
        obj.addProperty("enhancedHotSwap", dev.loadmoder.companion.hotswap.HotSwapAgent.isEnhancedRedefinitionActive());
        obj.addProperty("jvmVendor", dev.loadmoder.companion.hotswap.HotSwapAgent.getJvmVendorLabel());
        obj.addProperty("flashback", dev.loadmoder.companion.compat.FlashbackBridge.isInstalled());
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

    public static String buildRadialStateMessage(boolean open, boolean execute) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:radial-state");
        obj.addProperty("open", open);
        obj.addProperty("execute", execute);
        return GSON.toJson(obj);
    }

    public static String buildRadialActionMessage(String action) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:radial-action");
        obj.addProperty("action", action == null ? "" : action);
        return GSON.toJson(obj);
    }

    public static int[][] computeRadialSlotRects(int scaledW, int scaledH, int count) {
        int safeCount = Math.max(1, Math.min(8, count));
        int cx = scaledW / 2;
        int cy = scaledH / 2;
        int radiusX = Math.max(76, Math.min(108, scaledW / 5));
        int radiusY = Math.max(66, Math.min(90, scaledH / 4));
        int cardW = 78;
        int cardH = 20;
        int[][] rects = new int[safeCount][4];
        for (int i = 0; i < safeCount; i++) {
            double angle = -Math.PI / 2.0 + (i * Math.PI * 2.0) / safeCount;
            int px = cx + (int) Math.round(Math.cos(angle) * radiusX);
            int py = cy + (int) Math.round(Math.sin(angle) * radiusY);
            rects[i][0] = px - cardW / 2;
            rects[i][1] = py - cardH / 2;
            rects[i][2] = cardW;
            rects[i][3] = cardH;
        }
        return rects;
    }

    public static int hitTestRadialSlot(int scaledW, int scaledH, double mouseGuiX, double mouseGuiY, int count) {
        int[][] rects = computeRadialSlotRects(scaledW, scaledH, count);
        for (int i = 0; i < rects.length; i++) {
            int[] r = rects[i];
            if (mouseGuiX >= r[0] && mouseGuiX <= r[0] + r[2] && mouseGuiY >= r[1] && mouseGuiY <= r[1] + r[3]) {
                return i;
            }
        }
        return -1;
    }

    public static String formatRadialActionLabel(String actionId) {
        return formatRadialActionLabel(actionId, false);
    }

    public static String formatRadialActionLabel(String actionId, boolean flashbackActive) {
        if (actionId == null) return "Action";
        return switch (actionId) {
            case "record-toggle" -> flashbackActive ? "Flashback" : "Record";
            case "save-replay" -> flashbackActive ? "Add Marker" : "Quick Clip";
            case "screenshot" -> "Screenshots";
            case "privacy-toggle" -> "Privacy";
            case "mute-svc" -> "Mute Voice";
            case "reload-shaders" -> "Reload Shader";
            case "open-apps" -> "Open Apps";
            case "perf-toggle" -> "Perf Mode";
            case "open-mods" -> "Open Mods";
            case "open-media" -> "Media Hub";
            default -> actionId;
        };
    }

    public static String formatComboLabel(String keyLabel, boolean shift, boolean ctrl, boolean alt) {
        StringBuilder sb = new StringBuilder();
        if (ctrl) sb.append("Ctrl + ");
        if (alt) sb.append("Alt + ");
        if (shift) sb.append("Shift + ");
        sb.append(keyLabel == null || keyLabel.isBlank() ? "Not Bound" : keyLabel);
        return sb.toString();
    }

    public static String buildDisplayStateMessage(boolean fullscreen, int x, int y, int width, int height) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "game:display-state");
        obj.addProperty("fullscreen", fullscreen);
        obj.addProperty("x", x);
        obj.addProperty("y", y);
        obj.addProperty("width", width);
        obj.addProperty("height", height);
        return GSON.toJson(obj);
    }

    public record StreamChatEntry(
        String id,
        String platform,
        String author,
        int colorArgb,
        String text
    ) {}

    public record SyncedLyricLine(long timeMs, String text) {}

    public record ResolvedLyricWindow(String prevLine, String activeLine, String nextLine) {}

    public record MusicHudState(
        boolean active,
        boolean playing,
        String title,
        String artist,
        String source,
        String prevLine,
        String activeLine,
        String nextLine,
        long positionMs,
        long durationMs,
        long updatedAtMs,
        java.util.List<SyncedLyricLine> syncedLines
    ) {
        public MusicHudState(
            boolean active,
            boolean playing,
            String title,
            String artist,
            String source,
            String prevLine,
            String activeLine,
            String nextLine
        ) {
            this(active, playing, title, artist, source, prevLine, activeLine, nextLine, 0L, 0L, 0L, java.util.List.of());
        }

        public static MusicHudState empty() {
            return new MusicHudState(false, false, "", "", "smtc", "", "", "", 0L, 0L, 0L, java.util.List.of());
        }

        /**
         * Resolves the active lyric window locally on the client via O(log N) binary search,
         * eliminating 350ms WebSocket polling packets while keeping 60 FPS lyric timing accurate.
         */
        public ResolvedLyricWindow resolveLinesAt(long nowMs) {
            if (syncedLines == null || syncedLines.isEmpty()) {
                return new ResolvedLyricWindow(
                    prevLine == null ? "" : prevLine,
                    activeLine == null ? "" : activeLine,
                    nextLine == null ? "" : nextLine
                );
            }
            long elapsed = (playing && updatedAtMs > 0L) ? Math.max(0L, nowMs - updatedAtMs) : 0L;
            long pos = positionMs + elapsed;
            if (durationMs > 0L && pos > durationMs) {
                pos = durationMs;
            }
            int lo = 0;
            int hi = syncedLines.size() - 1;
            int activeIdx = -1;
            while (lo <= hi) {
                int mid = (lo + hi) >>> 1;
                if (syncedLines.get(mid).timeMs() <= pos) {
                    activeIdx = mid;
                    lo = mid + 1;
                } else {
                    hi = mid - 1;
                }
            }
            String prev = (activeIdx > 0) ? syncedLines.get(activeIdx - 1).text() : "";
            String cur = (activeIdx >= 0) ? syncedLines.get(activeIdx).text() : "";
            String next = (activeIdx + 1 < syncedLines.size()) ? syncedLines.get(activeIdx + 1).text() : "";
            return new ResolvedLyricWindow(
                prev == null ? "" : prev,
                cur == null ? "" : cur,
                next == null ? "" : next
            );
        }
    }

    public record ActiveWaypointTarget(
        boolean active,
        String id,
        String name,
        int x,
        int y,
        int z,
        String dimension,
        int colorArgb
    ) {
        public static ActiveWaypointTarget empty() {
            return new ActiveWaypointTarget(false, "", "", 0, 0, 0, "overworld", 0xFF10B981);
        }
    }

    public static String buildPlayerDeathMessage(int x, int y, int z, String dimension, String worldName) {
        return buildPlayerDeathMessage(x, y, z, dimension, worldName, null);
    }

    public static String buildPlayerDeathMessage(
        int x,
        int y,
        int z,
        String dimension,
        String worldName,
        String worldKey
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "world:player-death");
        obj.addProperty("x", x);
        obj.addProperty("y", y);
        obj.addProperty("z", z);
        obj.addProperty("dimension", dimension == null || dimension.isBlank() ? "overworld" : dimension);
        if (worldName != null && !worldName.isBlank()) {
            obj.addProperty("worldName", worldName);
        }
        if (worldKey != null && !worldKey.isBlank()) {
            obj.addProperty("worldKey", worldKey);
        }
        return GSON.toJson(obj);
    }

    public static String computeWaypointArrow(
        double playerX,
        double playerZ,
        float playerYawDeg,
        int wpX,
        int wpZ
    ) {
        double yawRad = Math.toRadians(playerYawDeg);
        double lookX = -Math.sin(yawRad);
        double lookZ = Math.cos(yawRad);
        double rightX = -lookZ;
        double rightZ = lookX;
        double dx = (wpX + 0.5) - playerX;
        double dz = (wpZ + 0.5) - playerZ;
        double fwdDot = dx * lookX + dz * lookZ;
        double rightDot = dx * rightX + dz * rightZ;
        double deg = (Math.toDegrees(Math.atan2(rightDot, fwdDot)) + 360.0) % 360.0;
        int sector = ((int) Math.round(deg / 45.0)) % 8;
        return switch (sector) {
            case 0 -> "↑";
            case 1 -> "↗";
            case 2 -> "→";
            case 3 -> "↘";
            case 4 -> "↓";
            case 5 -> "↙";
            case 6 -> "←";
            default -> "↖";
        };
    }

    public static int parseHexColorArgb(String hex, int fallbackArgb) {
        if (hex == null) return fallbackArgb;
        String clean = hex.trim();
        if (clean.startsWith("#")) clean = clean.substring(1);
        if (clean.length() != 6) return fallbackArgb;
        try {
            int rgb = Integer.parseInt(clean, 16) & 0xFFFFFF;
            return 0xFF000000 | rgb;
        } catch (NumberFormatException ignored) {
            return fallbackArgb;
        }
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
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind,
        dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind radialKeybind
    ) {
        return buildConfigSyncMessage(pauseOnOpen, keybind, hudConfig, radialKeybind, null);
    }

    public static String buildConfigSyncMessage(
        boolean pauseOnOpen,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind,
        dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind radialKeybind,
        dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig privacyGuard
    ) {
        return buildConfigSyncMessage(pauseOnOpen, keybind, hudConfig, radialKeybind, privacyGuard, null);
    }

    public static String buildConfigSyncMessage(
        boolean pauseOnOpen,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind,
        dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind radialKeybind,
        dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig privacyGuard,
        dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig streamChatHud
    ) {
        return buildConfigSyncMessage(
            pauseOnOpen, keybind, hudConfig, radialKeybind, privacyGuard, streamChatHud, null, null, null, null, null
        );
    }

    public static String buildConfigSyncMessage(
        boolean pauseOnOpen,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind,
        dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind radialKeybind,
        dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig privacyGuard,
        dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig streamChatHud,
        dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig voiceHud,
        dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig musicHud,
        Boolean autoMuteGameMusic,
        dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig waypointHud,
        dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig chatHistory
    ) {
        return buildConfigSyncMessage(
            pauseOnOpen, keybind, hudConfig, radialKeybind, privacyGuard, streamChatHud, voiceHud,
            musicHud, autoMuteGameMusic, waypointHud, chatHistory, null, null
        );
    }

    public static String buildConfigSyncMessage(
        boolean pauseOnOpen,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind,
        dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind radialKeybind,
        dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig privacyGuard,
        dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig streamChatHud,
        dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig voiceHud,
        dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig musicHud,
        Boolean autoMuteGameMusic,
        dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig waypointHud,
        dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig chatHistory,
        Boolean overlayEnabled,
        Boolean world3dLyricsEnabled
    ) {
        return buildConfigSyncMessage(
            pauseOnOpen, keybind, hudConfig, radialKeybind, privacyGuard, streamChatHud, voiceHud,
            musicHud, autoMuteGameMusic, waypointHud, chatHistory, overlayEnabled, world3dLyricsEnabled,
            null, null, null
        );
    }

    public static String buildConfigSyncMessage(
        boolean pauseOnOpen,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind,
        dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig,
        dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind radialKeybind,
        dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig privacyGuard,
        dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig streamChatHud,
        dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig voiceHud,
        dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig musicHud,
        Boolean autoMuteGameMusic,
        dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig waypointHud,
        dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig chatHistory,
        Boolean overlayEnabled,
        Boolean world3dLyricsEnabled,
        String powerProfile,
        String overlayRenderMode,
        String blurMode
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "overlay:config-sync");
        obj.addProperty("pauseOnOpen", pauseOnOpen);
        if (overlayEnabled != null) {
            obj.addProperty("overlayEnabled", overlayEnabled);
        }
        if (world3dLyricsEnabled != null) {
            obj.addProperty("world3dLyricsEnabled", world3dLyricsEnabled);
        }
        if (powerProfile != null && !powerProfile.isBlank()) {
            obj.addProperty("powerProfile", powerProfile.trim().toLowerCase(java.util.Locale.ROOT));
        }
        if (overlayRenderMode != null && !overlayRenderMode.isBlank()) {
            obj.addProperty("overlayRenderMode", overlayRenderMode.trim().toLowerCase(java.util.Locale.ROOT));
        }
        if (blurMode != null && !blurMode.isBlank()) {
            obj.addProperty("blurMode", blurMode.trim().toLowerCase(java.util.Locale.ROOT));
        }
        if (keybind != null) {
            JsonObject kb = new JsonObject();
            kb.addProperty("key", keybind.key());
            kb.addProperty("shift", keybind.shift());
            kb.addProperty("ctrl", keybind.ctrl());
            kb.addProperty("alt", keybind.alt());
            obj.add("keybind", kb);
        }
        if (radialKeybind != null) {
            JsonObject rkb = new JsonObject();
            rkb.addProperty("key", radialKeybind.key());
            rkb.addProperty("shift", radialKeybind.shift());
            rkb.addProperty("ctrl", radialKeybind.ctrl());
            rkb.addProperty("alt", radialKeybind.alt());
            obj.add("radialKeybind", rkb);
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
        if (streamChatHud != null) {
            JsonObject sc = new JsonObject();
            sc.addProperty("pinned", streamChatHud.pinned());
            sc.addProperty("position", streamChatHud.position());
            sc.addProperty("compact", streamChatHud.compact());
            sc.addProperty("maxMessages", streamChatHud.maxMessages());
            obj.add("streamChatHud", sc);
        }
        if (voiceHud != null) {
            JsonObject vh = new JsonObject();
            vh.addProperty("pinned", voiceHud.pinned());
            vh.addProperty("position", voiceHud.position());
            vh.addProperty("compact", voiceHud.compact());
            vh.addProperty("showGroup", voiceHud.showGroup());
            vh.addProperty("showSpeakers", voiceHud.showSpeakers());
            obj.add("voiceHud", vh);
        }
        if (musicHud != null) {
            JsonObject mh = new JsonObject();
            mh.addProperty("pinned", musicHud.pinned());
            mh.addProperty("position", musicHud.position());
            mh.addProperty("compact", musicHud.compact());
            mh.addProperty("showLyrics", musicHud.showLyrics());
            mh.addProperty("style", musicHud.style());
            mh.addProperty("world3dMode", musicHud.world3dMode());
            mh.addProperty("scale", musicHud.scale());
            mh.addProperty("maxWidth", musicHud.maxWidth());
            obj.add("musicHud", mh);
        }
        if (autoMuteGameMusic != null) {
            obj.addProperty("autoMuteGameMusic", autoMuteGameMusic);
        }
        if (privacyGuard != null) {
            JsonObject pg = new JsonObject();
            pg.addProperty("enabled", privacyGuard.enabled());
            pg.addProperty("censorCoords", privacyGuard.censorCoords());
            pg.addProperty("censorServerIp", privacyGuard.censorServerIp());
            pg.addProperty("censorWorldName", privacyGuard.censorWorldName());
            pg.addProperty("censorChatAndPlayers", privacyGuard.censorChatAndPlayers());
            obj.add("privacyGuard", pg);
        }
        if (waypointHud != null) {
            JsonObject wh = new JsonObject();
            wh.addProperty("pinned", waypointHud.pinned());
            wh.addProperty("position", waypointHud.position());
            wh.addProperty("compact", waypointHud.compact());
            wh.addProperty("autoDeathPin", waypointHud.autoDeathPin());
            wh.addProperty("activeWaypointId", waypointHud.activeWaypointId());
            obj.add("waypointHud", wh);
        }
        if (chatHistory != null) {
            JsonObject ch = new JsonObject();
            ch.addProperty("mentionAlertEnabled", chatHistory.mentionAlertEnabled());
            JsonArray kwArr = new JsonArray();
            if (chatHistory.mentionKeywords() != null) {
                for (String kw : chatHistory.mentionKeywords()) {
                    kwArr.add(kw);
                }
            }
            ch.add("mentionKeywords", kwArr);
            obj.add("chatHistory", ch);
        }
        return GSON.toJson(obj);
    }

    public static String buildCompatCapabilitiesMessage(
        dev.loadmoder.companion.compat.GraphicsCompatDetector.DetectedGraphicsStack stack
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "compat:capabilities");
        JsonObject caps = new JsonObject();
        caps.addProperty("modMenu", stack.modMenu());
        caps.addProperty("iris", stack.iris());
        caps.addProperty("oculus", stack.oculus());
        caps.addProperty("optifine", stack.optifine());
        caps.addProperty("litematica", stack.litematica());
        caps.addProperty("simpleVoiceChat", stack.voicechat());
        caps.addProperty("melody", stack.melody());
        caps.addProperty("xaeroMinimap", stack.xaeroMinimap());
        caps.addProperty("xaeroWorldMap", stack.xaeroWorldMap());
        caps.addProperty("controlling", stack.controlling());
        caps.addProperty("searchables", stack.searchables());
        caps.addProperty("spark", stack.spark());
        caps.addProperty("flashback", stack.flashback());
        obj.add("capabilities", caps);
        return GSON.toJson(obj);
    }

    public static String buildGraphicsStatusMessage(
        String requestId,
        dev.loadmoder.companion.compat.GraphicsCompatDetector.DetectedGraphicsStack stack
    ) {
        return buildGraphicsStatusMessage(
            requestId,
            stack,
            dev.loadmoder.companion.compat.GraphicsCompatDetector.LiveShaderState.unknown()
        );
    }

    public static String buildGraphicsStatusMessage(
        String requestId,
        dev.loadmoder.companion.compat.GraphicsCompatDetector.DetectedGraphicsStack stack,
        dev.loadmoder.companion.compat.GraphicsCompatDetector.LiveShaderState liveShader
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "graphics:status");
        obj.addProperty("requestId", requestId == null ? "" : requestId);
        JsonObject st = new JsonObject();
        st.addProperty("sodium", stack.sodium());
        st.addProperty("embeddium", stack.embeddium());
        st.addProperty("rubidium", stack.rubidium());
        st.addProperty("iris", stack.iris());
        st.addProperty("oculus", stack.oculus());
        st.addProperty("optifine", stack.optifine());
        st.addProperty("vulkanMod", stack.vulkanMod());
        st.addProperty("modMenu", stack.modMenu());
        st.addProperty("litematica", stack.litematica());
        st.addProperty("controlling", stack.controlling());
        st.addProperty("searchables", stack.searchables());
        st.addProperty("voicechat", stack.voicechat());
        st.addProperty("melody", stack.melody());
        st.addProperty("xaeroMinimap", stack.xaeroMinimap());
        st.addProperty("xaeroWorldMap", stack.xaeroWorldMap());
        st.addProperty("spark", stack.spark());
        st.addProperty("flashback", stack.flashback());
        st.addProperty("summaryLabel", stack.summaryLabel());
        if (liveShader != null && liveShader.known()) {
            st.addProperty("shaderStateKnown", true);
            st.addProperty("shadersEnabled", liveShader.enabled());
            st.addProperty("activeShaderPack", liveShader.activePack() == null ? "" : liveShader.activePack());
        } else {
            st.addProperty("shaderStateKnown", false);
        }
        obj.add("stack", st);
        return GSON.toJson(obj);
    }

    public static String buildSvcStateMessage(
        String requestId,
        dev.loadmoder.companion.compat.SimpleVoiceChatBridge.SvcStateSnapshot snap
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "svc:state");
        if (requestId != null && !requestId.isBlank()) {
            obj.addProperty("requestId", requestId);
        }
        obj.add("state", dev.loadmoder.companion.compat.SimpleVoiceChatBridge.toStateJson(snap));
        return GSON.toJson(obj);
    }

    public static String buildFlashbackStateMessage(
        String requestId,
        dev.loadmoder.companion.compat.FlashbackBridge.FlashbackStateSnapshot snap
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "flashback:state");
        if (requestId != null && !requestId.isBlank()) {
            obj.addProperty("requestId", requestId);
        }
        obj.add("state", dev.loadmoder.companion.compat.FlashbackBridge.toStateJson(snap));
        return GSON.toJson(obj);
    }

    public static String buildOpenConfigResultMessage(
        String requestId,
        String modId,
        boolean success,
        String error
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", "mods:open-config-result");
        if (requestId != null) obj.addProperty("requestId", requestId);
        obj.addProperty("modId", modId == null ? "" : modId);
        obj.addProperty("success", success);
        if (error != null && !error.isBlank()) obj.addProperty("error", error);
        return GSON.toJson(obj);
    }

    public static String buildSimpleResultMessage(
        String type,
        String requestId,
        boolean success,
        String error
    ) {
        JsonObject obj = new JsonObject();
        obj.addProperty("type", type);
        obj.addProperty("requestId", requestId == null ? "" : requestId);
        obj.addProperty("success", success);
        if (error != null && !error.isBlank()) obj.addProperty("error", error);
        return GSON.toJson(obj);
    }

    public static boolean isWorld3dLyricsFastActive(
        boolean overlayActive,
        boolean world3dLyricsEnabled,
        dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig musicHudCfg,
        MusicHudState music
    ) {
        if (!overlayActive || !world3dLyricsEnabled || musicHudCfg == null || !musicHudCfg.pinned()) {
            return false;
        }
        return "world3d".equalsIgnoreCase(musicHudCfg.style())
            && music != null
            && music.active()
            && music.title() != null
            && !music.title().isBlank();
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
