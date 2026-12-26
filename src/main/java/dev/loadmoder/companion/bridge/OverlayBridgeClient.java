package dev.loadmoder.companion.bridge;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.Arrays;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

public final class OverlayBridgeClient implements WebSocket.Listener {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    public interface BridgeEventHandler {
        void onRgbaFrame(OverlayProtocol.RgbaFrame frame);
        void onAssetReloadRequested(String assetType);
        void onHotswapApplyRequested(
            String actionId,
            String action,
            String target,
            java.util.List<String> targetPaths,
            String oldTargetPath,
            boolean enable
        );
        void onOverlayConfigUpdated(
            boolean pauseOnOpen,
            dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind keybind
        );
        default void onHudConfigUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig hudConfig
        ) {}
        default void onStreamChatConfigUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig streamChatHud
        ) {}
        default void onVoiceHudConfigUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig voiceHud
        ) {}
        default void onMusicHudConfigUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig musicHud
        ) {}
        default void onMusicHudSynced(OverlayProtocol.MusicHudState state) {}
        default void onWaypointHudConfigUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig waypointHud
        ) {}
        default void onActiveWaypointSynced(OverlayProtocol.ActiveWaypointTarget target) {}
        default void onChatHistoryConfigUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig chatHistory
        ) {}
        default void onChatHistoryRequested(String requestId, String worldKey) {}
        default void onChatClearRequested(String worldKey) {}
        default void onServerInfoRequested(String requestId) {}
        default void onLagScanRequested(String requestId) {}
        default void onSparkCommandRequested(String requestId, String command) {}
        default void onAutoMuteGameMusicUpdated(boolean enabled) {}
        default void onSvcStateRequested(String requestId) {}
        default void onSvcActionRequested(
            String requestId,
            String action,
            Boolean boolVal,
            Double volumeVal,
            String playerUuid
        ) {}
        default void onFlashbackStateRequested(String requestId) {}
        default void onFlashbackActionRequested(String requestId, String action, JsonObject payload) {}
        default void onMusicPlaybackStateUpdated(boolean playing, boolean autoMuteGameMusic) {}
        default void onStreamChatSync(
            java.util.List<OverlayProtocol.StreamChatEntry> messages,
            boolean connected
        ) {}
        default void onStreamChatMessage(OverlayProtocol.StreamChatEntry message) {}
        default void onStreamChatCleared() {}
        default void onPrivacyGuardUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig privacyGuard
        ) {}
        default void onRadialKeybindUpdated(
            dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind radialKeybind
        ) {}
        default void onRadialSlotsUpdated(java.util.List<String> radialSlots) {}
        default void onCleanCaptureChanged(boolean active) {}
        default void onRenderModeUpdated(String mode, String powerProfile, String overlayRenderModePref, String blurMode) {}
        default void onKillSwitchUpdated(boolean enabled) {}
        default void onWorld3dLyricsEnabledUpdated(boolean enabled) {}
        default void onDisplayModeRequested(String mode) {}
        default void onRuntimeModsListRequested(String requestId) {}
        default void onOpenModConfigScreenRequested(String requestId, String modId) {}
        default void onGraphicsStatusRequested(String requestId) {}
        default void onResourcePacksListRequested(String requestId) {}
        default void onResourcePacksApplyRequested(String requestId, java.util.List<String> selectedIds) {}
        default void onKeybindsListRequested(String requestId) {}
        default void onKeybindRebindRequested(
            String requestId,
            String name,
            String keyName,
            boolean shift,
            boolean ctrl,
            boolean alt,
            boolean unbound,
            boolean resetDefault
        ) {}
        default void onOpenControlsScreenRequested() {}
        void onOverlayCloseRequested();
        void onMinecraftRelaunchRequested();
        default void onBridgeAuthenticated() {}
        default void onBridgeDisconnected() {}
    }

    private final String mcVersion;
    private final String loader;
    private final BridgeEventHandler handler;
    private final HttpClient httpClient;
    private final ScheduledExecutorService scheduler;
    private final AtomicReference<WebSocket> activeSocket = new AtomicReference<>();
    private final AtomicBoolean connecting = new AtomicBoolean(false);
    private final AtomicBoolean authenticated = new AtomicBoolean(false);
    private final AtomicBoolean stopped = new AtomicBoolean(false);
    private final AtomicBoolean paused = new AtomicBoolean(false);
    private final Object reconnectLock = new Object();
    private ScheduledFuture<?> reconnectFuture = null;
    private final Object sendLock = new Object();
    private CompletableFuture<?> sendChain = CompletableFuture.completedFuture(null);

    private static final int MAX_RETAINED_BINARY_CAPACITY = 4 * 1024 * 1024;
    private static final int MAX_RETAINED_TEXT_CAPACITY = 64 * 1024;
    private final Object bufferLock = new Object();
    private byte[] binaryBuffer = new byte[0];
    private int binaryLength = 0;
    private final StringBuilder textAccumulator = new StringBuilder();

    public OverlayBridgeClient(String mcVersion, String loader, BridgeEventHandler handler) {
        this.mcVersion = mcVersion;
        this.loader = loader;
        this.handler = handler;
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();
        this.scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "loadmoder-overlay-bridge");
            t.setDaemon(true);
            return t;
        });
    }

    public void start() {
        paused.set(false);
        scheduleReconnectLoop();
    }

    private void scheduleReconnectLoop() {
        synchronized (reconnectLock) {
            if (stopped.get() || paused.get()) return;
            if (reconnectFuture != null && !reconnectFuture.isCancelled() && !reconnectFuture.isDone()) {
                return;
            }
            reconnectFuture = scheduler.scheduleWithFixedDelay(this::ensureConnected, 0, 3, TimeUnit.SECONDS);
        }
    }

    public void pauseAndDisconnect() {
        paused.set(true);
        synchronized (reconnectLock) {
            if (reconnectFuture != null) {
                reconnectFuture.cancel(false);
                reconnectFuture = null;
            }
        }
        authenticated.set(false);
        resetAndReleaseBuffers();
        WebSocket old = activeSocket.getAndSet(null);
        if (old != null) {
            try {
                old.sendClose(WebSocket.NORMAL_CLOSURE, "overlay-disabled");
            } catch (Exception ignored) {
            }
        }
    }

    public void resumeReconnectLoop() {
        if (stopped.get()) return;
        paused.set(false);
        scheduleReconnectLoop();
    }

    /** Reclaims idle binary/text buffers when no partial frame is in progress. */
    public void releaseRetainedBuffers() {
        synchronized (bufferLock) {
            if (binaryLength == 0 && binaryBuffer.length > 0) {
                binaryBuffer = new byte[0];
            }
            if (textAccumulator.length() == 0 && textAccumulator.capacity() > MAX_RETAINED_TEXT_CAPACITY) {
                textAccumulator.trimToSize();
            }
        }
    }

    private void resetAndReleaseBuffers() {
        synchronized (bufferLock) {
            binaryLength = 0;
            binaryBuffer = new byte[0];
            textAccumulator.setLength(0);
            if (textAccumulator.capacity() > MAX_RETAINED_TEXT_CAPACITY) {
                textAccumulator.trimToSize();
            }
        }
    }

    public boolean isPaused() {
        return paused.get();
    }

    public void triggerReconnectNow() {
        if (paused.get() || stopped.get()) {
            return;
        }
        WebSocket old = activeSocket.getAndSet(null);
        authenticated.set(false);
        resetAndReleaseBuffers();
        if (old != null) {
            try {
                old.sendClose(WebSocket.NORMAL_CLOSURE, "reconnect");
            } catch (Exception ignored) {
            }
        }
        scheduler.execute(this::ensureConnected);
    }

    public boolean isConnected() {
        WebSocket ws = activeSocket.get();
        return ws != null && !ws.isOutputClosed() && !ws.isInputClosed();
    }

    public boolean isAuthenticated() {
        return isConnected() && authenticated.get();
    }

    public void sendText(String json) {
        if (json == null) return;
        synchronized (sendLock) {
            WebSocket ws = activeSocket.get();
            if (ws == null || ws.isOutputClosed()) {
                return;
            }
            sendChain = sendChain.handle((ignored, err) -> null).thenCompose(ignored -> {
                WebSocket current = activeSocket.get();
                if (current == null || current != ws || current.isOutputClosed()) {
                    return CompletableFuture.completedFuture(null);
                }
                try {
                    return current.sendText(json, true);
                } catch (Throwable ex) {
                    LOGGER.warn("WebSocket sendText failed: {}", ex.getMessage());
                    return CompletableFuture.completedFuture(null);
                }
            });
        }
    }

    public void shutdown() {
        stopped.set(true);
        authenticated.set(false);
        resetAndReleaseBuffers();
        WebSocket ws = activeSocket.getAndSet(null);
        if (ws != null) {
            try {
                ws.sendClose(WebSocket.NORMAL_CLOSURE, "shutdown");
            } catch (Exception ignored) {
            }
        }
        scheduler.shutdownNow();
    }

    private void ensureConnected() {
        if (stopped.get() || paused.get() || isConnected() || !connecting.compareAndSet(false, true)) {
            return;
        }
        try {
            Optional<BridgeConfig> maybeCfg = BridgeConfig.loadDefault();
            if (maybeCfg.isEmpty()) {
                connecting.set(false);
                return;
            }
            BridgeConfig cfg = maybeCfg.get();
            URI uri = URI.create("ws://" + cfg.host() + ":" + cfg.port() + "/");
            httpClient.newWebSocketBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .buildAsync(uri, this)
                .whenComplete((ws, err) -> {
                    connecting.set(false);
                    if (err != null || ws == null) {
                        return;
                    }
                    if (stopped.get() || paused.get() || ws.isInputClosed() || ws.isOutputClosed()) {
                        try {
                            ws.sendClose(WebSocket.NORMAL_CLOSURE, "overlay-disabled");
                        } catch (Exception ignored) {
                        }
                        return;
                    }
                    WebSocket displaced = activeSocket.getAndSet(ws);
                    if (displaced != null && displaced != ws) {
                        try {
                            displaced.sendClose(WebSocket.NORMAL_CLOSURE, "replaced");
                        } catch (Exception ignored) {
                        }
                    }
                    resetAndReleaseBuffers();
                    synchronized (sendLock) {
                        sendChain = CompletableFuture.completedFuture(null);
                    }
                    sendText(OverlayProtocol.buildAuthMessage(cfg.token(), mcVersion, loader));
                    LOGGER.info("Connected to LoadModer Desktop overlay bridge on {}:{}", cfg.host(), cfg.port());
                });
        } catch (Exception ex) {
            connecting.set(false);
        }
    }

    @Override
    public void onOpen(WebSocket webSocket) {
        resetAndReleaseBuffers();
        webSocket.request(1);
    }

    @Override
    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
        if (stopped.get() || paused.get()) {
            return CompletableFuture.completedFuture(null);
        }
        String message = null;
        synchronized (bufferLock) {
            textAccumulator.append(data);
            if (last) {
                message = textAccumulator.toString();
                textAccumulator.setLength(0);
                if (textAccumulator.capacity() > MAX_RETAINED_TEXT_CAPACITY) {
                    textAccumulator.trimToSize();
                }
            }
        }
        if (message != null) {
            handleControlMessage(message);
        }
        webSocket.request(1);
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
        if (stopped.get() || paused.get()) {
            return CompletableFuture.completedFuture(null);
        }
        int remaining = data.remaining();
        OverlayProtocol.RgbaFrame decoded = null;
        boolean fastPath = false;
        synchronized (bufferLock) {
            if (binaryLength == 0 && last && data.hasArray()) {
                fastPath = true;
            } else {
                int needed = binaryLength + remaining;
                if (binaryBuffer.length < needed) {
                    int grown = Math.max(needed, binaryBuffer.length == 0 ? 65536 : binaryBuffer.length * 2);
                    binaryBuffer = Arrays.copyOf(binaryBuffer, grown);
                }
                data.get(binaryBuffer, binaryLength, remaining);
                binaryLength += remaining;

                if (last) {
                    int totalLen = binaryLength;
                    binaryLength = 0;
                    try {
                        decoded = OverlayProtocol.decodeRgbaFrame(binaryBuffer, 0, totalLen);
                    } catch (IllegalArgumentException ex) {
                        LOGGER.warn("Dropped invalid overlay RGBA frame: {}", ex.getMessage());
                    } finally {
                        if (binaryBuffer.length > MAX_RETAINED_BINARY_CAPACITY) {
                            binaryBuffer = new byte[0];
                        }
                    }
                }
            }
        }
        if (fastPath) {
            int offset = data.arrayOffset() + data.position();
            data.position(data.limit());
            try {
                decoded = OverlayProtocol.decodeRgbaFrame(data.array(), offset, remaining);
            } catch (IllegalArgumentException ex) {
                LOGGER.warn("Dropped invalid overlay RGBA frame: {}", ex.getMessage());
            }
        }
        if (decoded != null) {
            handler.onRgbaFrame(decoded);
        }
        webSocket.request(1);
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
        if (activeSocket.compareAndSet(webSocket, null)) {
            authenticated.set(false);
            resetAndReleaseBuffers();
            handler.onBridgeDisconnected();
        }
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public void onError(WebSocket webSocket, Throwable error) {
        if (activeSocket.compareAndSet(webSocket, null)) {
            authenticated.set(false);
            resetAndReleaseBuffers();
            handler.onBridgeDisconnected();
        }
    }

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

    private static long optLong(JsonObject obj, String key, long fallback) {
        if (!hasPrimitive(obj, key)) return fallback;
        try {
            return obj.get(key).getAsLong();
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

    private void handleControlMessage(String rawJson) {
        try {
            JsonObject msg = OverlayProtocol.parseJsonObject(rawJson);
            String type = optString(msg, "type", "");
            switch (type) {
                case "auth:ok" -> {
                    authenticated.set(true);
                    if (hasPrimitive(msg, "pauseOnOpen") || (msg.has("keybind") && msg.get("keybind").isJsonObject())) {
                        boolean pause = optBoolean(
                            msg,
                            "pauseOnOpen",
                            dev.loadmoder.companion.config.OverlayClientConfig.getInstance().isPauseOnOpen()
                        );
                        handler.onOverlayConfigUpdated(pause, parseKeybind(msg));
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig parsedHud = parseHudConfig(msg);
                    if (parsedHud != null) {
                        handler.onHudConfigUpdated(parsedHud);
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig parsedStreamChat =
                        parseStreamChatHudConfig(msg, "streamChatHud");
                    if (parsedStreamChat != null) {
                        handler.onStreamChatConfigUpdated(parsedStreamChat);
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig parsedVoiceHud =
                        parseVoiceHudConfig(msg, "voiceHud");
                    if (parsedVoiceHud != null) {
                        handler.onVoiceHudConfigUpdated(parsedVoiceHud);
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig parsedMusicHud =
                        parseMusicHudConfig(msg, "musicHud");
                    if (parsedMusicHud != null) {
                        handler.onMusicHudConfigUpdated(parsedMusicHud);
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig parsedWaypointHud =
                        parseWaypointHudConfig(msg, "waypointHud");
                    if (parsedWaypointHud != null) {
                        handler.onWaypointHudConfigUpdated(parsedWaypointHud);
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig parsedChatCfg =
                        parseChatHistoryConfig(msg, "chatHistory");
                    if (parsedChatCfg != null) {
                        handler.onChatHistoryConfigUpdated(parsedChatCfg);
                    }
                    if (hasPrimitive(msg, "autoMuteGameMusic")) {
                        handler.onAutoMuteGameMusicUpdated(optBoolean(msg, "autoMuteGameMusic", true));
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig parsedPrivacy = parsePrivacyGuard(msg);
                    if (parsedPrivacy != null) {
                        handler.onPrivacyGuardUpdated(parsedPrivacy);
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind parsedRadial = parseKeybindField(msg, "radialKeybind", "Q");
                    if (parsedRadial != null) {
                        handler.onRadialKeybindUpdated(parsedRadial);
                    }
                    java.util.List<String> parsedSlots = parseStringList(msg, "radialSlots");
                    if (parsedSlots != null && !parsedSlots.isEmpty()) {
                        handler.onRadialSlotsUpdated(parsedSlots);
                    }
                    if (hasPrimitive(msg, "renderMode") || hasPrimitive(msg, "powerProfile")
                        || hasPrimitive(msg, "overlayRenderMode") || hasPrimitive(msg, "blurMode")) {
                        String rm = optString(msg, "renderMode", "osr");
                        String pp = optString(msg, "powerProfile", "balanced");
                        String rmPref = optString(msg, "overlayRenderMode", null);
                        String bm = optString(msg, "blurMode", null);
                        handler.onRenderModeUpdated(rm, pp, rmPref, bm);
                    }
                    if (hasPrimitive(msg, "world3dLyricsEnabled")) {
                        handler.onWorld3dLyricsEnabledUpdated(optBoolean(msg, "world3dLyricsEnabled", false));
                    }
                    if (hasPrimitive(msg, "overlayEnabled") && !optBoolean(msg, "overlayEnabled", true)) {
                        handler.onKillSwitchUpdated(false);
                        return;
                    }
                    handler.onBridgeAuthenticated();
                }
                case "overlay:kill-switch" -> {
                    boolean enabled = optBoolean(msg, "enabled", true);
                    handler.onKillSwitchUpdated(enabled);
                }
                case "overlay:world3d-lyrics-config" -> {
                    boolean enabled = optBoolean(msg, "enabled", false);
                    handler.onWorld3dLyricsEnabledUpdated(enabled);
                }
                case "overlay:config" -> {
                    boolean pause = optBoolean(
                        msg,
                        "pauseOnOpen",
                        dev.loadmoder.companion.config.OverlayClientConfig.getInstance().isPauseOnOpen()
                    );
                    handler.onOverlayConfigUpdated(pause, parseKeybind(msg));
                }
                case "overlay:hud-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig parsedHud = parseHudConfig(msg);
                    if (parsedHud != null) {
                        handler.onHudConfigUpdated(parsedHud);
                    }
                }
                case "overlay:stream-chat-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig parsedStreamChat =
                        parseStreamChatHudConfig(msg, "config");
                    if (parsedStreamChat != null) {
                        handler.onStreamChatConfigUpdated(parsedStreamChat);
                    }
                }
                case "overlay:voice-hud-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig parsedVoiceHud =
                        parseVoiceHudConfig(msg, "config");
                    if (parsedVoiceHud != null) {
                        handler.onVoiceHudConfigUpdated(parsedVoiceHud);
                    }
                }
                case "overlay:music-hud-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig parsedMusicHud =
                        parseMusicHudConfig(msg, "config");
                    if (parsedMusicHud != null) {
                        handler.onMusicHudConfigUpdated(parsedMusicHud);
                    }
                }
                case "music:hud-sync" -> {
                    if (msg.has("state") && msg.get("state").isJsonObject()) {
                        JsonObject st = msg.getAsJsonObject("state");
                        long posMs = Math.max(0L, optLong(st, "positionMs", 0L));
                        long durMs = Math.max(0L, optLong(st, "durationMs", 0L));
                        long updMs = Math.max(0L, optLong(st, "updatedAtMs", System.currentTimeMillis()));
                        java.util.List<OverlayProtocol.SyncedLyricLine> synced = java.util.List.of();
                        if (st.has("syncedLines") && st.get("syncedLines").isJsonArray()) {
                            java.util.List<OverlayProtocol.SyncedLyricLine> parsedLines = new java.util.ArrayList<>();
                            for (JsonElement el : st.getAsJsonArray("syncedLines")) {
                                if (el != null && el.isJsonObject()) {
                                    JsonObject lo = el.getAsJsonObject();
                                    long tMs = Math.max(0L, optLong(lo, "timeMs", 0L));
                                    String txt = optString(lo, "text", "");
                                    if (!txt.isBlank()) {
                                        parsedLines.add(new OverlayProtocol.SyncedLyricLine(tMs, txt));
                                    }
                                }
                            }
                            synced = java.util.List.copyOf(parsedLines);
                        }
                        handler.onMusicHudSynced(new OverlayProtocol.MusicHudState(
                            optBoolean(st, "active", false),
                            optBoolean(st, "playing", false),
                            optString(st, "title", ""),
                            optString(st, "artist", ""),
                            optString(st, "source", "smtc"),
                            optString(st, "prevLine", ""),
                            optString(st, "activeLine", ""),
                            optString(st, "nextLine", ""),
                            posMs,
                            durMs,
                            updMs,
                            synced
                        ));
                    }
                }
                case "svc:state-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onSvcStateRequested(requestId);
                }
                case "svc:action" -> {
                    String requestId = optString(msg, "requestId", "");
                    String action = optString(msg, "action", "");
                    Boolean boolVal = hasPrimitive(msg, "muted")
                        ? optBoolean(msg, "muted", false)
                        : (hasPrimitive(msg, "deafened") ? optBoolean(msg, "deafened", false) : null);
                    Double volVal = hasPrimitive(msg, "volume") ? optDouble(msg, "volume", 1.0) : null;
                    String playerUuid = optString(msg, "playerUuid", null);
                    handler.onSvcActionRequested(requestId, action, boolVal, volVal, playerUuid);
                }
                case "flashback:state-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onFlashbackStateRequested(requestId);
                }
                case "flashback:action" -> {
                    String requestId = optString(msg, "requestId", "");
                    String action = optString(msg, "action", "");
                    JsonObject payload = (msg.has("payload") && msg.get("payload").isJsonObject())
                        ? msg.getAsJsonObject("payload")
                        : msg;
                    handler.onFlashbackActionRequested(requestId, action, payload);
                }
                case "music:playback-state" -> {
                    boolean playing = optBoolean(msg, "playing", false);
                    boolean autoMute = optBoolean(msg, "autoMuteGameMusic", true);
                    handler.onMusicPlaybackStateUpdated(playing, autoMute);
                }
                case "server:info-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onServerInfoRequested(requestId);
                }
                case "chat:history-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    String worldKey = optString(msg, "worldKey", null);
                    handler.onChatHistoryRequested(requestId, worldKey);
                }
                case "chat:clear" -> {
                    String worldKey = optString(msg, "worldKey", null);
                    handler.onChatClearRequested(worldKey);
                }
                case "chat:config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig parsedChatCfg =
                        parseChatHistoryConfig(msg, "config");
                    if (parsedChatCfg != null) {
                        handler.onChatHistoryConfigUpdated(parsedChatCfg);
                    }
                }
                case "overlay:waypoint-hud-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig parsedWpHud =
                        parseWaypointHudConfig(msg, "config");
                    if (parsedWpHud != null) {
                        handler.onWaypointHudConfigUpdated(parsedWpHud);
                    }
                }
                case "waypoint:active-sync" -> {
                    if (msg.has("target") && msg.get("target").isJsonObject()) {
                        JsonObject t = msg.getAsJsonObject("target");
                        boolean active = optBoolean(t, "active", false);
                        String id = optString(t, "id", "");
                        String name = optString(t, "name", "");
                        int x = optInt(t, "x", 0);
                        int y = optInt(t, "y", 0);
                        int z = optInt(t, "z", 0);
                        String dim = optString(t, "dimension", "overworld");
                        String colHex = optString(t, "color", "#10B981");
                        int argb = OverlayProtocol.parseHexColorArgb(colHex, 0xFF10B981);
                        handler.onActiveWaypointSynced(new OverlayProtocol.ActiveWaypointTarget(
                            active, id, name, x, y, z, dim, argb
                        ));
                    }
                }
                case "diagnostics:scan-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onLagScanRequested(requestId);
                }
                case "diagnostics:run-command" -> {
                    String requestId = optString(msg, "requestId", "");
                    String command = optString(msg, "command", "");
                    handler.onSparkCommandRequested(requestId, command);
                }
                case "streamchat:sync" -> {
                    java.util.List<OverlayProtocol.StreamChatEntry> entries = new java.util.ArrayList<>();
                    if (msg.has("messages") && msg.get("messages").isJsonArray()) {
                        for (JsonElement el : msg.getAsJsonArray("messages")) {
                            if (el != null && el.isJsonObject()) {
                                OverlayProtocol.StreamChatEntry entry = parseStreamChatEntry(el.getAsJsonObject());
                                if (entry != null) entries.add(entry);
                            }
                        }
                    }
                    boolean chatConnected = optBoolean(msg, "connected", false);
                    handler.onStreamChatSync(entries, chatConnected);
                }
                case "streamchat:message" -> {
                    if (msg.has("message") && msg.get("message").isJsonObject()) {
                        OverlayProtocol.StreamChatEntry entry = parseStreamChatEntry(msg.getAsJsonObject("message"));
                        if (entry != null) {
                            handler.onStreamChatMessage(entry);
                        }
                    }
                }
                case "streamchat:clear" -> handler.onStreamChatCleared();
                case "overlay:privacy-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig parsedPrivacy = parsePrivacyGuard(msg);
                    if (parsedPrivacy != null) {
                        handler.onPrivacyGuardUpdated(parsedPrivacy);
                    }
                }
                case "overlay:radial-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind parsedRadial = parseKeybindField(msg, "keybind", "Q");
                    if (parsedRadial != null) {
                        handler.onRadialKeybindUpdated(parsedRadial);
                    }
                    java.util.List<String> parsedSlots = parseStringList(msg, "slots");
                    if (parsedSlots != null && !parsedSlots.isEmpty()) {
                        handler.onRadialSlotsUpdated(parsedSlots);
                    }
                }
                case "overlay:clean-capture" -> {
                    boolean active = optBoolean(msg, "active", false);
                    handler.onCleanCaptureChanged(active);
                }
                case "overlay:render-mode" -> {
                    String rm = optString(msg, "mode", "osr");
                    String pp = optString(msg, "powerProfile", null);
                    String rmPref = optString(msg, "overlayRenderMode", null);
                    String bm = optString(msg, "blurMode", null);
                    handler.onRenderModeUpdated(rm, pp, rmPref, bm);
                }
                case "overlay:display-mode" -> {
                    String mode = optString(msg, "mode", "");
                    if (!mode.isBlank()) {
                        handler.onDisplayModeRequested(mode);
                    }
                }
                case "overlay:close" -> handler.onOverlayCloseRequested();
                case "minecraft:relaunch" -> handler.onMinecraftRelaunchRequested();
                case "mods:list-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onRuntimeModsListRequested(requestId);
                }
                case "mods:open-config-screen" -> {
                    String requestId = optString(msg, "requestId", "");
                    String modId = optString(msg, "modId", "");
                    handler.onOpenModConfigScreenRequested(requestId, modId);
                }
                case "graphics:status-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onGraphicsStatusRequested(requestId);
                }
                case "resourcepacks:list-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onResourcePacksListRequested(requestId);
                }
                case "resourcepacks:apply" -> {
                    String requestId = optString(msg, "requestId", "");
                    java.util.List<String> ids = parseStringList(msg, "selectedIds");
                    handler.onResourcePacksApplyRequested(requestId, ids != null ? ids : java.util.List.of());
                }
                case "keybinds:list-request" -> {
                    String requestId = optString(msg, "requestId", "");
                    handler.onKeybindsListRequested(requestId);
                }
                case "keybinds:rebind" -> {
                    String requestId = optString(msg, "requestId", "");
                    String name = optString(msg, "name", "");
                    String keyName = optString(msg, "keyName", null);
                    boolean shift = optBoolean(msg, "shift", false);
                    boolean ctrl = optBoolean(msg, "ctrl", false);
                    boolean alt = optBoolean(msg, "alt", false);
                    boolean unbound = optBoolean(msg, "unbound", false);
                    boolean resetDefault = optBoolean(msg, "resetDefault", false);
                    handler.onKeybindRebindRequested(requestId, name, keyName, shift, ctrl, alt, unbound, resetDefault);
                }
                case "keybinds:open-controls" -> handler.onOpenControlsScreenRequested();
                case "assets:reload" -> {
                    String assetType = optString(msg, "assetType", "all");
                    handler.onAssetReloadRequested(assetType);
                }
                case "hotswap:apply" -> {
                    if (msg.has("action") && msg.get("action").isJsonObject()) {
                        JsonObject actionObj = msg.getAsJsonObject("action");
                        String id = optString(actionObj, "id", "");
                        String action = optString(actionObj, "action", "");
                        String target = optString(actionObj, "target", "");
                        boolean enable = optBoolean(actionObj, "enable", true);
                        String oldTargetPath = optString(actionObj, "oldTargetPath", null);
                        java.util.List<String> targetPaths = new java.util.ArrayList<>();
                        if (actionObj.has("targetPaths") && actionObj.get("targetPaths").isJsonArray()) {
                            for (JsonElement el : actionObj.getAsJsonArray("targetPaths")) {
                                if (el != null && el.isJsonPrimitive()) {
                                    targetPaths.add(el.getAsString());
                                }
                            }
                        }
                        handler.onHotswapApplyRequested(id, action, target, targetPaths, oldTargetPath, enable);
                    }
                }
                case "auth:error" -> {
                    String err = optString(msg, "error", "unknown");
                    LOGGER.warn("LoadModer overlay bridge authentication rejected: {}", err);
                }
                default -> {
                }
            }
        } catch (Exception ex) {
            LOGGER.warn("Failed to process overlay control message: {}", ex.getMessage());
        }
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind parseKeybind(JsonObject msg) {
        return parseKeybindField(msg, "keybind", "Tab");
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind parseKeybindField(
        JsonObject msg,
        String fieldName,
        String defaultKey
    ) {
        if (!msg.has(fieldName) || !msg.get(fieldName).isJsonObject()) {
            return null;
        }
        JsonObject kb = msg.getAsJsonObject(fieldName);
        String key = optString(kb, "key", defaultKey);
        boolean shift = optBoolean(kb, "shift", false);
        boolean ctrl = optBoolean(kb, "ctrl", false);
        boolean alt = optBoolean(kb, "alt", false);
        return new dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind(key, shift, ctrl, alt);
    }

    private static java.util.List<String> parseStringList(JsonObject msg, String fieldName) {
        if (!msg.has(fieldName) || !msg.get(fieldName).isJsonArray()) {
            return null;
        }
        java.util.List<String> out = new java.util.ArrayList<>();
        for (JsonElement el : msg.getAsJsonArray(fieldName)) {
            if (el != null && el.isJsonPrimitive()) {
                out.add(el.getAsString());
            }
        }
        return out;
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig parsePrivacyGuard(JsonObject msg) {
        if (!msg.has("privacyGuard") || !msg.get("privacyGuard").isJsonObject()) {
            return null;
        }
        JsonObject pg = msg.getAsJsonObject("privacyGuard");
        return new dev.loadmoder.companion.config.OverlayClientConfig.PrivacyGuardConfig(
            optBoolean(pg, "enabled", false),
            optBoolean(pg, "censorCoords", true),
            optBoolean(pg, "censorServerIp", true),
            optBoolean(pg, "censorWorldName", true),
            optBoolean(pg, "censorChatAndPlayers", false)
        );
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig parseHudConfig(JsonObject msg) {
        if (!msg.has("hudConfig") || !msg.get("hudConfig").isJsonObject()) {
            return null;
        }
        JsonObject hc = msg.getAsJsonObject("hudConfig");
        return new dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig(
            optBoolean(hc, "pinned", false),
            dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig.normalizePosition(
                optString(hc, "position", "top-left")
            ),
            optBoolean(hc, "compact", true),
            optBoolean(hc, "showFps", true),
            optBoolean(hc, "showCoords", true),
            optBoolean(hc, "showBiome", true),
            optBoolean(hc, "showMemory", true),
            optBoolean(hc, "showClock", true),
            optBoolean(hc, "showPing", true)
        );
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig parseStreamChatHudConfig(
        JsonObject msg,
        String fieldName
    ) {
        if (!msg.has(fieldName) || !msg.get(fieldName).isJsonObject()) {
            return null;
        }
        JsonObject sc = msg.getAsJsonObject(fieldName);
        return new dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig(
            optBoolean(sc, "pinned", false),
            dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig.normalizePosition(
                optString(sc, "position", "bottom-right")
            ),
            optBoolean(sc, "compact", true),
            dev.loadmoder.companion.config.OverlayClientConfig.StreamChatHudConfig.clampMaxMessages(
                optInt(sc, "maxMessages", 6)
            )
        );
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig parseVoiceHudConfig(
        JsonObject msg,
        String fieldName
    ) {
        if (!msg.has(fieldName) || !msg.get(fieldName).isJsonObject()) {
            return null;
        }
        JsonObject vh = msg.getAsJsonObject(fieldName);
        return new dev.loadmoder.companion.config.OverlayClientConfig.VoiceHudConfig(
            optBoolean(vh, "pinned", false),
            dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig.normalizePosition(
                optString(vh, "position", "bottom-left")
            ),
            optBoolean(vh, "compact", true),
            optBoolean(vh, "showGroup", true),
            optBoolean(vh, "showSpeakers", true)
        );
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig parseMusicHudConfig(
        JsonObject msg,
        String fieldName
    ) {
        if (!msg.has(fieldName) || !msg.get(fieldName).isJsonObject()) {
            return null;
        }
        JsonObject mh = msg.getAsJsonObject(fieldName);
        return new dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig(
            optBoolean(mh, "pinned", false),
            dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig.normalizePosition(
                optString(mh, "position", "bottom-center")
            ),
            optBoolean(mh, "compact", true),
            optBoolean(mh, "showLyrics", true),
            dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig.normalizeStyle(
                optString(mh, "style", "floating")
            ),
            dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig.normalizeWorld3dMode(
                optString(mh, "world3dMode", "camera")
            ),
            dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig.clampScale(
                optDouble(mh, "scale", 1.0)
            ),
            dev.loadmoder.companion.config.OverlayClientConfig.MusicHudConfig.normalizeMaxWidth(
                optString(mh, "maxWidth", "auto")
            )
        );
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig parseWaypointHudConfig(
        JsonObject msg,
        String fieldName
    ) {
        if (!msg.has(fieldName) || !msg.get(fieldName).isJsonObject()) {
            return null;
        }
        JsonObject wh = msg.getAsJsonObject(fieldName);
        return new dev.loadmoder.companion.config.OverlayClientConfig.WaypointHudConfig(
            optBoolean(wh, "pinned", false),
            dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig.normalizePosition(
                optString(wh, "position", "top-right")
            ),
            optBoolean(wh, "compact", true),
            optBoolean(wh, "autoDeathPin", true),
            optString(wh, "activeWaypointId", "").trim()
        );
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig parseChatHistoryConfig(
        JsonObject msg,
        String fieldName
    ) {
        if (!msg.has(fieldName) || !msg.get(fieldName).isJsonObject()) {
            return null;
        }
        JsonObject ch = msg.getAsJsonObject(fieldName);
        java.util.List<String> kws = parseStringList(ch, "mentionKeywords");
        return new dev.loadmoder.companion.config.OverlayClientConfig.ChatHistoryConfig(
            optBoolean(ch, "mentionAlertEnabled", true),
            kws != null ? kws : java.util.List.of()
        );
    }

    private static OverlayProtocol.StreamChatEntry parseStreamChatEntry(JsonObject obj) {
        if (obj == null) return null;
        String text = optString(obj, "text", "");
        if (text.isBlank()) return null;
        String id = optString(obj, "id", "");
        String platform = optString(obj, "platform", "twitch");
        String author = optString(obj, "author", "Viewer");
        String colorHex = optString(obj, "color", null);
        int fallbackColor = "youtube".equalsIgnoreCase(platform) ? 0xFFF87171 : 0xFF34D399;
        int colorArgb = OverlayProtocol.parseHexColorArgb(colorHex, fallbackColor);
        return new OverlayProtocol.StreamChatEntry(id, platform, author, colorArgb, text);
    }
}
