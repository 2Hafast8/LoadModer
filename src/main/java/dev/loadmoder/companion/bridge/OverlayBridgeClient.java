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
        void onHotswapApplyRequested(String actionId, String action, String target, boolean enable);
    }

    private final String mcVersion;
    private final String loader;
    private final BridgeEventHandler handler;
    private final HttpClient httpClient;
    private final ScheduledExecutorService scheduler;
    private final AtomicReference<WebSocket> activeSocket = new AtomicReference<>();
    private final AtomicBoolean connecting = new AtomicBoolean(false);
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

    public boolean isConnected() {
        WebSocket ws = activeSocket.get();
        return ws != null && !ws.isOutputClosed() && !ws.isInputClosed();
    }

    public void sendText(String json) {
        WebSocket ws = activeSocket.get();
        if (ws != null && !ws.isOutputClosed()) {
            ws.sendText(json, true);
        }
    }

    public void shutdown() {
        stopped.set(true);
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
        activeSocket.compareAndSet(webSocket, null);
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public void onError(WebSocket webSocket, Throwable error) {
        activeSocket.compareAndSet(webSocket, null);
    }

    private void handleControlMessage(String rawJson) {
        try {
            JsonObject msg = OverlayProtocol.parseJsonObject(rawJson);
            String type = msg.has("type") ? msg.get("type").getAsString() : "";
            switch (type) {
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
                        handler.onHotswapApplyRequested(id, action, target, enable);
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
}
