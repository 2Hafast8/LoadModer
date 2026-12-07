package dev.loadmoder.companion.bridge;

import com.google.gson.JsonObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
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

    private final ByteArrayOutputStream binaryAccumulator = new ByteArrayOutputStream();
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
        scheduler.scheduleWithFixedDelay(this::ensureConnected, 0, 3, TimeUnit.SECONDS);
    }

    public void triggerReconnectNow() {
        WebSocket old = activeSocket.getAndSet(null);
        authenticated.set(false);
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
        WebSocket ws = activeSocket.get();
        if (ws != null && !ws.isOutputClosed()) {
            ws.sendText(json, true);
        }
    }

    public void shutdown() {
        stopped.set(true);
        authenticated.set(false);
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
        if (stopped.get() || isConnected() || !connecting.compareAndSet(false, true)) {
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
                    activeSocket.set(ws);
                    ws.sendText(OverlayProtocol.buildAuthMessage(cfg.token(), mcVersion, loader), true);
                    LOGGER.info("Connected to LoadModer Desktop overlay bridge on {}:{}", cfg.host(), cfg.port());
                });
        } catch (Exception ex) {
            connecting.set(false);
        }
    }

    @Override
    public void onOpen(WebSocket webSocket) {
        webSocket.request(1);
    }

    @Override
    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
        textAccumulator.append(data);
        if (last) {
            String message = textAccumulator.toString();
            textAccumulator.setLength(0);
            handleControlMessage(message);
        }
        webSocket.request(1);
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
        byte[] chunk = new byte[data.remaining()];
        data.get(chunk);
        binaryAccumulator.writeBytes(chunk);
        if (last) {
            byte[] packet = binaryAccumulator.toByteArray();
            binaryAccumulator.reset();
            try {
                OverlayProtocol.RgbaFrame frame = OverlayProtocol.decodeRgbaFrame(packet);
                handler.onRgbaFrame(frame);
            } catch (IllegalArgumentException ex) {
                LOGGER.warn("Dropped invalid overlay RGBA frame: {}", ex.getMessage());
            }
        }
        webSocket.request(1);
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
        if (activeSocket.compareAndSet(webSocket, null)) {
            authenticated.set(false);
            handler.onBridgeDisconnected();
        }
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public void onError(WebSocket webSocket, Throwable error) {
        if (activeSocket.compareAndSet(webSocket, null)) {
            authenticated.set(false);
            handler.onBridgeDisconnected();
        }
    }

    private void handleControlMessage(String rawJson) {
        try {
            JsonObject msg = OverlayProtocol.parseJsonObject(rawJson);
            String type = msg.has("type") ? msg.get("type").getAsString() : "";
            switch (type) {
                case "auth:ok" -> {
                    authenticated.set(true);
                    if (msg.has("pauseOnOpen") || msg.has("keybind")) {
                        boolean pause = msg.has("pauseOnOpen")
                            ? msg.get("pauseOnOpen").getAsBoolean()
                            : dev.loadmoder.companion.config.OverlayClientConfig.getInstance().isPauseOnOpen();
                        handler.onOverlayConfigUpdated(pause, parseKeybind(msg));
                    }
                    dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig parsedHud = parseHudConfig(msg);
                    if (parsedHud != null) {
                        handler.onHudConfigUpdated(parsedHud);
                    }
                    handler.onBridgeAuthenticated();
                }
                case "overlay:config" -> {
                    boolean pause = msg.has("pauseOnOpen")
                        ? msg.get("pauseOnOpen").getAsBoolean()
                        : dev.loadmoder.companion.config.OverlayClientConfig.getInstance().isPauseOnOpen();
                    handler.onOverlayConfigUpdated(pause, parseKeybind(msg));
                }
                case "overlay:hud-config" -> {
                    dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig parsedHud = parseHudConfig(msg);
                    if (parsedHud != null) {
                        handler.onHudConfigUpdated(parsedHud);
                    }
                }
                case "overlay:close" -> handler.onOverlayCloseRequested();
                case "minecraft:relaunch" -> handler.onMinecraftRelaunchRequested();
                case "assets:reload" -> {
                    String assetType = msg.has("assetType") ? msg.get("assetType").getAsString() : "all";
                    handler.onAssetReloadRequested(assetType);
                }
                case "hotswap:apply" -> {
                    if (msg.has("action") && msg.get("action").isJsonObject()) {
                        JsonObject actionObj = msg.getAsJsonObject("action");
                        String id = actionObj.has("id") ? actionObj.get("id").getAsString() : "";
                        String action = actionObj.has("action") ? actionObj.get("action").getAsString() : "";
                        String target = actionObj.has("target") ? actionObj.get("target").getAsString() : "";
                        boolean enable = !actionObj.has("enable") || actionObj.get("enable").getAsBoolean();
                        String oldTargetPath = actionObj.has("oldTargetPath") && actionObj.get("oldTargetPath").isJsonPrimitive()
                            ? actionObj.get("oldTargetPath").getAsString()
                            : null;
                        java.util.List<String> targetPaths = new java.util.ArrayList<>();
                        if (actionObj.has("targetPaths") && actionObj.get("targetPaths").isJsonArray()) {
                            for (com.google.gson.JsonElement el : actionObj.getAsJsonArray("targetPaths")) {
                                if (el.isJsonPrimitive()) {
                                    targetPaths.add(el.getAsString());
                                }
                            }
                        }
                        handler.onHotswapApplyRequested(id, action, target, targetPaths, oldTargetPath, enable);
                    }
                }
                case "auth:error" -> {
                    String err = msg.has("error") ? msg.get("error").getAsString() : "unknown";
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
        if (!msg.has("keybind") || !msg.get("keybind").isJsonObject()) {
            return null;
        }
        JsonObject kb = msg.getAsJsonObject("keybind");
        String key = kb.has("key") ? kb.get("key").getAsString() : "Tab";
        boolean shift = kb.has("shift") && kb.get("shift").getAsBoolean();
        boolean ctrl = kb.has("ctrl") && kb.get("ctrl").getAsBoolean();
        boolean alt = kb.has("alt") && kb.get("alt").getAsBoolean();
        return new dev.loadmoder.companion.config.OverlayClientConfig.OverlayKeybind(key, shift, ctrl, alt);
    }

    private static dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig parseHudConfig(JsonObject msg) {
        if (!msg.has("hudConfig") || !msg.get("hudConfig").isJsonObject()) {
            return null;
        }
        JsonObject hc = msg.getAsJsonObject("hudConfig");
        return new dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig(
            hc.has("pinned") && hc.get("pinned").getAsBoolean(),
            dev.loadmoder.companion.config.OverlayClientConfig.HudPinConfig.normalizePosition(
                hc.has("position") ? hc.get("position").getAsString() : "top-left"
            ),
            !hc.has("compact") || hc.get("compact").getAsBoolean(),
            !hc.has("showFps") || hc.get("showFps").getAsBoolean(),
            !hc.has("showCoords") || hc.get("showCoords").getAsBoolean(),
            !hc.has("showBiome") || hc.get("showBiome").getAsBoolean(),
            !hc.has("showMemory") || hc.get("showMemory").getAsBoolean(),
            !hc.has("showClock") || hc.get("showClock").getAsBoolean(),
            !hc.has("showPing") || hc.get("showPing").getAsBoolean()
        );
    }
}
