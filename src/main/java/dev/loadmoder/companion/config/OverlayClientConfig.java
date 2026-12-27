package dev.loadmoder.companion.config;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.blaze3d.platform.InputConstants;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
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
        DIRECT_SUBRECT("Direct Sub-Rect (Fast)", "Direct Sub-Rect (Cepat)"),
        SAFE_FULL("Safe Full Upload", "Safe Full Upload");

        private final String labelEn;
        private final String labelId;
        GpuUploadMode(String labelEn, String labelId) {
            this.labelEn = labelEn;
            this.labelId = labelId;
        }
        public String label() { return CompanionI18n.tr(labelEn, labelId); }
    }

    public enum ShaderCompatMode {
        AUTO("Automatic", "Otomatis"),
        SAFE_POST_HUD("Safe HUD (Iris/Oculus)", "Safe HUD (Iris/Oculus)");

        private final String labelEn;
        private final String labelId;
        ShaderCompatMode(String labelEn, String labelId) {
            this.labelEn = labelEn;
            this.labelId = labelId;
        }
        public String label() { return CompanionI18n.tr(labelEn, labelId); }
    }

    public enum PowerProfilePref {
        ECO("eco", "Ultra-Light (iGPU)"),
        BALANCED("balanced", "Balanced"),
        HIGH_END("high-end", "Full (High-End)"),
        CUSTOM("custom", "Custom");

        private final String wireId;
        private final String label;
        PowerProfilePref(String wireId, String label) {
            this.wireId = wireId;
            this.label = label;
        }
        public String wireId() { return wireId; }
        public String label() { return label; }

        public static PowerProfilePref fromWireId(String raw) {
            if (raw == null) return BALANCED;
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "eco", "ultra-light", "ultralight" -> ECO;
                case "high-end", "highend", "full" -> HIGH_END;
                case "custom" -> CUSTOM;
                default -> BALANCED;
            };
        }
    }

    public enum RenderModePref {
        AUTO("auto", "Auto (Native/OSR)", "Auto (Native/OSR)"),
        NATIVE("native", "Force Native", "Paksa Native"),
        OSR("osr", "Force OSR", "Paksa OSR");

        private final String wireId;
        private final String labelEn;
        private final String labelId;
        RenderModePref(String wireId, String labelEn, String labelId) {
            this.wireId = wireId;
            this.labelEn = labelEn;
            this.labelId = labelId;
        }
        public String wireId() { return wireId; }
        public String label() { return CompanionI18n.tr(labelEn, labelId); }

        public static RenderModePref fromWireId(String raw) {
            if (raw == null) return AUTO;
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "native" -> NATIVE;
                case "osr" -> OSR;
                default -> AUTO;
            };
        }
    }

    public enum BlurModePref {
        AUTO("auto", "Automatic", "Otomatis"),
        REDUCED("reduced", "Disable Blur (Light)", "Matikan Blur (Ringan)"),
        FULL("full", "Full Blur", "Aktifkan Penuh");

        private final String wireId;
        private final String labelEn;
        private final String labelId;
        BlurModePref(String wireId, String labelEn, String labelId) {
            this.wireId = wireId;
            this.labelEn = labelEn;
            this.labelId = labelId;
        }
        public String wireId() { return wireId; }
        public String label() { return CompanionI18n.tr(labelEn, labelId); }

        public static BlurModePref fromWireId(String raw) {
            if (raw == null) return AUTO;
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "reduced", "off" -> REDUCED;
                case "full" -> FULL;
                default -> AUTO;
            };
        }
    }

    public record OverlayKeybind(String key, boolean shift, boolean ctrl, boolean alt) {
        public static OverlayKeybind defaultBind() {
            return new OverlayKeybind("Tab", true, false, false);
        }

        public static OverlayKeybind defaultRadialBind() {
            return new OverlayKeybind("Q", false, false, true);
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

    public record StreamChatHudConfig(
        boolean pinned,
        String position,
        boolean compact,
        int maxMessages
    ) {
        public static StreamChatHudConfig defaultConfig() {
            return new StreamChatHudConfig(false, "bottom-right", true, 6);
        }

        public static int clampMaxMessages(int raw) {
            return Math.max(3, Math.min(10, raw));
        }
    }

    public record PrivacyGuardConfig(
        boolean enabled,
        boolean censorCoords,
        boolean censorServerIp,
        boolean censorWorldName,
        boolean censorChatAndPlayers
    ) {
        public static PrivacyGuardConfig defaultConfig() {
            return new PrivacyGuardConfig(false, true, true, true, false);
        }
    }

    public record VoiceHudConfig(
        boolean pinned,
        String position,
        boolean compact,
        boolean showGroup,
        boolean showSpeakers
    ) {
        public static VoiceHudConfig defaultConfig() {
            return new VoiceHudConfig(false, "bottom-left", true, true, true);
        }
    }

    public record MusicHudConfig(
        boolean pinned,
        String position,
        boolean compact,
        boolean showLyrics,
        String style,
        String world3dMode,
        float scale,
        String maxWidth
    ) {
        public MusicHudConfig(boolean pinned, String position, boolean compact, boolean showLyrics) {
            this(pinned, position, compact, showLyrics, "floating", "camera", 1.0f, "auto");
        }

        public MusicHudConfig(
            boolean pinned,
            String position,
            boolean compact,
            boolean showLyrics,
            String style,
            float scale,
            String maxWidth
        ) {
            this(pinned, position, compact, showLyrics, style, "camera", scale, maxWidth);
        }

        public static MusicHudConfig defaultConfig() {
            return new MusicHudConfig(false, "bottom-center", true, true, "floating", "camera", 1.0f, "auto");
        }

        public static String normalizePosition(String raw) {
            if (raw == null) return "bottom-center";
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right" ->
                    raw.trim().toLowerCase(Locale.ROOT);
                default -> "bottom-center";
            };
        }

        public static String normalizeStyle(String raw) {
            if (raw == null) return "floating";
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "floating", "world3d", "card" -> raw.trim().toLowerCase(Locale.ROOT);
                default -> "floating";
            };
        }

        public static String normalizeWorld3dMode(String raw) {
            if (raw == null) return "camera";
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "camera", "horizon", "overhead", "sky" -> raw.trim().toLowerCase(Locale.ROOT);
                default -> "camera";
            };
        }

        public static float clampScale(double raw) {
            if (!Double.isFinite(raw)) return 1.0f;
            double clamped = Math.max(0.75, Math.min(1.5, raw));
            return (float) (Math.round(clamped * 100.0) / 100.0);
        }

        public static String normalizeMaxWidth(String raw) {
            if (raw == null) return "auto";
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "compact", "medium", "wide", "auto" -> raw.trim().toLowerCase(Locale.ROOT);
                default -> "auto";
            };
        }
    }

    public record WaypointHudConfig(
        boolean pinned,
        String position,
        boolean compact,
        boolean autoDeathPin,
        String activeWaypointId
    ) {
        public static WaypointHudConfig defaultConfig() {
            return new WaypointHudConfig(false, "top-right", true, true, "");
        }
    }

    public record ChatHistoryConfig(
        boolean mentionAlertEnabled,
        List<String> mentionKeywords
    ) {
        public static ChatHistoryConfig defaultConfig() {
            return new ChatHistoryConfig(true, List.of());
        }
    }

    public static final List<String> DEFAULT_RADIAL_SLOTS = List.of(
        "record-toggle",
        "save-replay",
        "screenshot",
        "privacy-toggle",
        "mute-svc",
        "perf-toggle",
        "reload-shaders",
        "open-apps"
    );

    private static final OverlayClientConfig INSTANCE = new OverlayClientConfig();

    private volatile OverlayKeybind keybind = OverlayKeybind.defaultBind();
    private volatile OverlayKeybind radialKeybind = OverlayKeybind.defaultRadialBind();
    private volatile List<String> radialSlots = List.copyOf(DEFAULT_RADIAL_SLOTS);
    private volatile HudPinConfig hudConfig = HudPinConfig.defaultConfig();
    private volatile StreamChatHudConfig streamChatHud = StreamChatHudConfig.defaultConfig();
    private volatile VoiceHudConfig voiceHud = VoiceHudConfig.defaultConfig();
    private volatile MusicHudConfig musicHud = MusicHudConfig.defaultConfig();
    private volatile WaypointHudConfig waypointHud = WaypointHudConfig.defaultConfig();
    private volatile ChatHistoryConfig chatHistory = ChatHistoryConfig.defaultConfig();
    private volatile boolean autoMuteGameMusic = true;
    private volatile boolean world3dLyricsEnabled = false;
    private volatile PrivacyGuardConfig privacyGuard = PrivacyGuardConfig.defaultConfig();
    private volatile boolean pauseOnOpen = true;
    private volatile boolean overlayEnabled = true;
    private volatile PowerProfilePref powerProfile = PowerProfilePref.BALANCED;
    private volatile RenderModePref overlayRenderMode = RenderModePref.AUTO;
    private volatile BlurModePref blurMode = BlurModePref.AUTO;
    private volatile GpuUploadMode gpuUploadMode = GpuUploadMode.DIRECT_SUBRECT;
    private volatile ShaderCompatMode shaderCompatMode = ShaderCompatMode.AUTO;
    private volatile int frameQueueLimit = 4;
    private volatile boolean showDebugHud = false;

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

    // Lock-free volatile getters for render-thread reads without monitor contention
    public OverlayKeybind getKeybind() { return keybind; }
    public OverlayKeybind getRadialKeybind() { return radialKeybind; }
    public List<String> getRadialSlots() { return radialSlots; }
    public HudPinConfig getHudConfig() { return hudConfig; }
    public StreamChatHudConfig getStreamChatHud() { return streamChatHud; }
    public VoiceHudConfig getVoiceHud() { return voiceHud; }
    public MusicHudConfig getMusicHud() { return musicHud; }
    public WaypointHudConfig getWaypointHud() { return waypointHud; }
    public ChatHistoryConfig getChatHistory() { return chatHistory; }
    public boolean isAutoMuteGameMusic() { return autoMuteGameMusic; }
    public boolean isWorld3dLyricsEnabled() { return world3dLyricsEnabled; }
    public PrivacyGuardConfig getPrivacyGuard() { return privacyGuard; }
    public boolean isPauseOnOpen() { return pauseOnOpen; }
    public boolean isOverlayEnabled() { return overlayEnabled; }
    public PowerProfilePref getPowerProfile() { return powerProfile; }
    public RenderModePref getOverlayRenderMode() { return overlayRenderMode; }
    public BlurModePref getBlurMode() { return blurMode; }
    public GpuUploadMode getGpuUploadMode() { return gpuUploadMode; }
    public ShaderCompatMode getShaderCompatMode() { return shaderCompatMode; }
    public int getFrameQueueLimit() { return frameQueueLimit; }
    public boolean isShowDebugHud() { return showDebugHud; }

    public synchronized void setKeybind(OverlayKeybind next) {
        if (next != null && next.key() != null && !next.key().isBlank()) {
            this.keybind = next;
        }
    }

    public synchronized void setRadialKeybind(OverlayKeybind next) {
        if (next != null && next.key() != null && !next.key().isBlank()) {
            this.radialKeybind = next;
        }
    }

    public synchronized void setRadialSlots(List<String> next) {
        if (next == null || next.isEmpty()) return;
        List<String> normalized = new ArrayList<>(8);
        for (int i = 0; i < 8; i++) {
            String candidate = i < next.size() ? next.get(i) : null;
            if (candidate != null && !candidate.isBlank()) {
                normalized.add(candidate.trim());
            } else {
                normalized.add(DEFAULT_RADIAL_SLOTS.get(i));
            }
        }
        this.radialSlots = List.copyOf(normalized);
    }

    public synchronized void setPrivacyGuard(PrivacyGuardConfig next) {
        if (next != null) {
            this.privacyGuard = next;
        }
    }

    public synchronized void setVoiceHud(VoiceHudConfig next) {
        if (next != null) {
            this.voiceHud = new VoiceHudConfig(
                next.pinned(),
                HudPinConfig.normalizePosition(next.position()),
                next.compact(),
                next.showGroup(),
                next.showSpeakers()
            );
        }
    }

    public synchronized void setMusicHud(MusicHudConfig next) {
        if (next != null) {
            this.musicHud = new MusicHudConfig(
                next.pinned(),
                MusicHudConfig.normalizePosition(next.position()),
                next.compact(),
                next.showLyrics(),
                MusicHudConfig.normalizeStyle(next.style()),
                MusicHudConfig.normalizeWorld3dMode(next.world3dMode()),
                MusicHudConfig.clampScale(next.scale()),
                MusicHudConfig.normalizeMaxWidth(next.maxWidth())
            );
        }
    }

    public synchronized void setAutoMuteGameMusic(boolean enabled) {
        this.autoMuteGameMusic = enabled;
    }

    public synchronized void setWorld3dLyricsEnabled(boolean enabled) {
        this.world3dLyricsEnabled = enabled;
    }

    public Path getConfigPath() {
        return configPath;
    }

    public synchronized void setWaypointHud(WaypointHudConfig next) {
        if (next != null) {
            this.waypointHud = new WaypointHudConfig(
                next.pinned(),
                HudPinConfig.normalizePosition(next.position()),
                next.compact(),
                next.autoDeathPin(),
                next.activeWaypointId() == null ? "" : next.activeWaypointId().trim()
            );
        }
    }

    public synchronized void setChatHistory(ChatHistoryConfig next) {
        if (next != null) {
            List<String> cleaned = new ArrayList<>();
            if (next.mentionKeywords() != null) {
                for (String kw : next.mentionKeywords()) {
                    if (kw != null && !kw.isBlank()) {
                        cleaned.add(kw.trim());
                        if (cleaned.size() >= 16) break;
                    }
                }
            }
            this.chatHistory = new ChatHistoryConfig(next.mentionAlertEnabled(), List.copyOf(cleaned));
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

    public synchronized void setStreamChatHud(StreamChatHudConfig next) {
        if (next != null) {
            this.streamChatHud = new StreamChatHudConfig(
                next.pinned(),
                HudPinConfig.normalizePosition(next.position()),
                next.compact(),
                StreamChatHudConfig.clampMaxMessages(next.maxMessages())
            );
        }
    }

    public synchronized void setPauseOnOpen(boolean value) { this.pauseOnOpen = value; }
    public synchronized void setOverlayEnabled(boolean value) { this.overlayEnabled = value; }
    public synchronized void setPowerProfile(PowerProfilePref profile) {
        if (profile != null) this.powerProfile = profile;
    }
    public synchronized void setOverlayRenderMode(RenderModePref mode) {
        if (mode != null) this.overlayRenderMode = mode;
    }
    public synchronized void setBlurMode(BlurModePref mode) {
        if (mode != null) this.blurMode = mode;
    }
    public synchronized void setGpuUploadMode(GpuUploadMode mode) {
        if (mode != null) this.gpuUploadMode = mode;
    }
    public synchronized void setShaderCompatMode(ShaderCompatMode mode) {
        if (mode != null) this.shaderCompatMode = mode;
    }
    public synchronized void setFrameQueueLimit(int limit) {
        if (limit <= 2) this.frameQueueLimit = 2;
        else if (limit <= 4) this.frameQueueLimit = 4;
        else if (limit <= 6) this.frameQueueLimit = 6;
        else this.frameQueueLimit = 8;
    }
    public synchronized void setShowDebugHud(boolean value) { this.showDebugHud = value; }

    private static boolean hasPrimitive(JsonObject obj, String key) {
        if (obj == null || !obj.has(key)) return false;
        JsonElement el = obj.get(key);
        return el != null && el.isJsonPrimitive();
    }

    private static String optString(JsonObject obj, String key, String fallback) {
        if (!hasPrimitive(obj, key)) return fallback;
        try {
            return obj.get(key).getAsString();
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static boolean optBoolean(JsonObject obj, String key, boolean fallback) {
        if (!hasPrimitive(obj, key)) return fallback;
        try {
            return obj.get(key).getAsBoolean();
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static int optInt(JsonObject obj, String key, int fallback) {
        if (!hasPrimitive(obj, key)) return fallback;
        try {
            return obj.get(key).getAsInt();
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static double optDouble(JsonObject obj, String key, double fallback) {
        if (!hasPrimitive(obj, key)) return fallback;
        try {
            return obj.get(key).getAsDouble();
        } catch (Exception ignored) {
            return fallback;
        }
    }

    public synchronized void load() {
        if (!Files.isRegularFile(configPath)) {
            return;
        }
        try {
            String raw = Files.readString(configPath, StandardCharsets.UTF_8);
            JsonElement parsed = JsonParser.parseString(raw);
            if (parsed == null || !parsed.isJsonObject()) {
                return;
            }
            JsonObject root = parsed.getAsJsonObject();
            pauseOnOpen = optBoolean(root, "pauseOnOpen", pauseOnOpen);
            overlayEnabled = optBoolean(root, "overlayEnabled", overlayEnabled);
            if (hasPrimitive(root, "powerProfile")) {
                powerProfile = PowerProfilePref.fromWireId(optString(root, "powerProfile", "balanced"));
            }
            if (hasPrimitive(root, "overlayRenderMode")) {
                overlayRenderMode = RenderModePref.fromWireId(optString(root, "overlayRenderMode", "auto"));
            }
            if (hasPrimitive(root, "blurMode")) {
                blurMode = BlurModePref.fromWireId(optString(root, "blurMode", "auto"));
            }
            if (hasPrimitive(root, "gpuUploadMode")) {
                try {
                    gpuUploadMode = GpuUploadMode.valueOf(optString(root, "gpuUploadMode", gpuUploadMode.name()));
                } catch (IllegalArgumentException ignored) {}
            }
            if (hasPrimitive(root, "shaderCompatMode")) {
                try {
                    shaderCompatMode = ShaderCompatMode.valueOf(optString(root, "shaderCompatMode", shaderCompatMode.name()));
                } catch (IllegalArgumentException ignored) {}
            }
            if (hasPrimitive(root, "frameQueueLimit")) {
                setFrameQueueLimit(optInt(root, "frameQueueLimit", frameQueueLimit));
            }
            showDebugHud = optBoolean(root, "showDebugHud", showDebugHud);
            if (root.has("keybind") && root.get("keybind").isJsonObject()) {
                JsonObject kb = root.getAsJsonObject("keybind");
                String key = optString(kb, "key", "Tab");
                boolean shift = optBoolean(kb, "shift", false);
                boolean ctrl = optBoolean(kb, "ctrl", false);
                boolean alt = optBoolean(kb, "alt", false);
                keybind = new OverlayKeybind(key, shift, ctrl, alt);
            }
            if (root.has("radialKeybind") && root.get("radialKeybind").isJsonObject()) {
                JsonObject rkb = root.getAsJsonObject("radialKeybind");
                String key = optString(rkb, "key", "Q");
                boolean shift = optBoolean(rkb, "shift", false);
                boolean ctrl = optBoolean(rkb, "ctrl", false);
                boolean alt = optBoolean(rkb, "alt", false);
                radialKeybind = new OverlayKeybind(key, shift, ctrl, alt);
            }
            if (root.has("radialSlots") && root.get("radialSlots").isJsonArray()) {
                List<String> loaded = new ArrayList<>();
                for (JsonElement el : root.getAsJsonArray("radialSlots")) {
                    if (el != null && el.isJsonPrimitive()) {
                        loaded.add(el.getAsString());
                    }
                }
                setRadialSlots(loaded);
            }
            if (root.has("privacyGuard") && root.get("privacyGuard").isJsonObject()) {
                JsonObject pg = root.getAsJsonObject("privacyGuard");
                privacyGuard = new PrivacyGuardConfig(
                    optBoolean(pg, "enabled", false),
                    optBoolean(pg, "censorCoords", true),
                    optBoolean(pg, "censorServerIp", true),
                    optBoolean(pg, "censorWorldName", true),
                    optBoolean(pg, "censorChatAndPlayers", false)
                );
            }
            if (root.has("hudConfig") && root.get("hudConfig").isJsonObject()) {
                JsonObject hc = root.getAsJsonObject("hudConfig");
                hudConfig = new HudPinConfig(
                    optBoolean(hc, "pinned", false),
                    HudPinConfig.normalizePosition(optString(hc, "position", "top-left")),
                    optBoolean(hc, "compact", true),
                    optBoolean(hc, "showFps", true),
                    optBoolean(hc, "showCoords", true),
                    optBoolean(hc, "showBiome", true),
                    optBoolean(hc, "showMemory", true),
                    optBoolean(hc, "showClock", true),
                    optBoolean(hc, "showPing", true)
                );
            }
            if (root.has("streamChatHud") && root.get("streamChatHud").isJsonObject()) {
                JsonObject sc = root.getAsJsonObject("streamChatHud");
                streamChatHud = new StreamChatHudConfig(
                    optBoolean(sc, "pinned", false),
                    HudPinConfig.normalizePosition(optString(sc, "position", "bottom-right")),
                    optBoolean(sc, "compact", true),
                    StreamChatHudConfig.clampMaxMessages(optInt(sc, "maxMessages", 6))
                );
            }
            if (root.has("voiceHud") && root.get("voiceHud").isJsonObject()) {
                JsonObject vh = root.getAsJsonObject("voiceHud");
                voiceHud = new VoiceHudConfig(
                    optBoolean(vh, "pinned", false),
                    HudPinConfig.normalizePosition(optString(vh, "position", "bottom-left")),
                    optBoolean(vh, "compact", true),
                    optBoolean(vh, "showGroup", true),
                    optBoolean(vh, "showSpeakers", true)
                );
            }
            if (root.has("musicHud") && root.get("musicHud").isJsonObject()) {
                JsonObject mh = root.getAsJsonObject("musicHud");
                musicHud = new MusicHudConfig(
                    optBoolean(mh, "pinned", false),
                    MusicHudConfig.normalizePosition(optString(mh, "position", "bottom-center")),
                    optBoolean(mh, "compact", true),
                    optBoolean(mh, "showLyrics", true),
                    MusicHudConfig.normalizeStyle(optString(mh, "style", "floating")),
                    MusicHudConfig.normalizeWorld3dMode(optString(mh, "world3dMode", "camera")),
                    MusicHudConfig.clampScale(optDouble(mh, "scale", 1.0)),
                    MusicHudConfig.normalizeMaxWidth(optString(mh, "maxWidth", "auto"))
                );
            }
            autoMuteGameMusic = optBoolean(root, "autoMuteGameMusic", autoMuteGameMusic);
            world3dLyricsEnabled = optBoolean(root, "world3dLyricsEnabled", world3dLyricsEnabled);
            if (root.has("waypointHud") && root.get("waypointHud").isJsonObject()) {
                JsonObject wh = root.getAsJsonObject("waypointHud");
                waypointHud = new WaypointHudConfig(
                    optBoolean(wh, "pinned", false),
                    HudPinConfig.normalizePosition(optString(wh, "position", "top-right")),
                    optBoolean(wh, "compact", true),
                    optBoolean(wh, "autoDeathPin", true),
                    optString(wh, "activeWaypointId", "").trim()
                );
            }
            if (root.has("chatHistory") && root.get("chatHistory").isJsonObject()) {
                JsonObject ch = root.getAsJsonObject("chatHistory");
                List<String> kws = new ArrayList<>();
                if (ch.has("mentionKeywords") && ch.get("mentionKeywords").isJsonArray()) {
                    for (JsonElement el : ch.getAsJsonArray("mentionKeywords")) {
                        if (el != null && el.isJsonPrimitive()) {
                            String v = el.getAsString().trim();
                            if (!v.isEmpty()) kws.add(v);
                        }
                    }
                }
                setChatHistory(new ChatHistoryConfig(
                    optBoolean(ch, "mentionAlertEnabled", true),
                    kws
                ));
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
            root.addProperty("powerProfile", powerProfile.wireId());
            root.addProperty("overlayRenderMode", overlayRenderMode.wireId());
            root.addProperty("blurMode", blurMode.wireId());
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

            JsonObject rkb = new JsonObject();
            rkb.addProperty("key", radialKeybind.key());
            rkb.addProperty("shift", radialKeybind.shift());
            rkb.addProperty("ctrl", radialKeybind.ctrl());
            rkb.addProperty("alt", radialKeybind.alt());
            root.add("radialKeybind", rkb);

            JsonArray rsArr = new JsonArray();
            for (String slot : radialSlots) {
                rsArr.add(slot);
            }
            root.add("radialSlots", rsArr);

            JsonObject pg = new JsonObject();
            pg.addProperty("enabled", privacyGuard.enabled());
            pg.addProperty("censorCoords", privacyGuard.censorCoords());
            pg.addProperty("censorServerIp", privacyGuard.censorServerIp());
            pg.addProperty("censorWorldName", privacyGuard.censorWorldName());
            pg.addProperty("censorChatAndPlayers", privacyGuard.censorChatAndPlayers());
            root.add("privacyGuard", pg);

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

            JsonObject sc = new JsonObject();
            sc.addProperty("pinned", streamChatHud.pinned());
            sc.addProperty("position", streamChatHud.position());
            sc.addProperty("compact", streamChatHud.compact());
            sc.addProperty("maxMessages", streamChatHud.maxMessages());
            root.add("streamChatHud", sc);

            JsonObject vh = new JsonObject();
            vh.addProperty("pinned", voiceHud.pinned());
            vh.addProperty("position", voiceHud.position());
            vh.addProperty("compact", voiceHud.compact());
            vh.addProperty("showGroup", voiceHud.showGroup());
            vh.addProperty("showSpeakers", voiceHud.showSpeakers());
            root.add("voiceHud", vh);

            JsonObject mh = new JsonObject();
            mh.addProperty("pinned", musicHud.pinned());
            mh.addProperty("position", musicHud.position());
            mh.addProperty("compact", musicHud.compact());
            mh.addProperty("showLyrics", musicHud.showLyrics());
            mh.addProperty("style", musicHud.style());
            mh.addProperty("world3dMode", musicHud.world3dMode());
            mh.addProperty("scale", musicHud.scale());
            mh.addProperty("maxWidth", musicHud.maxWidth());
            root.add("musicHud", mh);
            root.addProperty("autoMuteGameMusic", autoMuteGameMusic);
            root.addProperty("world3dLyricsEnabled", world3dLyricsEnabled);

            JsonObject wh = new JsonObject();
            wh.addProperty("pinned", waypointHud.pinned());
            wh.addProperty("position", waypointHud.position());
            wh.addProperty("compact", waypointHud.compact());
            wh.addProperty("autoDeathPin", waypointHud.autoDeathPin());
            wh.addProperty("activeWaypointId", waypointHud.activeWaypointId());
            root.add("waypointHud", wh);

            JsonObject ch = new JsonObject();
            ch.addProperty("mentionAlertEnabled", chatHistory.mentionAlertEnabled());
            JsonArray kwArr = new JsonArray();
            for (String kw : chatHistory.mentionKeywords()) {
                kwArr.add(kw);
            }
            ch.add("mentionKeywords", kwArr);
            root.add("chatHistory", ch);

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
