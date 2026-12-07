package dev.loadmoder.companion.config;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.blaze3d.platform.InputConstants;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Shared atomic JSON configuration (~/.loadmoder/overlay-config.json) synced 2-way
 * between LoadModer Desktop and Companion Mod (keybind, performance, & graphics compatibility).
 */
public final class OverlayClientConfig {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    public enum GpuUploadMode {
        DIRECT_SUBRECT("Direct Sub-Rect (Cepat)"),
        SAFE_FULL("Safe Full Upload");

        private final String label;
        GpuUploadMode(String label) { this.label = label; }
        public String label() { return label; }
    }

    public enum ShaderCompatMode {
        AUTO("Otomatis"),
        SAFE_POST_HUD("Safe HUD (Iris/Oculus)");

        private final String label;
        ShaderCompatMode(String label) { this.label = label; }
        public String label() { return label; }
    }

    public record OverlayKeybind(String key, boolean shift, boolean ctrl, boolean alt) {
        public static OverlayKeybind defaultBind() {
            return new OverlayKeybind("Tab", true, false, false);
        }

        public String displayLabel() {
            StringBuilder sb = new StringBuilder();
            if (ctrl) sb.append("Ctrl+");
            if (alt) sb.append("Alt+");
            if (shift) sb.append("Shift+");
            sb.append(key == null || key.isBlank() ? "Tab" : key);
            return sb.toString();
        }

        public boolean matches(int inputKey, boolean shiftDown, boolean ctrlDown, boolean altDown) {
            int expected = OverlayClientConfig.resolveInputConstant(key);
            if (expected < 0 || inputKey != expected) {
                return false;
            }
            // If the bound key itself is a modifier key (e.g. RightShift), don't fail on its own modifier flag
            boolean isShiftKey = "LeftShift".equalsIgnoreCase(key) || "RightShift".equalsIgnoreCase(key);
            boolean isCtrlKey = "LeftCtrl".equalsIgnoreCase(key) || "RightCtrl".equalsIgnoreCase(key);
            boolean isAltKey = "LeftAlt".equalsIgnoreCase(key) || "RightAlt".equalsIgnoreCase(key);

            boolean shiftOk = isShiftKey || (shift == shiftDown);
            boolean ctrlOk = isCtrlKey || (ctrl == ctrlDown);
            boolean altOk = isAltKey || (alt == altDown);
            return shiftOk && ctrlOk && altOk;
        }
    }

    public record HudPinConfig(
        boolean pinned,
        String position,
        boolean compact,
        boolean showFps,
        boolean showCoords,
        boolean showBiome,
        boolean showMemory,
        boolean showClock,
        boolean showPing
    ) {
        public static HudPinConfig defaultConfig() {
            return new HudPinConfig(false, "top-left", true, true, true, true, true, true, true);
        }

        public static String normalizePosition(String raw) {
            if (raw == null) return "top-left";
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "top-right", "bottom-left", "bottom-right" -> raw.trim().toLowerCase(Locale.ROOT);
                default -> "top-left";
            };
        }
    }

    private static final OverlayClientConfig INSTANCE = new OverlayClientConfig();

    private OverlayKeybind keybind = OverlayKeybind.defaultBind();
    private HudPinConfig hudConfig = HudPinConfig.defaultConfig();
    private boolean pauseOnOpen = true;
    private boolean overlayEnabled = true;
    private GpuUploadMode gpuUploadMode = GpuUploadMode.DIRECT_SUBRECT;
    private ShaderCompatMode shaderCompatMode = ShaderCompatMode.AUTO;
    private int frameQueueLimit = 4;
    private boolean showDebugHud = false;

    private final Path configPath;

    private OverlayClientConfig() {
        this(Path.of(System.getProperty("user.home"), ".loadmoder", "overlay-config.json"));
    }

    public OverlayClientConfig(Path configPath) {
        this.configPath = configPath;
        load();
    }

    public static OverlayClientConfig getInstance() {
        return INSTANCE;
    }

    public synchronized OverlayKeybind getKeybind() { return keybind; }
    public synchronized HudPinConfig getHudConfig() { return hudConfig; }
    public synchronized boolean isPauseOnOpen() { return pauseOnOpen; }
    public synchronized boolean isOverlayEnabled() { return overlayEnabled; }
    public synchronized GpuUploadMode getGpuUploadMode() { return gpuUploadMode; }
    public synchronized ShaderCompatMode getShaderCompatMode() { return shaderCompatMode; }
    public synchronized int getFrameQueueLimit() { return frameQueueLimit; }
    public synchronized boolean isShowDebugHud() { return showDebugHud; }

    public synchronized void setKeybind(OverlayKeybind next) {
        if (next != null && next.key() != null && !next.key().isBlank()) {
            this.keybind = next;
        }
    }

    public synchronized void setHudConfig(HudPinConfig next) {
        if (next != null) {
            this.hudConfig = new HudPinConfig(
                next.pinned(),
                HudPinConfig.normalizePosition(next.position()),
                next.compact(),
                next.showFps(),
                next.showCoords(),
                next.showBiome(),
                next.showMemory(),
                next.showClock(),
                next.showPing()
            );
        }
    }

    public synchronized void setPauseOnOpen(boolean value) { this.pauseOnOpen = value; }
    public synchronized void setOverlayEnabled(boolean value) { this.overlayEnabled = value; }
    public synchronized void setGpuUploadMode(GpuUploadMode mode) {
        if (mode != null) this.gpuUploadMode = mode;
    }
    public synchronized void setShaderCompatMode(ShaderCompatMode mode) {
        if (mode != null) this.shaderCompatMode = mode;
    }
    public synchronized void setFrameQueueLimit(int limit) {
        if (limit <= 2) this.frameQueueLimit = 2;
        else if (limit <= 4) this.frameQueueLimit = 4;
        else this.frameQueueLimit = 8;
    }
    public synchronized void setShowDebugHud(boolean value) { this.showDebugHud = value; }

    public synchronized void load() {
        if (!Files.isRegularFile(configPath)) {
            return;
        }
        try {
            String raw = Files.readString(configPath, StandardCharsets.UTF_8);
            JsonObject root = JsonParser.parseString(raw).getAsJsonObject();
            if (root.has("pauseOnOpen")) {
                pauseOnOpen = root.get("pauseOnOpen").getAsBoolean();
            }
            if (root.has("overlayEnabled")) {
                overlayEnabled = root.get("overlayEnabled").getAsBoolean();
            }
            if (root.has("gpuUploadMode")) {
                try {
                    gpuUploadMode = GpuUploadMode.valueOf(root.get("gpuUploadMode").getAsString());
                } catch (IllegalArgumentException ignored) {}
            }
            if (root.has("shaderCompatMode")) {
                try {
                    shaderCompatMode = ShaderCompatMode.valueOf(root.get("shaderCompatMode").getAsString());
                } catch (IllegalArgumentException ignored) {}
            }
            if (root.has("frameQueueLimit")) {
                setFrameQueueLimit(root.get("frameQueueLimit").getAsInt());
            }
            if (root.has("showDebugHud")) {
                showDebugHud = root.get("showDebugHud").getAsBoolean();
            }
            if (root.has("keybind") && root.get("keybind").isJsonObject()) {
                JsonObject kb = root.getAsJsonObject("keybind");
                String key = kb.has("key") ? kb.get("key").getAsString() : "Tab";
                boolean shift = kb.has("shift") && kb.get("shift").getAsBoolean();
                boolean ctrl = kb.has("ctrl") && kb.get("ctrl").getAsBoolean();
                boolean alt = kb.has("alt") && kb.get("alt").getAsBoolean();
                keybind = new OverlayKeybind(key, shift, ctrl, alt);
            }
            if (root.has("hudConfig") && root.get("hudConfig").isJsonObject()) {
                JsonObject hc = root.getAsJsonObject("hudConfig");
                hudConfig = new HudPinConfig(
                    hc.has("pinned") && hc.get("pinned").getAsBoolean(),
                    HudPinConfig.normalizePosition(hc.has("position") ? hc.get("position").getAsString() : "top-left"),
                    !hc.has("compact") || hc.get("compact").getAsBoolean(),
                    !hc.has("showFps") || hc.get("showFps").getAsBoolean(),
                    !hc.has("showCoords") || hc.get("showCoords").getAsBoolean(),
                    !hc.has("showBiome") || hc.get("showBiome").getAsBoolean(),
                    !hc.has("showMemory") || hc.get("showMemory").getAsBoolean(),
                    !hc.has("showClock") || hc.get("showClock").getAsBoolean(),
                    !hc.has("showPing") || hc.get("showPing").getAsBoolean()
                );
            }
        } catch (Exception ex) {
            LOGGER.warn("Failed to read overlay-config.json, using defaults: {}", ex.getMessage());
        }
    }

    public synchronized void save() {
        try {
            Files.createDirectories(configPath.getParent());
            JsonObject root = new JsonObject();
            root.addProperty("pauseOnOpen", pauseOnOpen);
            root.addProperty("overlayEnabled", overlayEnabled);
            root.addProperty("gpuUploadMode", gpuUploadMode.name());
            root.addProperty("shaderCompatMode", shaderCompatMode.name());
            root.addProperty("frameQueueLimit", frameQueueLimit);
            root.addProperty("showDebugHud", showDebugHud);

            JsonObject kb = new JsonObject();
            kb.addProperty("key", keybind.key());
            kb.addProperty("shift", keybind.shift());
            kb.addProperty("ctrl", keybind.ctrl());
            kb.addProperty("alt", keybind.alt());
            root.add("keybind", kb);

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
            root.add("hudConfig", hc);

            Path tmp = configPath.resolveSibling(configPath.getFileName() + ".tmp");
            Files.writeString(tmp, GSON.toJson(root) + "\n", StandardCharsets.UTF_8);
            Files.move(tmp, configPath, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (Exception ex) {
            try {
                Path tmp = configPath.resolveSibling(configPath.getFileName() + ".tmp");
                if (Files.exists(tmp)) {
                    Files.move(tmp, configPath, StandardCopyOption.REPLACE_EXISTING);
                }
            } catch (Exception ignored) {}
            LOGGER.warn("Failed to save overlay-config.json: {}", ex.getMessage());
        }
    }

    private static final Map<String, Integer> KEY_TO_CODE = new LinkedHashMap<>();
    private static final Map<Integer, String> CODE_TO_KEY = new LinkedHashMap<>();

    static {
        register("Tab", InputConstants.KEY_TAB);
        register("Insert", InputConstants.KEY_INSERT);
        register("Home", InputConstants.KEY_HOME);
        register("End", InputConstants.KEY_END);
        register("PageUp", InputConstants.KEY_PAGEUP);
        register("PageDown", InputConstants.KEY_PAGEDOWN);
        register("RightShift", InputConstants.KEY_RSHIFT);
        register("LeftShift", InputConstants.KEY_LSHIFT);
        register("RightCtrl", InputConstants.KEY_RCONTROL);
        register("LeftCtrl", InputConstants.KEY_LCONTROL);
        register("RightAlt", InputConstants.KEY_RALT);
        register("LeftAlt", InputConstants.KEY_LALT);
        register("Grave", InputConstants.KEY_GRAVE);
        register("Minus", InputConstants.KEY_MINUS);
        register("Equal", InputConstants.KEY_EQUALS);
        register("BracketLeft", InputConstants.KEY_LBRACKET);
        register("BracketRight", InputConstants.KEY_RBRACKET);
        register("Backslash", InputConstants.KEY_BACKSLASH);
        register("Semicolon", InputConstants.KEY_SEMICOLON);
        register("Comma", InputConstants.KEY_COMMA);
        register("Period", InputConstants.KEY_PERIOD);
        register("Slash", InputConstants.KEY_SLASH);
        register("F1", InputConstants.KEY_F1);
        register("F2", InputConstants.KEY_F2);
        register("F3", InputConstants.KEY_F3);
        register("F4", InputConstants.KEY_F4);
        register("F5", InputConstants.KEY_F5);
        register("F6", InputConstants.KEY_F6);
        register("F7", InputConstants.KEY_F7);
        register("F8", InputConstants.KEY_F8);
        register("F9", InputConstants.KEY_F9);
        register("F10", InputConstants.KEY_F10);
        register("F11", InputConstants.KEY_F11);
        register("F12", InputConstants.KEY_F12);
        register("A", InputConstants.KEY_A);
        register("B", InputConstants.KEY_B);
        register("C", InputConstants.KEY_C);
        register("D", InputConstants.KEY_D);
        register("E", InputConstants.KEY_E);
        register("F", InputConstants.KEY_F);
        register("G", InputConstants.KEY_G);
        register("H", InputConstants.KEY_H);
        register("I", InputConstants.KEY_I);
        register("J", InputConstants.KEY_J);
        register("K", InputConstants.KEY_K);
        register("L", InputConstants.KEY_L);
        register("M", InputConstants.KEY_M);
        register("N", InputConstants.KEY_N);
        register("O", InputConstants.KEY_O);
        register("P", InputConstants.KEY_P);
        register("Q", InputConstants.KEY_Q);
        register("R", InputConstants.KEY_R);
        register("S", InputConstants.KEY_S);
        register("T", InputConstants.KEY_T);
        register("U", InputConstants.KEY_U);
        register("V", InputConstants.KEY_V);
        register("W", InputConstants.KEY_W);
        register("X", InputConstants.KEY_X);
        register("Y", InputConstants.KEY_Y);
        register("Z", InputConstants.KEY_Z);
        register("0", InputConstants.KEY_0);
        register("1", InputConstants.KEY_1);
        register("2", InputConstants.KEY_2);
        register("3", InputConstants.KEY_3);
        register("4", InputConstants.KEY_4);
        register("5", InputConstants.KEY_5);
        register("6", InputConstants.KEY_6);
        register("7", InputConstants.KEY_7);
        register("8", InputConstants.KEY_8);
        register("9", InputConstants.KEY_9);
    }

    private static void register(String canonical, int inputConstant) {
        KEY_TO_CODE.put(canonical.toLowerCase(Locale.ROOT), inputConstant);
        CODE_TO_KEY.putIfAbsent(inputConstant, canonical);
    }

    public static int resolveInputConstant(String keyName) {
        if (keyName == null || keyName.isBlank()) return -1;
        return KEY_TO_CODE.getOrDefault(keyName.trim().toLowerCase(Locale.ROOT), -1);
    }

    public static String resolveCanonicalKeyName(int inputConstant) {
        return CODE_TO_KEY.get(inputConstant);
    }
}
