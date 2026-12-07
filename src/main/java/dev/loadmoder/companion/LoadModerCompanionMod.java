package dev.loadmoder.companion;

import dev.loadmoder.companion.bridge.GameContextGuard;
import dev.loadmoder.companion.bridge.OverlayBridgeClient;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.config.OverlayClientConfig;
import dev.loadmoder.companion.gui.LoadModerConfigScreen;
import dev.loadmoder.companion.hotswap.RuntimeModHotSwapper;
import dev.loadmoder.companion.hotswap.RuntimeRelauncher;
import dev.loadmoder.companion.platform.PlatformBridge;
import dev.loadmoder.companion.render.OverlayRenderer;
//? if fabric {
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
//?} elif neoforge {
/*import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.client.gui.IConfigScreenFactory;
import net.neoforged.neoforge.common.NeoForge;*/
//?} else {
/*import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.client.ConfigScreenHandler;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.fml.ModLoadingContext;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.loading.FMLEnvironment;*/
//?}
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import org.lwjgl.sdl.SDLKeyboard;
//?}
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

//? if fabric {
public final class LoadModerCompanionMod implements ClientModInitializer, OverlayBridgeClient.BridgeEventHandler {
//?} elif neoforge {
/*@Mod(value = "loadmoder_companion", dist = Dist.CLIENT)
public final class LoadModerCompanionMod implements OverlayBridgeClient.BridgeEventHandler {*/
//?} else {
/*@Mod("loadmoder_companion")
public final class LoadModerCompanionMod implements OverlayBridgeClient.BridgeEventHandler {*/
//?}
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    private static LoadModerCompanionMod instance;

    private final GameContextGuard contextGuard = new GameContextGuard();
    private final OverlayRenderer renderer = new OverlayRenderer();
    private final RuntimeModHotSwapper hotSwapper = new RuntimeModHotSwapper();
    private final AtomicBoolean overlayVisible = new AtomicBoolean(false);
    private final AtomicBoolean pauseOnOpen = new AtomicBoolean(true);

    private OverlayBridgeClient bridgeClient;
    private int lastSentWidth = -1;
    private int lastSentHeight = -1;
    private int telemetryTickCounter = 0;
    private GameContextGuard.ContextMode lastReportedMode = null;
    private boolean mouseGrabbedBeforeOverlay = false;
    private boolean sdlTextInputWasActive = false;
    private final AtomicBoolean loggedFirstFrame = new AtomicBoolean(false);
    private volatile OverlayProtocol.HudTelemetry latestTelemetry = null;

    public static LoadModerCompanionMod getInstance() {
        return instance;
    }

    //? if fabric {
    @Override
    public void onInitializeClient() {
        initializeCommon();
        ClientTickEvents.END_CLIENT_TICK.register(this::onClientTick);
    }
    //?} elif neoforge {
    /*public LoadModerCompanionMod(ModContainer modContainer) {
        initializeCommon();
        modContainer.registerExtensionPoint(
            IConfigScreenFactory.class,
            (container, parent) -> new LoadModerConfigScreen(parent)
        );
        NeoForge.EVENT_BUS.addListener(ClientTickEvent.Post.class, event -> onClientTick(Minecraft.getInstance()));
    }*/
    //?} else {
    /*public LoadModerCompanionMod() {
        if (FMLEnvironment.dist != Dist.CLIENT) {
            return;
        }
        initializeCommon();
        ModLoadingContext.get().registerExtensionPoint(
            ConfigScreenHandler.ConfigScreenFactory.class,
            () -> new ConfigScreenHandler.ConfigScreenFactory((mc, parent) -> new LoadModerConfigScreen(parent))
        );
        MinecraftForge.EVENT_BUS.addListener((TickEvent.ClientTickEvent event) -> {
            if (event.phase == TickEvent.Phase.END) {
                onClientTick(Minecraft.getInstance());
            }
        });
    }*/
    //?}

    private void initializeCommon() {
        instance = this;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.load();
        pauseOnOpen.set(cfg.isPauseOnOpen());

        String mcVersion = PlatformBridge.getMinecraftVersion();
        String loaderName = PlatformBridge.getLoaderName();

        this.bridgeClient = new OverlayBridgeClient(mcVersion, loaderName, this);
        this.bridgeClient.start();

        // Keep loadmoder-agent.jar materialized (with Premain-Class) for JBR -javaagent relaunches
        try {
            dev.loadmoder.companion.hotswap.HotSwapAgent.ensureAgentJar(
                dev.loadmoder.companion.hotswap.HotSwapAgent.defaultAgentJarPath()
            );
        } catch (Throwable ignored) {
        }

        LOGGER.info(
            "LoadModer Companion initialized for Minecraft {} ({}, enhancedHotSwap={}).",
            mcVersion,
            loaderName,
            dev.loadmoder.companion.hotswap.HotSwapAgent.isEnhancedRedefinitionActive()
        );
    }

    private void onClientTick(Minecraft client) {
        if (client == null) {
            return;
        }

        telemetryTickCounter++;
        //? if >=26.1 {
        if (overlayVisible.get() && client.getWindow() != null) {
            long handle = client.getWindow().handle();
            if (!SDLKeyboard.SDL_TextInputActive(handle)) {
                client.textInputManager().startTextInput(this);
                SDLKeyboard.SDL_StartTextInput(handle);
            }
        }
        //?}
        boolean refreshHud = telemetryTickCounter % 10 == 0;
        boolean sendTelemetry = telemetryTickCounter >= 20;
        if (refreshHud || latestTelemetry == null) {
            latestTelemetry = collectTelemetry(client);
        }

        if (bridgeClient == null || !bridgeClient.isConnected()) {
            if (sendTelemetry) telemetryTickCounter = 0;
            return;
        }

        GameContextGuard.ContextMode currentMode =
            client.level == null ? GameContextGuard.ContextMode.HOMESCREEN : GameContextGuard.ContextMode.IN_WORLD;

        if (currentMode != lastReportedMode) {
            lastReportedMode = currentMode;
            List<GameContextGuard.PendingModAction> flushed = contextGuard.updateMode(currentMode);
            String mcVersion = PlatformBridge.getMinecraftVersion();

            bridgeClient.sendText(
                OverlayProtocol.buildContextMessage(currentMode, mcVersion, PlatformBridge.getLoaderName(), null)
            );

            for (GameContextGuard.PendingModAction pending : flushed) {
                applyHomescreenModAction(pending);
            }
        }

        if (client.getWindow() != null) {
            int screenW = client.getWindow().getScreenWidth();
            int screenH = client.getWindow().getScreenHeight();
            if (screenW > 0 && screenH > 0 && (screenW != lastSentWidth || screenH != lastSentHeight)) {
                lastSentWidth = screenW;
                lastSentHeight = screenH;
                bridgeClient.sendText(OverlayProtocol.buildResizeMessage(screenW, screenH));
            }

            if (sendTelemetry) {
                telemetryTickCounter = 0;
                OverlayProtocol.HudTelemetry snap = latestTelemetry != null ? latestTelemetry : collectTelemetry(client);
                bridgeClient.sendText(OverlayProtocol.buildTelemetryMessage(snap));
            }
        }
    }

    public OverlayProtocol.HudTelemetry getLatestTelemetry() {
        return latestTelemetry;
    }

    public boolean shouldRenderPinnedHud(Minecraft client) {
        if (client == null || client.level == null || client.options == null) {
            return false;
        }
        if (!OverlayClientConfig.getInstance().getHudConfig().pinned()) {
            return false;
        }
        //? if >=26.1 {
        if (client.gui != null && (client.gui.screen() != null || client.gui.overlay() != null)) {
            return false;
        }
        //?} else {
        /*if (client.options.hideGui || client.screen != null) {
            return false;
        }*/
        //?}
        return !isDebugScreenOpen(client);
    }

    private static boolean isDebugScreenOpen(Minecraft client) {
        try {
            //? if >=1.21 {
            return client.getDebugOverlay() != null && client.getDebugOverlay().showDebugScreen();
            //?} else {
            /*return client.options != null && client.options.renderDebug;*/
            //?}
        } catch (Throwable ignored) {
            return false;
        }
    }

    private OverlayProtocol.HudTelemetry collectTelemetry(Minecraft client) {
        int fps = client.getFps();
        int screenW = client.getWindow() != null ? client.getWindow().getScreenWidth() : 1280;
        int screenH = client.getWindow() != null ? client.getWindow().getScreenHeight() : 720;

        Runtime rt = Runtime.getRuntime();
        long maxBytes = Math.max(1L, rt.maxMemory());
        long usedBytes = Math.max(0L, rt.totalMemory() - rt.freeMemory());
        int maxMb = (int) (maxBytes / (1024L * 1024L));
        int usedMb = (int) (usedBytes / (1024L * 1024L));
        int memPct = (int) Math.min(100L, Math.round((usedBytes * 100.0) / maxBytes));

        if (client.level == null || client.player == null) {
            return new OverlayProtocol.HudTelemetry(
                fps, screenW, screenH, usedMb, maxMb, memPct,
                false, 0, 0, 0, null, null, null, 0L, null, true, -1, 0
            );
        }

        int x = client.player.getBlockX();
        int y = client.player.getBlockY();
        int z = client.player.getBlockZ();
        String facing = OverlayProtocol.formatFacing(client.player.getYRot());

        String biome = "Unknown";
        try {
            biome = client.level.getBiome(client.player.blockPosition())
                .unwrapKey()
                .map(k -> {
                    //? if >=26.1 {
                    return OverlayProtocol.formatRegistryName(k.identifier().toString());
                    //?} else {
                    /*return OverlayProtocol.formatRegistryName(k.location().toString());*/
                    //?}
                })
                .orElse("Unknown");
        } catch (Throwable ignored) {
        }

        String dimension = "Overworld";
        try {
            //? if >=26.1 {
            dimension = OverlayProtocol.formatRegistryName(client.level.dimension().identifier().toString());
            //?} else {
            /*dimension = OverlayProtocol.formatRegistryName(client.level.dimension().location().toString());*/
            //?}
        } catch (Throwable ignored) {
        }

        long rawDayTime = 0L;
        try {
            //? if >=26.1 {
            rawDayTime = client.level.getOverworldClockTime();
            //?} else {
            /*rawDayTime = client.level.getDayTime();*/
            //?}
        } catch (Throwable ignored) {
        }
        long day = Math.max(0L, rawDayTime / 24000L);
        String timeFormatted = OverlayProtocol.formatClockTime(rawDayTime);
        boolean isDay = ((rawDayTime % 24000L) + 24000L) % 24000L < 12542L;

        int pingMs = -1;
        try {
            if (!client.hasSingleplayerServer() && client.getConnection() != null) {
                var info = client.getConnection().getPlayerInfo(client.player.getUUID());
                if (info != null) {
                    pingMs = Math.max(0, info.getLatency());
                }
            }
        } catch (Throwable ignored) {
        }

        int entityCount = 0;
        try {
            entityCount = client.level.getEntityCount();
        } catch (Throwable ignored) {
        }

        return new OverlayProtocol.HudTelemetry(
            fps, screenW, screenH, usedMb, maxMb, memPct,
            true, x, y, z, facing, biome, dimension, day, timeFormatted, isDay, pingMs, entityCount
        );
    }

    public boolean isOverlayVisible() {
        return overlayVisible.get();
    }

    public boolean isBridgeConnected() {
        return bridgeClient != null && bridgeClient.isAuthenticated();
    }

    public void setOverlayVisible(boolean visible) {
        if (visible && (!isBridgeConnected() || !OverlayClientConfig.getInstance().isOverlayEnabled())) {
            return;
        }
        if (overlayVisible.getAndSet(visible) == visible) {
            return;
        }
        Minecraft client = Minecraft.getInstance();
        if (client != null) {
            client.execute(() -> {
                if (visible) {
                    KeyMapping.releaseAll();
                    if (client.mouseHandler != null) {
                        mouseGrabbedBeforeOverlay = client.mouseHandler.isMouseGrabbed();
                        client.mouseHandler.releaseMouse();
                    }
                    if (pauseOnOpen.get()
                        && client.level != null
                        && client.hasSingleplayerServer()
                        && !client.isPaused()) {
                        client.pauseGame(false);
                    }
                    //? if >=26.1 {
                    // Activate SDL3 text input AFTER pauseGame() so PauseScreen's Gui.setScreen()
                    // does not immediately call textInputManager().stopTextInput() and kill typing.
                    if (client.getWindow() != null) {
                        long handle = client.getWindow().handle();
                        sdlTextInputWasActive = SDLKeyboard.SDL_TextInputActive(handle);
                        client.textInputManager().startTextInput(this);
                        SDLKeyboard.SDL_StartTextInput(handle);
                    }
                    //?}
                } else {
                    //? if >=26.1 {
                    if (client.getWindow() != null) {
                        client.textInputManager().stopTextInput(this);
                        long handle = client.getWindow().handle();
                        if (!sdlTextInputWasActive && SDLKeyboard.SDL_TextInputActive(handle)) {
                            SDLKeyboard.SDL_StopTextInput(handle);
                        }
                    }
                    sdlTextInputWasActive = false;
                    //?}
                    if (client.mouseHandler != null && mouseGrabbedBeforeOverlay && client.level != null && !client.isPaused()) {
                        client.mouseHandler.grabMouse();
                    }
                    mouseGrabbedBeforeOverlay = false;
                }
            });
        }
        if (bridgeClient != null && bridgeClient.isConnected()) {
            bridgeClient.sendText(OverlayProtocol.buildVisibilityMessage(visible));
        }
        LOGGER.info("LoadModer overlay visibility set to {}", visible);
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
        if (loggedFirstFrame.compareAndSet(false, true)) {
            LOGGER.info("Received first LoadModer overlay RGBA frame ({}x{})", frame.width(), frame.height());
        }
        renderer.submitFrame(frame);
    }

    @Override
    public void onAssetReloadRequested(String assetType) {
        if (!contextGuard.canReloadAssetsLive(assetType)) {
            return;
        }
        Minecraft client = Minecraft.getInstance();
        if (client != null) {
            renderer.triggerLiveAssetReload(client, assetType);
        }
    }

    @Override
    public void onHotswapApplyRequested(
        String actionId,
        String action,
        String target,
        List<String> targetPaths,
        String oldTargetPath,
        boolean enable
    ) {
        GameContextGuard.PendingModAction pending =
            new GameContextGuard.PendingModAction(actionId, action, target, targetPaths, oldTargetPath, enable);
        GameContextGuard.ModDispatchDecision decision = contextGuard.evaluateModAction(pending);
        if (decision == GameContextGuard.ModDispatchDecision.APPLY_NOW) {
            applyHomescreenModAction(pending);
        }
    }

    @Override
    public void onBridgeAuthenticated() {
        // Force immediate resolution, game context, and visibility resync whenever Desktop restarts/reconnects
        lastSentWidth = -1;
        lastSentHeight = -1;
        lastReportedMode = null;
        Minecraft client = Minecraft.getInstance();
        if (client == null || bridgeClient == null) {
            return;
        }
        client.execute(() -> {
            if (bridgeClient == null || !bridgeClient.isConnected()) {
                return;
            }
            if (client.getWindow() != null) {
                int screenW = client.getWindow().getScreenWidth();
                int screenH = client.getWindow().getScreenHeight();
                if (screenW > 0 && screenH > 0) {
                    lastSentWidth = screenW;
                    lastSentHeight = screenH;
                    bridgeClient.sendText(OverlayProtocol.buildResizeMessage(screenW, screenH));
                }
            }
            bridgeClient.sendText(OverlayProtocol.buildVisibilityMessage(overlayVisible.get()));
        });
    }

    @Override
    public void onBridgeDisconnected() {
        lastSentWidth = -1;
        lastSentHeight = -1;
        lastReportedMode = null;
        if (isOverlayVisible()) {
            setOverlayVisible(false);
        }
    }

    public void applyAndSyncConfigFromClient() {
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        this.pauseOnOpen.set(cfg.isPauseOnOpen());
        if (bridgeClient != null && bridgeClient.isConnected()) {
            bridgeClient.sendText(
                OverlayProtocol.buildConfigSyncMessage(cfg.isPauseOnOpen(), cfg.getKeybind(), cfg.getHudConfig())
            );
        }
    }

    @Override
    public void onOverlayConfigUpdated(boolean pauseGameOnOpen, OverlayClientConfig.OverlayKeybind keybind) {
        this.pauseOnOpen.set(pauseGameOnOpen);
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setPauseOnOpen(pauseGameOnOpen);
        if (keybind != null) {
            cfg.setKeybind(keybind);
        }
        cfg.save();
        LOGGER.info(
            "Overlay config synced: pauseOnOpen={}, keybind={}",
            pauseGameOnOpen,
            cfg.getKeybind().displayLabel()
        );
    }

    @Override
    public void onHudConfigUpdated(OverlayClientConfig.HudPinConfig hudConfig) {
        if (hudConfig == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setHudConfig(hudConfig);
        cfg.save();
        LOGGER.info(
            "Pinned HUD config synced: pinned={}, position={}, compact={}",
            hudConfig.pinned(),
            hudConfig.position(),
            hudConfig.compact()
        );
    }

    @Override
    public void onOverlayCloseRequested() {
        setOverlayVisible(false);
    }

    @Override
    public void onMinecraftRelaunchRequested() {
        Minecraft client = Minecraft.getInstance();
        if (client != null) {
            RuntimeRelauncher.triggerAutoRelaunch(client, bridgeClient);
        }
    }

    private void applyHomescreenModAction(GameContextGuard.PendingModAction action) {
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            return;
        }

        String actionType = action.action() != null ? action.action() : "install";
        boolean isUnloadAction = "remove".equals(actionType) || ("toggle".equals(actionType) && !action.enable());

        if (isUnloadAction) {
            List<Path> rawPaths = parseRawPaths(action);
            client.execute(() -> {
                RuntimeModHotSwapper.HotSwapOutcome outcome =
                    hotSwapper.hotUnloadAtHomescreen(client, rawPaths, action.target());
                if (bridgeClient != null) {
                    bridgeClient.sendText(
                        OverlayProtocol.buildHotswapResultMessage(
                            action.id(),
                            actionType,
                            action.target(),
                            outcome.success(),
                            outcome.requiresRestart(),
                            outcome.loadedModIds(),
                            false,
                            outcome.error()
                        )
                    );
                }
            });
            return;
        }

        List<Path> jarPaths = resolveTargetJarPaths(action);
        if (jarPaths.isEmpty()) {
            if (bridgeClient != null) {
                bridgeClient.sendText(
                    OverlayProtocol.buildHotswapResultMessage(
                        action.id(),
                        actionType,
                        action.target(),
                        false,
                        false,
                        List.of(),
                        false,
                        "Berkas JAR mod tidak ditemukan di disk"
                    )
                );
            }
            return;
        }

        if ("update".equals(actionType)) {
            Path oldPath = (action.oldTargetPath() != null && !action.oldTargetPath().isBlank())
                ? Path.of(action.oldTargetPath())
                : null;
            client.execute(() -> {
                RuntimeModHotSwapper.HotSwapOutcome outcome =
                    hotSwapper.hotUpdateAtHomescreen(client, oldPath, jarPaths);
                if (bridgeClient != null) {
                    bridgeClient.sendText(
                        OverlayProtocol.buildHotswapResultMessage(
                            action.id(),
                            actionType,
                            action.target(),
                            outcome.success(),
                            outcome.requiresRestart(),
                            outcome.loadedModIds(),
                            false,
                            outcome.error()
                        )
                    );
                }
            });
            return;
        }

        client.execute(() -> {
            RuntimeModHotSwapper.HotSwapOutcome outcome = hotSwapper.hotLoadAtHomescreen(client, jarPaths);
            if (bridgeClient != null) {
                bridgeClient.sendText(
                    OverlayProtocol.buildHotswapResultMessage(
                        action.id(),
                        actionType,
                        action.target(),
                        outcome.success(),
                        outcome.requiresRestart(),
                        outcome.loadedModIds(),
                        false,
                        outcome.error()
                    )
                );
            }
        });
    }

    private List<Path> parseRawPaths(GameContextGuard.PendingModAction action) {
        List<Path> parsed = new ArrayList<>();
        if (action.targetPaths() != null) {
            for (String raw : action.targetPaths()) {
                if (raw == null || raw.isBlank()) continue;
                parsed.add(Path.of(raw));
            }
        }
        return parsed;
    }

    private List<Path> resolveTargetJarPaths(GameContextGuard.PendingModAction action) {
        List<Path> resolved = new ArrayList<>();
        if (action.targetPaths() != null) {
            for (String raw : action.targetPaths()) {
                if (raw == null || raw.isBlank()) continue;
                Path p = Path.of(raw);
                if (Files.isRegularFile(p)) {
                    resolved.add(p);
                }
            }
        }
        if (resolved.isEmpty() && action.target() != null && !action.target().isBlank()) {
            Path modsDir = PlatformBridge.getGameDir().resolve("mods");
            Path candidate = modsDir.resolve(action.target());
            if (Files.isRegularFile(candidate)) {
                resolved.add(candidate);
            }
        }
        return resolved;
    }
}
