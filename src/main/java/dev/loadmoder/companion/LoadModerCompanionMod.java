package dev.loadmoder.companion;

import dev.loadmoder.companion.bridge.GameContextGuard;
import dev.loadmoder.companion.bridge.OverlayBridgeClient;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.render.OverlayRenderer;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

public final class LoadModerCompanionMod implements ClientModInitializer, OverlayBridgeClient.BridgeEventHandler {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    private static LoadModerCompanionMod instance;

    private final GameContextGuard contextGuard = new GameContextGuard();
    private final OverlayRenderer renderer = new OverlayRenderer();
    private final AtomicBoolean overlayVisible = new AtomicBoolean(false);

    private OverlayBridgeClient bridgeClient;
    private int lastSentWidth = -1;
    private int lastSentHeight = -1;
    private GameContextGuard.ContextMode lastReportedMode = null;

    public static LoadModerCompanionMod getInstance() {
        return instance;
    }

    @Override
    public void onInitializeClient() {
        instance = this;
        String mcVersion = FabricLoader.getInstance()
            .getModContainer("minecraft")
            .map(c -> c.getMetadata().getVersion().getFriendlyString())
            .orElse("unknown");

        this.bridgeClient = new OverlayBridgeClient(mcVersion, "fabric", this);
        this.bridgeClient.start();

        ClientTickEvents.END_CLIENT_TICK.register(this::onClientTick);
        LOGGER.info("LoadModer Companion initialized for Minecraft {}.", mcVersion);
    }

    private void onClientTick(MinecraftClient client) {
        if (bridgeClient == null || !bridgeClient.isConnected()) {
            return;
        }

        GameContextGuard.ContextMode currentMode =
            client.world == null ? GameContextGuard.ContextMode.HOMESCREEN : GameContextGuard.ContextMode.IN_WORLD;

        if (currentMode != lastReportedMode) {
            lastReportedMode = currentMode;
            List<GameContextGuard.PendingModAction> flushed = contextGuard.updateMode(currentMode);
            String mcVersion = FabricLoader.getInstance()
                .getModContainer("minecraft")
                .map(c -> c.getMetadata().getVersion().getFriendlyString())
                .orElse(null);

            bridgeClient.sendText(
                OverlayProtocol.buildContextMessage(currentMode, mcVersion, "fabric", null)
            );

            for (GameContextGuard.PendingModAction pending : flushed) {
                applyHomescreenModAction(pending);
            }
        }

        if (client.getWindow() != null) {
            int fbW = client.getWindow().getScaledWidth();
            int fbH = client.getWindow().getScaledHeight();
            if (fbW > 0 && fbH > 0 && (fbW != lastSentWidth || fbH != lastSentHeight)) {
                lastSentWidth = fbW;
                lastSentHeight = fbH;
                bridgeClient.sendText(OverlayProtocol.buildResizeMessage(fbW, fbH));
            }
        }
    }

    public boolean isOverlayVisible() {
        return overlayVisible.get();
    }

    public void setOverlayVisible(boolean visible) {
        if (overlayVisible.getAndSet(visible) == visible) {
            return;
        }
        MinecraftClient client = MinecraftClient.getInstance();
        if (client != null && client.mouse != null) {
            if (visible) {
                client.mouse.unlockCursor();
            } else if (client.world != null && client.currentScreen == null) {
                client.mouse.lockCursor();
            }
        }
        if (bridgeClient != null) {
            bridgeClient.sendText(OverlayProtocol.buildVisibilityMessage(visible));
        }
    }

    public void toggleOverlay() {
        setOverlayVisible(!isOverlayVisible());
    }

    public OverlayRenderer getRenderer() {
        return renderer;
    }

    public OverlayBridgeClient getBridgeClient() {
        return bridgeClient;
    }

    @Override
    public void onRgbaFrame(OverlayProtocol.RgbaFrame frame) {
        renderer.submitFrame(frame);
    }

    @Override
    public void onAssetReloadRequested(String assetType) {
        if (!contextGuard.canReloadAssetsLive(assetType)) {
            return;
        }
        MinecraftClient client = MinecraftClient.getInstance();
        if (client != null) {
            renderer.triggerLiveAssetReload(client, assetType);
        }
    }

    @Override
    public void onHotswapApplyRequested(String actionId, String action, String target, boolean enable) {
        GameContextGuard.PendingModAction pending =
            new GameContextGuard.PendingModAction(actionId, action, target, enable);
        GameContextGuard.ModDispatchDecision decision = contextGuard.evaluateModAction(pending);
        if (decision == GameContextGuard.ModDispatchDecision.APPLY_NOW) {
            applyHomescreenModAction(pending);
        }
    }

    private void applyHomescreenModAction(GameContextGuard.PendingModAction action) {
        LOGGER.info(
            "Homescreen mod action acknowledged (Milestone 1 bridge, Milestone 2 runtime loader pending): {} {}",
            action.action(),
            action.target()
        );
        if (bridgeClient != null) {
            bridgeClient.sendText(
                OverlayProtocol.buildHotswapResultMessage(action.id(), true, false, null)
            );
        }
    }
}
