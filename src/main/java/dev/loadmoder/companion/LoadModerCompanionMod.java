package dev.loadmoder.companion;

import dev.loadmoder.companion.bridge.GameContextGuard;
import dev.loadmoder.companion.bridge.OverlayBridgeClient;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.compat.ChatHistoryBuffer;
import dev.loadmoder.companion.compat.FlashbackBridge;
import dev.loadmoder.companion.compat.GraphicsCompatDetector;
import dev.loadmoder.companion.compat.KeybindBridge;
import dev.loadmoder.companion.compat.LagDiagnosticsBridge;
import dev.loadmoder.companion.compat.MelodyCompatBridge;
import dev.loadmoder.companion.compat.ResourcePackBridge;
import dev.loadmoder.companion.compat.RuntimeModBridge;
import dev.loadmoder.companion.compat.ServerInfoBridge;
import dev.loadmoder.companion.compat.SimpleVoiceChatBridge;
import dev.loadmoder.companion.compat.WorldScopeResolver;
import dev.loadmoder.companion.config.LoadModerKeyMappings;
import dev.loadmoder.companion.config.OverlayClientConfig;
import dev.loadmoder.companion.gui.LoadModerConfigScreen;
import dev.loadmoder.companion.hotswap.RuntimeModHotSwapper;
import dev.loadmoder.companion.hotswap.RuntimeRelauncher;
import dev.loadmoder.companion.platform.PlatformBridge;
import dev.loadmoder.companion.render.FloatingLyrics3DRenderer;
import dev.loadmoder.companion.render.OverlayRenderer;
//? if fabric {
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
//? if >=26.1 {
import net.fabricmc.fabric.api.client.rendering.v1.level.LevelRenderEvents;
//?} else {
/*import net.fabricmc.fabric.api.client.rendering.v1.WorldRenderEvents;*/
//?}
//?} elif neoforge {
/*import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.client.event.ClientTickEvent;
//? if >=26.1 {
import net.neoforged.neoforge.client.event.SubmitCustomGeometryEvent;
//?} else {
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
//?}
import net.neoforged.neoforge.client.gui.IConfigScreenFactory;
import net.neoforged.neoforge.common.NeoForge;*/
//?} else {
/*import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.client.ConfigScreenHandler;
import net.minecraftforge.client.event.RenderLevelStageEvent;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.fml.ModLoadingContext;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext;
import net.minecraftforge.fml.loading.FMLEnvironment;*/
//?}
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import org.lwjgl.sdl.SDLKeyboard;
import org.lwjgl.sdl.SDLMouse;
//?} else {
/*import org.lwjgl.glfw.GLFW;*/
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

    private static volatile LoadModerCompanionMod instance;
    private static volatile boolean companionOverlayActive = true;

    private final GameContextGuard contextGuard = new GameContextGuard();
    private final OverlayRenderer renderer = new OverlayRenderer();
    private final RuntimeModHotSwapper hotSwapper = new RuntimeModHotSwapper();
    private final AtomicBoolean overlayVisible = new AtomicBoolean(false);
    private final AtomicBoolean pauseOnOpen = new AtomicBoolean(true);
    private final AtomicBoolean cleanCaptureActive = new AtomicBoolean(false);
    private final AtomicBoolean nativeOverlayActive = new AtomicBoolean(false);
    private volatile String desktopPowerProfile = "balanced";
    private final AtomicBoolean radialWheelHeld = new AtomicBoolean(false);
    private volatile boolean radialMouseGrabbedBefore = false;
    private volatile double radialMouseGuiX = 0.0;
    private volatile double radialMouseGuiY = 0.0;
    private volatile boolean switchedFullscreenForCapture = false;

    private volatile OverlayBridgeClient bridgeClient;
    private volatile int lastSentWidth = -1;
    private volatile int lastSentHeight = -1;
    private boolean lastDisplayFullscreen = false;
    private int lastDisplayX = Integer.MIN_VALUE;
    private int lastDisplayY = Integer.MIN_VALUE;
    private volatile int lastDisplayW = -1;
    private volatile int lastDisplayH = -1;
    private int telemetryTickCounter = 0;
    private volatile GameContextGuard.ContextMode lastReportedMode = null;
    private volatile String lastReportedWorldKey = null;
    private volatile WorldScopeResolver.WorldScope currentWorldScope = WorldScopeResolver.WorldScope.none();
    private volatile boolean lastHudHidden = false;
    private boolean mouseGrabbedBeforeOverlay = false;
    //? if >=26.1 {
    private boolean sdlTextInputWasActive = false;
    //?}
    private final AtomicBoolean loggedFirstFrame = new AtomicBoolean(false);
    private volatile OverlayProtocol.HudTelemetry latestTelemetry = null;
    private final Object streamChatLock = new Object();
    private final java.util.ArrayDeque<OverlayProtocol.StreamChatEntry> streamChatEntries = new java.util.ArrayDeque<>(16);
    private volatile List<OverlayProtocol.StreamChatEntry> streamChatSnapshot = List.of();
    private final AtomicBoolean streamChatConnected = new AtomicBoolean(false);
    private boolean lastHadScreen = false;
    private int overlayClosedTicks = 0;
    private static final int OSR_VRAM_IDLE_RELEASE_TICKS = 200;
    private volatile SimpleVoiceChatBridge.SvcStateSnapshot latestSvcState =
        SimpleVoiceChatBridge.SvcStateSnapshot.notInstalled();
    private volatile String lastSentSvcSig = "";
    private volatile FlashbackBridge.FlashbackStateSnapshot latestFlashbackState =
        FlashbackBridge.FlashbackStateSnapshot.notInstalled();
    private volatile String lastSentFlashbackSig = "";
    private volatile boolean overlayMusicPlaying = false;
    private volatile OverlayProtocol.MusicHudState latestMusicHudState = OverlayProtocol.MusicHudState.empty();
    private volatile OverlayProtocol.ActiveWaypointTarget activeWaypointTarget = OverlayProtocol.ActiveWaypointTarget.empty();
    private boolean lastPlayerDead = false;
    private long lastTpsGameTime = -1L;
    private long lastTpsWallNanos = 0L;
    private volatile double estimatedTps = 20.0;
    private int lastBiomeQx = Integer.MIN_VALUE;
    private int lastBiomeQy = Integer.MIN_VALUE;
    private int lastBiomeQz = Integer.MIN_VALUE;
    private String lastBiomeDimKey = null;
    private String cachedBiomeName = "Unknown";
    private String lastDimensionKey = null;
    private String cachedDimensionName = "Overworld";
    private volatile boolean configWatcherStarted = false;

    public static LoadModerCompanionMod getInstance() {
        return instance;
    }

    /** Fast volatile kill-switch checked at mixin/hook entry so disabling Overlay adds minimal overhead. */
    public static boolean isCompanionOverlayActive() {
        return companionOverlayActive;
    }

    public boolean isLastHudHidden() {
        return lastHudHidden;
    }

    public void setLastHudHidden(boolean hidden) {
        this.lastHudHidden = hidden;
    }

    //? if fabric {
    @Override
    public void onInitializeClient() {
        LoadModerKeyMappings.registerFabric();
        initializeCommon();
        ClientTickEvents.END_CLIENT_TICK.register(this::onClientTick);
        //? if >=26.1 {
        LevelRenderEvents.COLLECT_SUBMITS.register(ctx -> {
            if (!FloatingLyrics3DRenderer.isFastActive()) return;
            FloatingLyrics3DRenderer.submitWorld3D(ctx.poseStack(), ctx.submitNodeCollector());
        });
        //?} else {
        /*WorldRenderEvents.AFTER_TRANSLUCENT.register(ctx -> {
            if (!FloatingLyrics3DRenderer.isFastActive()) return;
            FloatingLyrics3DRenderer.renderLegacyWorld3D(ctx.matrixStack(), ctx.consumers(), ctx.camera());
        });*/
        //?}
    }
    //?} elif neoforge {
    /*public LoadModerCompanionMod(ModContainer modContainer) {
        if (modContainer.getEventBus() != null) {
            modContainer.getEventBus().addListener(LoadModerKeyMappings::registerNeoForge);
        }
        initializeCommon();
        modContainer.registerExtensionPoint(
            IConfigScreenFactory.class,
            (container, parent) -> new LoadModerConfigScreen(parent)
        );
        NeoForge.EVENT_BUS.addListener(ClientTickEvent.Post.class, event -> onClientTick(Minecraft.getInstance()));
        //? if >=26.1 {
        NeoForge.EVENT_BUS.addListener(SubmitCustomGeometryEvent.class, event -> {
            if (!FloatingLyrics3DRenderer.isFastActive()) return;
            FloatingLyrics3DRenderer.submitWorld3D(event.getPoseStack(), event.getSubmitNodeCollector());
        });
        //?} else {
        NeoForge.EVENT_BUS.addListener(RenderLevelStageEvent.class, event -> {
            if (!FloatingLyrics3DRenderer.isFastActive()) return;
            if (event.getStage() == RenderLevelStageEvent.Stage.AFTER_TRANSLUCENT_BLOCKS) {
                Minecraft mc = Minecraft.getInstance();
                if (mc != null && mc.renderBuffers() != null) {
                    FloatingLyrics3DRenderer.renderLegacyWorld3D(
                        event.getPoseStack(),
                        mc.renderBuffers().bufferSource(),
                        event.getCamera()
                    );
                }
            }
        });
        //?}
    }*/
    //?} else {
    /*public LoadModerCompanionMod() {
        if (FMLEnvironment.dist != Dist.CLIENT) {
            return;
        }
        FMLJavaModLoadingContext.get().getModEventBus().addListener(LoadModerKeyMappings::registerForge);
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
        MinecraftForge.EVENT_BUS.addListener((RenderLevelStageEvent event) -> {
            if (!FloatingLyrics3DRenderer.isFastActive()) return;
            if (event.getStage() == RenderLevelStageEvent.Stage.AFTER_TRANSLUCENT_BLOCKS) {
                Minecraft mc = Minecraft.getInstance();
                if (mc != null && mc.renderBuffers() != null) {
                    FloatingLyrics3DRenderer.renderLegacyWorld3D(
                        event.getPoseStack(),
                        mc.renderBuffers().bufferSource(),
                        event.getCamera()
                    );
                }
            }
        });
    }*/
    //?}

    private void initializeCommon() {
        instance = this;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.load();
        pauseOnOpen.set(cfg.isPauseOnOpen());
        companionOverlayActive = cfg.isOverlayEnabled();
        refreshWorld3dFastFlag();

        GraphicsCompatDetector.getCached();

        String mcVersion = PlatformBridge.getMinecraftVersion();
        String loaderName = PlatformBridge.getLoaderName();

        this.bridgeClient = new OverlayBridgeClient(mcVersion, loaderName, this);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            OverlayBridgeClient client = this.bridgeClient;
            if (client != null) {
                client.shutdown();
            }
        }, "loadmoder-bridge-shutdown"));
        if (companionOverlayActive) {
            this.bridgeClient.start();
        } else {
            this.bridgeClient.pauseAndDisconnect();
        }

        startSharedConfigWatchThread();

        if (dev.loadmoder.companion.hotswap.HotSwapAgent.isEnhancedRedefinitionActive()) {
            try {
                dev.loadmoder.companion.hotswap.HotSwapAgent.ensureAgentJar(
                    dev.loadmoder.companion.hotswap.HotSwapAgent.defaultAgentJarPath()
                );
            } catch (Throwable ignored) {
            }
        }

        LOGGER.info(
            "LoadModer Companion initialized for Minecraft {} ({}, overlayEnabled={}, enhancedHotSwap={}).",
            mcVersion,
            loaderName,
            companionOverlayActive,
            dev.loadmoder.companion.hotswap.HotSwapAgent.isEnhancedRedefinitionActive()
        );
    }

    /** Watches ~/.loadmoder/overlay-config.json so Desktop/Tray toggles take effect without restart. */
    private void startSharedConfigWatchThread() {
        if (configWatcherStarted) return;
        configWatcherStarted = true;
        Path configPath = OverlayClientConfig.getInstance().getConfigPath();
        Path parentDir = configPath != null ? configPath.getParent() : null;
        if (parentDir == null) return;

        Thread watcher = new Thread(() -> {
            try {
                Files.createDirectories(parentDir);
                try (java.nio.file.WatchService ws = java.nio.file.FileSystems.getDefault().newWatchService()) {
                    parentDir.register(
                        ws,
                        java.nio.file.StandardWatchEventKinds.ENTRY_MODIFY,
                        java.nio.file.StandardWatchEventKinds.ENTRY_CREATE
                    );
                    while (!Thread.currentThread().isInterrupted()) {
                        java.nio.file.WatchKey key = ws.take();
                        boolean configTouched = false;
                        for (java.nio.file.WatchEvent<?> ev : key.pollEvents()) {
                            Object ctx = ev.context();
                            if (ctx != null && "overlay-config.json".equalsIgnoreCase(ctx.toString())) {
                                configTouched = true;
                            }
                        }
                        if (!key.reset()) {
                            break;
                        }
                        if (configTouched) {
                            try {
                                Thread.sleep(80);
                            } catch (InterruptedException ie) {
                                Thread.currentThread().interrupt();
                                break;
                            }
                            OverlayClientConfig cfg = OverlayClientConfig.getInstance();
                            boolean beforeEnabled = companionOverlayActive;
                            cfg.load();
                            pauseOnOpen.set(cfg.isPauseOnOpen());
                            refreshWorld3dFastFlag();
                            boolean afterEnabled = cfg.isOverlayEnabled();
                            if (afterEnabled != beforeEnabled) {
                                setMasterOverlayEnabled(afterEnabled, false, false);
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {
            }
        }, "loadmoder-config-watch");
        watcher.setDaemon(true);
        watcher.start();
    }

    public void setMasterOverlayEnabled(boolean enabled, boolean syncToDesktop) {
        setMasterOverlayEnabled(enabled, syncToDesktop, true);
    }

    public synchronized void setMasterOverlayEnabled(boolean enabled, boolean syncToDesktop, boolean persistConfig) {
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setOverlayEnabled(enabled);
        if (persistConfig) {
            cfg.save();
        }

        if (!enabled) {
            if (syncToDesktop && bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildConfigSyncMessage(
                        cfg.isPauseOnOpen(),
                        cfg.getKeybind(),
                        cfg.getHudConfig(),
                        cfg.getRadialKeybind(),
                        cfg.getPrivacyGuard(),
                        cfg.getStreamChatHud(),
                        cfg.getVoiceHud(),
                        cfg.getMusicHud(),
                        cfg.isAutoMuteGameMusic(),
                        cfg.getWaypointHud(),
                        cfg.getChatHistory(),
                        Boolean.FALSE,
                        cfg.isWorld3dLyricsEnabled()
                    )
                );
            }
            companionOverlayActive = false;
            cleanCaptureActive.set(false);
            nativeOverlayActive.set(false);
            streamChatConnected.set(false);
            synchronized (streamChatLock) {
                streamChatEntries.clear();
                streamChatSnapshot = List.of();
            }
            lastSentSvcSig = "";
            latestFlashbackState = FlashbackBridge.FlashbackStateSnapshot.notInstalled();
            lastSentFlashbackSig = "";
            overlayMusicPlaying = false;
            latestMusicHudState = OverlayProtocol.MusicHudState.empty();
            activeWaypointTarget = OverlayProtocol.ActiveWaypointTarget.empty();
            refreshWorld3dFastFlag();
            if (overlayVisible.get()) {
                setOverlayVisible(false);
            }
            if (radialWheelHeld.get()) {
                setRadialWheelHeld(false);
            }
            if (bridgeClient != null) {
                bridgeClient.pauseAndDisconnect();
            }
            Minecraft client = Minecraft.getInstance();
            if (client != null) {
                client.execute(() -> {
                    renderer.releaseTexture(client);
                    MelodyCompatBridge.restoreIfDucked(client);
                });
            }
            LOGGER.info("LoadModer Companion Overlay disabled via Master Kill Switch (0% overhead mode).");
        } else {
            companionOverlayActive = true;
            refreshWorld3dFastFlag();
            if (bridgeClient != null) {
                bridgeClient.resumeReconnectLoop();
            }
            LOGGER.info("LoadModer Companion Overlay re-enabled — bridge reconnect resumed.");
        }
    }

    @Override
    public void onKillSwitchUpdated(boolean enabled) {
        setMasterOverlayEnabled(enabled, false);
    }

    @Override
    public void onWorld3dLyricsEnabledUpdated(boolean enabled) {
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setWorld3dLyricsEnabled(enabled);
        cfg.save();
        refreshWorld3dFastFlag();
    }

    private void refreshWorld3dFastFlag() {
        FloatingLyrics3DRenderer.refreshFastActive(
            companionOverlayActive,
            OverlayClientConfig.getInstance(),
            latestMusicHudState
        );
    }

    private void onClientTick(Minecraft client) {
        if (!companionOverlayActive || client == null) {
            return;
        }

        telemetryTickCounter++;
        // Event-driven keybind sync: run only when a GUI screen (e.g. Controls/LoadModerConfig) closes
        boolean hasScreenNow = hasOpenScreen(client);
        if (lastHadScreen && !hasScreenNow) {
            OverlayClientConfig cfg = OverlayClientConfig.getInstance();
            if (LoadModerKeyMappings.syncFromMinecraftIfChanged(cfg)) {
                cfg.save();
                if (bridgeClient != null && bridgeClient.isConnected()) {
                    bridgeClient.sendText(
                        OverlayProtocol.buildConfigSyncMessage(
                            cfg.isPauseOnOpen(),
                            cfg.getKeybind(),
                            cfg.getHudConfig(),
                            cfg.getRadialKeybind()
                        )
                    );
                }
            }
        }
        lastHadScreen = hasScreenNow;

        // Release OSR GPU DynamicTexture, off-heap staging & WS binary buffer after 10s idle while closed
        if (overlayVisible.get()) {
            overlayClosedTicks = 0;
        } else if (!nativeOverlayActive.get()) {
            if (overlayClosedTicks < OSR_VRAM_IDLE_RELEASE_TICKS) {
                overlayClosedTicks++;
                if (overlayClosedTicks >= OSR_VRAM_IDLE_RELEASE_TICKS) {
                    if (renderer.hasAllocatedTexture()) {
                        client.execute(() -> renderer.releaseTexture(client));
                    }
                    if (bridgeClient != null) {
                        bridgeClient.releaseRetainedBuffers();
                    }
                }
            }
        }
        //? if >=26.1 {
        if (overlayVisible.get() && !nativeOverlayActive.get() && client.getWindow() != null) {
            long handle = client.getWindow().handle();
            if (!SDLKeyboard.SDL_TextInputActive(handle)) {
                client.textInputManager().startTextInput(this);
                SDLKeyboard.SDL_StartTextInput(handle);
            }
        }
        //?}
        boolean needsFullTelemetry =
            overlayVisible.get() || OverlayClientConfig.getInstance().getHudConfig().pinned();
        boolean refreshHud = needsFullTelemetry && (telemetryTickCounter % 10 == 0);
        boolean sendTelemetry = needsFullTelemetry ? (telemetryTickCounter >= 20) : (telemetryTickCounter >= 60);
        if (refreshHud || (needsFullTelemetry && latestTelemetry == null)) {
            latestTelemetry = collectTelemetry(client);
        } else if (!needsFullTelemetry && sendTelemetry) {
            latestTelemetry = collectLightweightTelemetry(client);
        }

        // Event-driven Simple Voice Chat polling (0% execution if SVC not installed in CompatCapabilities)
        if (GraphicsCompatDetector.getCached().voicechat() && (telemetryTickCounter % 5 == 0)) {
            boolean svcActive = overlayVisible.get() || OverlayClientConfig.getInstance().getVoiceHud().pinned();
            if (svcActive) {
                SimpleVoiceChatBridge.SvcStateSnapshot snap = SimpleVoiceChatBridge.captureSnapshot(client);
                latestSvcState = snap;
                String sig = snap.diffSignature();
                if (!sig.equals(lastSentSvcSig) && bridgeClient != null && bridgeClient.isConnected()) {
                    lastSentSvcSig = sig;
                    bridgeClient.sendText(OverlayProtocol.buildSvcStateMessage(null, snap));
                }
            }
        }

        if (GraphicsCompatDetector.getCached().flashback() && (telemetryTickCounter % 20 == 0)) {
            String prevMode = latestFlashbackState != null ? latestFlashbackState.mode() : "idle";
            boolean shouldPollFlashback = overlayVisible.get() || !"idle".equals(prevMode) || FlashbackBridge.isActivelyBusy();
            if (shouldPollFlashback) {
                FlashbackBridge.FlashbackStateSnapshot snap = FlashbackBridge.captureSnapshot(client);
                latestFlashbackState = snap;
                String sig = snap.diffSignature();
                if (!sig.equals(lastSentFlashbackSig) && bridgeClient != null && bridgeClient.isConnected()) {
                    lastSentFlashbackSig = sig;
                    bridgeClient.sendText(OverlayProtocol.buildFlashbackStateMessage(null, snap));
                }
            }
        }

        if (client.level != null) {
            if (telemetryTickCounter % 20 == 0) {
                long nowGameTime = client.level.getGameTime();
                long nowNanos = System.nanoTime();
                if (lastTpsGameTime >= 0L && nowGameTime > lastTpsGameTime && nowNanos > lastTpsWallNanos) {
                    double elapsedSec = (nowNanos - lastTpsWallNanos) / 1_000_000_000.0;
                    if (elapsedSec > 0.1) {
                        double sample = Math.max(0.0, Math.min(20.0, (nowGameTime - lastTpsGameTime) / elapsedSec));
                        estimatedTps = estimatedTps * 0.6 + sample * 0.4;
                    }
                }
                lastTpsGameTime = nowGameTime;
                lastTpsWallNanos = nowNanos;
            }
        } else {
            lastTpsGameTime = -1L;
            lastTpsWallNanos = 0L;
            estimatedTps = 20.0;
        }

        if (client.level != null && client.player != null) {
            boolean dead = client.player.isDeadOrDying();
            if (dead && !lastPlayerDead) {
                lastPlayerDead = true;
                if (OverlayClientConfig.getInstance().getWaypointHud().autoDeathPin()
                    && bridgeClient != null && bridgeClient.isConnected()) {
                    String dimKey = "overworld";
                    try {
                        //? if >=26.1 {
                        String rawDim = client.level.dimension().identifier().getPath();
                        //?} else {
                        /*String rawDim = client.level.dimension().location().getPath();*/
                        //?}
                        if (rawDim != null && !rawDim.isBlank()) dimKey = rawDim;
                    } catch (Throwable ignored) {}
                    WorldScopeResolver.WorldScope deathScope = WorldScopeResolver.resolve(client);
                    if (deathScope.isPresent()) {
                        currentWorldScope = deathScope;
                    }
                    bridgeClient.sendText(OverlayProtocol.buildPlayerDeathMessage(
                        client.player.getBlockX(),
                        client.player.getBlockY(),
                        client.player.getBlockZ(),
                        dimKey,
                        deathScope.worldLabel(),
                        deathScope.worldKey()
                    ));
                }
            } else if (!dead) {
                lastPlayerDead = false;
            }
        } else {
            lastPlayerDead = false;
        }

        if (bridgeClient == null || !bridgeClient.isConnected()) {
            if (sendTelemetry) telemetryTickCounter = 0;
            return;
        }

        GameContextGuard.ContextMode currentMode =
            client.level == null ? GameContextGuard.ContextMode.HOMESCREEN : GameContextGuard.ContextMode.IN_WORLD;

        boolean modeChanged = currentMode != lastReportedMode;
        if (modeChanged || (currentMode == GameContextGuard.ContextMode.IN_WORLD && telemetryTickCounter % 20 == 0)) {
            WorldScopeResolver.WorldScope nextScope = currentMode == GameContextGuard.ContextMode.IN_WORLD
                ? WorldScopeResolver.resolveCached(client, modeChanged || (telemetryTickCounter % 60 == 0))
                : WorldScopeResolver.WorldScope.none();
            boolean scopeChanged = !java.util.Objects.equals(nextScope.worldKey(), lastReportedWorldKey);
            currentWorldScope = nextScope;

            if (modeChanged || scopeChanged) {
                lastReportedMode = currentMode;
                lastReportedWorldKey = nextScope.worldKey();
                List<GameContextGuard.PendingModAction> flushed = modeChanged
                    ? contextGuard.updateMode(currentMode)
                    : List.of();
                String mcVersion = PlatformBridge.getMinecraftVersion();

                bridgeClient.sendText(
                    OverlayProtocol.buildContextMessage(
                        currentMode,
                        mcVersion,
                        PlatformBridge.getLoaderName(),
                        nextScope.worldLabel(),
                        nextScope
                    )
                );

                for (GameContextGuard.PendingModAction pending : flushed) {
                    applyHomescreenModAction(pending);
                }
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

            if (telemetryTickCounter % 10 == 0 || overlayVisible.get()) {
                syncDisplayStateIfChanged(client);
            }

            if (sendTelemetry) {
                telemetryTickCounter = 0;
                OverlayProtocol.HudTelemetry snap = latestTelemetry != null
                    ? latestTelemetry
                    : (needsFullTelemetry ? collectTelemetry(client) : collectLightweightTelemetry(client));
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

    public boolean shouldRenderStreamChatHud(Minecraft client) {
        if (client == null || client.level == null || client.options == null) {
            return false;
        }
        if (!OverlayClientConfig.getInstance().getStreamChatHud().pinned()) {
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

    public List<OverlayProtocol.StreamChatEntry> getStreamChatEntries() {
        return streamChatSnapshot;
    }

    public boolean isStreamChatConnected() {
        return streamChatConnected.get();
    }

    public SimpleVoiceChatBridge.SvcStateSnapshot getLatestSvcState() {
        return latestSvcState;
    }

    public boolean isFlashbackInstalled() {
        return GraphicsCompatDetector.getCached().flashback();
    }

    public OverlayProtocol.MusicHudState getLatestMusicHudState() {
        return latestMusicHudState;
    }

    public OverlayProtocol.ActiveWaypointTarget getActiveWaypointTarget() {
        return activeWaypointTarget;
    }

    public boolean shouldRenderPinnedWaypointHud(Minecraft client) {
        if (client == null || client.level == null || client.player == null || client.options == null) {
            return false;
        }
        if (!OverlayClientConfig.getInstance().getWaypointHud().pinned()) {
            return false;
        }
        OverlayProtocol.ActiveWaypointTarget target = activeWaypointTarget;
        if (target == null || !target.active()) {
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

    public WorldScopeResolver.WorldScope getCurrentWorldScope() {
        return currentWorldScope;
    }

    public void onClientChatRecorded(String text, boolean isPlayerMessage) {
        WorldScopeResolver.WorldScope scope = currentWorldScope;
        if (scope == null || !scope.isPresent()) {
            scope = WorldScopeResolver.resolve(Minecraft.getInstance());
            if (scope.isPresent()) {
                currentWorldScope = scope;
            }
        }
        ChatHistoryBuffer.ChatEntry entry = ChatHistoryBuffer.record(text, isPlayerMessage, scope);
        if (entry == null) {
            return;
        }
        if (bridgeClient != null && bridgeClient.isConnected() && (overlayVisible.get() || entry.mentioned())) {
            bridgeClient.sendText(ChatHistoryBuffer.buildLiveMessagePayload(entry).toString());
        }
    }

    public boolean shouldRenderPinnedMusicHud(Minecraft client) {
        if (client == null || client.level == null || client.options == null) {
            return false;
        }
        if (!OverlayClientConfig.getInstance().getMusicHud().pinned()) {
            return false;
        }
        OverlayProtocol.MusicHudState st = latestMusicHudState;
        if (st == null || !st.active() || st.title() == null || st.title().isBlank()) {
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

    public boolean shouldRenderPinnedVoiceHud(Minecraft client) {
        if (client == null || client.level == null || client.options == null) {
            return false;
        }
        if (!SimpleVoiceChatBridge.isInstalled() || !OverlayClientConfig.getInstance().getVoiceHud().pinned()) {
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

    /** Lightweight idle snapshot when both Overlay and Pinned HUD are closed. */
    private OverlayProtocol.HudTelemetry collectLightweightTelemetry(Minecraft client) {
        int fps = client.getFps();
        int screenW = client.getWindow() != null ? client.getWindow().getScreenWidth() : 1280;
        int screenH = client.getWindow() != null ? client.getWindow().getScreenHeight() : 720;

        Runtime rt = Runtime.getRuntime();
        long maxBytes = Math.max(1L, rt.maxMemory());
        long usedBytes = Math.max(0L, rt.totalMemory() - rt.freeMemory());
        int maxMb = (int) (maxBytes / (1024L * 1024L));
        int usedMb = (int) (usedBytes / (1024L * 1024L));
        int memPct = (int) Math.min(100L, Math.round((usedBytes * 100.0) / maxBytes));

        return new OverlayProtocol.HudTelemetry(
            fps, screenW, screenH, usedMb, maxMb, memPct,
            client.level != null && client.player != null,
            0, 0, 0, null, null, null, 0L, null, true, -1, 0
        );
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

        String dimension = cachedDimensionName;
        String rawDimKey = null;
        try {
            //? if >=26.1 {
            rawDimKey = client.level.dimension().identifier().toString();
            //?} else {
            /*rawDimKey = client.level.dimension().location().toString();*/
            //?}
            if (rawDimKey != null && !rawDimKey.equals(lastDimensionKey)) {
                lastDimensionKey = rawDimKey;
                cachedDimensionName = OverlayProtocol.formatRegistryName(rawDimKey);
            }
            dimension = cachedDimensionName;
        } catch (Throwable ignored) {
        }

        // Cache biome string per 4x4x4 biome quadrant + dimension to cut GC allocations on 8-16 GB JVMs
        int qx = x >> 2;
        int qy = y >> 2;
        int qz = z >> 2;
        if (qx != lastBiomeQx || qy != lastBiomeQy || qz != lastBiomeQz
            || !java.util.Objects.equals(rawDimKey, lastBiomeDimKey)) {
            lastBiomeQx = qx;
            lastBiomeQy = qy;
            lastBiomeQz = qz;
            lastBiomeDimKey = rawDimKey;
            String resolvedBiome = "Unknown";
            try {
                resolvedBiome = client.level.getBiome(client.player.blockPosition())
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
            cachedBiomeName = resolvedBiome;
        }
        String biome = cachedBiomeName;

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

    public boolean isCleanCaptureActive() {
        return cleanCaptureActive.get();
    }

    public boolean isNativeOverlayActive() {
        return nativeOverlayActive.get();
    }

    public String getDesktopPowerProfile() {
        return desktopPowerProfile;
    }

    public boolean isRadialWheelHeld() {
        return radialWheelHeld.get();
    }

    public double getRadialMouseGuiX() {
        return radialMouseGuiX;
    }

    public double getRadialMouseGuiY() {
        return radialMouseGuiY;
    }

    public void updateRadialCursor(Minecraft client, double rawX, double rawY) {
        if (client == null || client.getWindow() == null) return;
        int screenW = Math.max(1, client.getWindow().getScreenWidth());
        int screenH = Math.max(1, client.getWindow().getScreenHeight());
        int scaledW = Math.max(1, client.getWindow().getGuiScaledWidth());
        int scaledH = Math.max(1, client.getWindow().getGuiScaledHeight());
        this.radialMouseGuiX = (rawX * scaledW) / (double) screenW;
        this.radialMouseGuiY = (rawY * scaledH) / (double) screenH;
    }

    public void setRadialWheelHeld(boolean held) {
        Minecraft client = Minecraft.getInstance();
        if (held) {
            if (isOverlayVisible() || !isBridgeConnected() || !OverlayClientConfig.getInstance().isOverlayEnabled()) {
                return;
            }
            if (radialWheelHeld.getAndSet(true)) {
                return;
            }
            if (client != null) {
                client.execute(() -> {
                    if (client.getWindow() != null) {
                        this.radialMouseGuiX = client.getWindow().getGuiScaledWidth() / 2.0;
                        this.radialMouseGuiY = client.getWindow().getGuiScaledHeight() / 2.0;
                    }
                    if (client.mouseHandler != null) {
                        radialMouseGrabbedBefore =
                            client.level != null && !hasOpenScreen(client) && client.mouseHandler.isMouseGrabbed();
                        client.mouseHandler.releaseMouse();
                    }
                    ensureOsCursorVisible(client);
                });
            }
            return;
        }

        // Release without clicking strictly cancels the wheel without executing any action
        if (!radialWheelHeld.getAndSet(false)) {
            return;
        }
        restoreMouseAfterRadialClose(client);
    }

    public void handleRadialLeftClick(Minecraft client) {
        if (!radialWheelHeld.get() || client == null || client.getWindow() == null) {
            return;
        }
        List<String> slots = OverlayClientConfig.getInstance().getRadialSlots();
        int count = Math.min(8, slots.size());
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int hit = OverlayRenderer.hitTestRadialSlot(scaledW, scaledH, radialMouseGuiX, radialMouseGuiY, count);
        if (hit < 0 || hit >= slots.size()) {
            return;
        }

        String actionId = slots.get(hit);
        radialWheelHeld.set(false);

        if (bridgeClient != null && bridgeClient.isConnected()) {
            bridgeClient.sendText(OverlayProtocol.buildRadialActionMessage(actionId));
        }

        if (isOverlayPanelRadialAction(actionId)) {
            radialMouseGrabbedBefore = false;
            setOverlayVisible(true);
        } else {
            restoreMouseAfterRadialClose(client);
        }
    }

    private static boolean isOverlayPanelRadialAction(String actionId) {
        if (actionId == null) return false;
        return switch (actionId) {
            case "screenshot", "open-apps", "open-mods", "open-media" -> true;
            default -> false;
        };
    }

    private void restoreMouseAfterRadialClose(Minecraft client) {
        if (client == null) {
            radialMouseGrabbedBefore = false;
            return;
        }
        final boolean shouldRestoreGrab = radialMouseGrabbedBefore;
        radialMouseGrabbedBefore = false;
        client.execute(() -> {
            if (shouldRestoreGrab
                && client.mouseHandler != null
                && client.level != null
                && !hasOpenScreen(client)
                && !client.isPaused()
                && !isOverlayVisible()) {
                client.mouseHandler.grabMouse();
            } else {
                if (client.mouseHandler != null) {
                    client.mouseHandler.releaseMouse();
                }
                ensureOsCursorVisible(client);
            }
        });
    }

    private void syncDisplayStateIfChanged(Minecraft client) {
        if (client == null || client.getWindow() == null || bridgeClient == null || !bridgeClient.isConnected()) {
            return;
        }
        try {
            var window = client.getWindow();
            boolean fs = isWindowFullscreen(window);
            int x = window.getX();
            int y = window.getY();
            int w = window.getScreenWidth();
            int h = window.getScreenHeight();
            if (w <= 0 || h <= 0) {
                return;
            }
            if (fs != lastDisplayFullscreen || x != lastDisplayX || y != lastDisplayY || w != lastDisplayW || h != lastDisplayH) {
                lastDisplayFullscreen = fs;
                lastDisplayX = x;
                lastDisplayY = y;
                lastDisplayW = w;
                lastDisplayH = h;
                bridgeClient.sendText(OverlayProtocol.buildDisplayStateMessage(fs, x, y, w, h));
            }
        } catch (Throwable ignored) {
        }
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
                        mouseGrabbedBeforeOverlay =
                            client.level != null && !hasOpenScreen(client) && client.mouseHandler.isMouseGrabbed();
                        client.mouseHandler.releaseMouse();
                    }
                    ensureOsCursorVisible(client);
                    if (pauseOnOpen.get()
                        && client.level != null
                        && client.hasSingleplayerServer()
                        && !client.isPaused()) {
                        client.pauseGame(false);
                    }
                    //? if >=26.1 {
                    // Start SDL3 text input after pauseGame() so PauseScreen does not stop it.
                    // Native Overlay Mode receives OS keyboard input directly via Electron.
                    if (!nativeOverlayActive.get() && client.getWindow() != null) {
                        long handle = client.getWindow().handle();
                        sdlTextInputWasActive = SDLKeyboard.SDL_TextInputActive(handle);
                        client.textInputManager().startTextInput(this);
                        SDLKeyboard.SDL_StartTextInput(handle);
                    }
                    //?}
                    // Refresh full telemetry immediately on open so HUD panel never waits for next tick
                    OverlayProtocol.HudTelemetry fresh = collectTelemetry(client);
                    latestTelemetry = fresh;
                    if (bridgeClient != null && bridgeClient.isConnected()) {
                        bridgeClient.sendText(OverlayProtocol.buildTelemetryMessage(fresh));
                    }
                } else {
                    //? if >=26.1 {
                    if (client.getWindow() != null) {
                        client.textInputManager().stopTextInput(this);
                        long handle = client.getWindow().handle();
                        if (!sdlTextInputWasActive && !hasOpenScreen(client) && SDLKeyboard.SDL_TextInputActive(handle)) {
                            SDLKeyboard.SDL_StopTextInput(handle);
                        }
                    }
                    sdlTextInputWasActive = false;
                    //?}
                    boolean shouldGrab =
                        client.mouseHandler != null
                            && mouseGrabbedBeforeOverlay
                            && client.level != null
                            && !hasOpenScreen(client)
                            && !client.isPaused();
                    if (shouldGrab) {
                        client.mouseHandler.grabMouse();
                    } else {
                        if (client.mouseHandler != null) {
                            client.mouseHandler.releaseMouse();
                        }
                        ensureOsCursorVisible(client);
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

    private static boolean hasOpenScreen(Minecraft client) {
        if (client == null) return false;
        //? if >=26.1 {
        return client.gui != null && client.gui.screen() != null;
        //?} else {
        /*return client.screen != null;*/
        //?}
    }

    private static void ensureOsCursorVisible(Minecraft client) {
        if (client == null || client.getWindow() == null) return;
        try {
            //? if >=26.1 {
            long handle = client.getWindow().handle();
            SDLMouse.SDL_SetWindowRelativeMouseMode(handle, false);
            SDLMouse.SDL_ShowCursor();
            //?} else {
            /*long handle = client.getWindow().getWindow();
            GLFW.glfwSetInputMode(handle, GLFW.GLFW_CURSOR, GLFW.GLFW_CURSOR_NORMAL);*/
            //?}
        } catch (Throwable ignored) {
        }
    }

    public OverlayRenderer getRenderer() {
        return renderer;
    }

    public OverlayBridgeClient getBridgeClient() {
        return bridgeClient;
    }

    @Override
    public void onRgbaFrame(OverlayProtocol.RgbaFrame frame) {
        if (!companionOverlayActive || nativeOverlayActive.get()) {
            return;
        }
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
        lastDisplayW = -1;
        lastDisplayH = -1;
        lastReportedMode = null;
        lastReportedWorldKey = null;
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
            syncDisplayStateIfChanged(client);
            OverlayClientConfig cfg = OverlayClientConfig.getInstance();
            if (LoadModerKeyMappings.syncFromMinecraftIfChanged(cfg)) {
                cfg.save();
            }
            bridgeClient.sendText(
                OverlayProtocol.buildCompatCapabilitiesMessage(GraphicsCompatDetector.refresh())
            );
            bridgeClient.sendText(
                OverlayProtocol.buildConfigSyncMessage(
                    cfg.isPauseOnOpen(),
                    cfg.getKeybind(),
                    cfg.getHudConfig(),
                    cfg.getRadialKeybind()
                )
            );
        });
    }

    @Override
    public void onBridgeDisconnected() {
        lastSentWidth = -1;
        lastSentHeight = -1;
        lastDisplayW = -1;
        lastDisplayH = -1;
        lastReportedMode = null;
        lastReportedWorldKey = null;
        cleanCaptureActive.set(false);
        nativeOverlayActive.set(false);
        radialWheelHeld.set(false);
        radialMouseGrabbedBefore = false;
        streamChatConnected.set(false);
        synchronized (streamChatLock) {
            streamChatEntries.clear();
            streamChatSnapshot = List.of();
        }
        lastSentSvcSig = "";
        latestFlashbackState = FlashbackBridge.FlashbackStateSnapshot.notInstalled();
        lastSentFlashbackSig = "";
        overlayMusicPlaying = false;
        latestMusicHudState = OverlayProtocol.MusicHudState.empty();
        refreshWorld3dFastFlag();
        activeWaypointTarget = OverlayProtocol.ActiveWaypointTarget.empty();
        Minecraft client = Minecraft.getInstance();
        if (client != null) {
            client.execute(() -> {
                renderer.releaseTexture(client);
                MelodyCompatBridge.restoreIfDucked(client);
            });
        }
        if (isOverlayVisible()) {
            setOverlayVisible(false);
        }
    }

    public void syncKeybindsFromMinecraftControlsNow() {
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        if (LoadModerKeyMappings.syncFromMinecraftIfChanged(cfg)) {
            cfg.save();
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildConfigSyncMessage(
                        cfg.isPauseOnOpen(),
                        cfg.getKeybind(),
                        cfg.getHudConfig(),
                        cfg.getRadialKeybind()
                    )
                );
            }
        }
    }

    public void applyAndSyncConfigFromClient() {
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        this.pauseOnOpen.set(cfg.isPauseOnOpen());
        LoadModerKeyMappings.applyKeybindFromConfig(
            Minecraft.getInstance(),
            LoadModerKeyMappings.getToggleOverlayKey(),
            cfg.getKeybind()
        );
        LoadModerKeyMappings.applyKeybindFromConfig(
            Minecraft.getInstance(),
            LoadModerKeyMappings.getRadialWheelKey(),
            cfg.getRadialKeybind()
        );
        if (bridgeClient != null && bridgeClient.isConnected()) {
            bridgeClient.sendText(
                OverlayProtocol.buildConfigSyncMessage(
                    cfg.isPauseOnOpen(),
                    cfg.getKeybind(),
                    cfg.getHudConfig(),
                    cfg.getRadialKeybind(),
                    cfg.getPrivacyGuard(),
                    cfg.getStreamChatHud(),
                    cfg.getVoiceHud(),
                    cfg.getMusicHud(),
                    cfg.isAutoMuteGameMusic(),
                    cfg.getWaypointHud(),
                    cfg.getChatHistory(),
                    cfg.isOverlayEnabled(),
                    cfg.isWorld3dLyricsEnabled(),
                    cfg.getPowerProfile().wireId(),
                    cfg.getOverlayRenderMode().wireId(),
                    cfg.getBlurMode().wireId()
                )
            );
        }
        refreshWorld3dFastFlag();
        Minecraft mc = Minecraft.getInstance();
        if (mc != null && overlayMusicPlaying) {
            mc.execute(() -> MelodyCompatBridge.applyOverlayMusicState(mc, true, cfg.isAutoMuteGameMusic()));
        }
    }

    /** Reconciles Kill Switch state and pushes 2-way config sync after external screen edits. */
    public void syncConfigFromExternalScreen() {
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.save();
        if (cfg.isOverlayEnabled() != companionOverlayActive) {
            setMasterOverlayEnabled(cfg.isOverlayEnabled(), true, false);
            if (!cfg.isOverlayEnabled()) {
                return;
            }
        }
        applyAndSyncConfigFromClient();
    }

    @Override
    public void onOverlayConfigUpdated(boolean pauseGameOnOpen, OverlayClientConfig.OverlayKeybind keybind) {
        this.pauseOnOpen.set(pauseGameOnOpen);
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setPauseOnOpen(pauseGameOnOpen);
        if (keybind != null) {
            cfg.setKeybind(keybind);
            LoadModerKeyMappings.applyKeybindFromConfig(
                Minecraft.getInstance(),
                LoadModerKeyMappings.getToggleOverlayKey(),
                keybind
            );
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
    public void onStreamChatConfigUpdated(OverlayClientConfig.StreamChatHudConfig streamChatHud) {
        if (streamChatHud == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setStreamChatHud(streamChatHud);
        cfg.save();
        if (!streamChatHud.pinned()) {
            synchronized (streamChatLock) {
                streamChatEntries.clear();
                streamChatSnapshot = List.of();
            }
        }
        LOGGER.info(
            "Stream Chat HUD config synced: pinned={}, position={}, maxMessages={}",
            streamChatHud.pinned(),
            streamChatHud.position(),
            streamChatHud.maxMessages()
        );
    }

    @Override
    public void onStreamChatSync(List<OverlayProtocol.StreamChatEntry> messages, boolean connected) {
        streamChatConnected.set(connected);
        synchronized (streamChatLock) {
            streamChatEntries.clear();
            if (messages != null && !messages.isEmpty()) {
                int start = Math.max(0, messages.size() - 12);
                for (int i = start; i < messages.size(); i++) {
                    streamChatEntries.addLast(messages.get(i));
                }
            }
            streamChatSnapshot = List.copyOf(streamChatEntries);
        }
    }

    @Override
    public void onStreamChatMessage(OverlayProtocol.StreamChatEntry message) {
        if (message == null) return;
        streamChatConnected.set(true);
        synchronized (streamChatLock) {
            streamChatEntries.addLast(message);
            while (streamChatEntries.size() > 12) {
                streamChatEntries.removeFirst();
            }
            streamChatSnapshot = List.copyOf(streamChatEntries);
        }
    }

    @Override
    public void onStreamChatCleared() {
        synchronized (streamChatLock) {
            streamChatEntries.clear();
            streamChatSnapshot = List.of();
        }
    }

    @Override
    public void onPrivacyGuardUpdated(OverlayClientConfig.PrivacyGuardConfig privacyGuard) {
        if (privacyGuard == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setPrivacyGuard(privacyGuard);
        cfg.save();
        LOGGER.info("Privacy Guard synced: enabled={}, censorCoords={}", privacyGuard.enabled(), privacyGuard.censorCoords());
    }

    @Override
    public void onRadialKeybindUpdated(OverlayClientConfig.OverlayKeybind radialKeybind) {
        if (radialKeybind == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setRadialKeybind(radialKeybind);
        LoadModerKeyMappings.applyKeybindFromConfig(
            Minecraft.getInstance(),
            LoadModerKeyMappings.getRadialWheelKey(),
            radialKeybind
        );
        cfg.save();
        LOGGER.info("Radial Quick Wheel keybind synced: {}", radialKeybind.displayLabel());
    }

    @Override
    public void onRadialSlotsUpdated(List<String> radialSlots) {
        if (radialSlots == null || radialSlots.isEmpty()) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setRadialSlots(radialSlots);
        cfg.save();
        LOGGER.info("Radial Quick Wheel slots synced ({} entries)", cfg.getRadialSlots().size());
    }

    @Override
    public void onCleanCaptureChanged(boolean active) {
        cleanCaptureActive.set(active);
        LOGGER.info("Clean Capture OpenGL draw passthrough set to {}", active);
    }

    @Override
    public void onRenderModeUpdated(String mode, String powerProfile, String overlayRenderModePref, String blurMode) {
        boolean isNative = "native".equalsIgnoreCase(mode);
        boolean prev = nativeOverlayActive.getAndSet(isNative);
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        boolean cfgChanged = false;
        if (powerProfile != null && !powerProfile.isBlank()) {
            this.desktopPowerProfile = powerProfile.trim().toLowerCase(java.util.Locale.ROOT);
            OverlayClientConfig.PowerProfilePref parsedProfile = OverlayClientConfig.PowerProfilePref.fromWireId(this.desktopPowerProfile);
            if (cfg.getPowerProfile() != parsedProfile) {
                cfg.setPowerProfile(parsedProfile);
                cfgChanged = true;
            }
        }
        if (overlayRenderModePref != null && !overlayRenderModePref.isBlank()) {
            OverlayClientConfig.RenderModePref parsedRender = OverlayClientConfig.RenderModePref.fromWireId(overlayRenderModePref);
            if (cfg.getOverlayRenderMode() != parsedRender) {
                cfg.setOverlayRenderMode(parsedRender);
                cfgChanged = true;
            }
        }
        if (blurMode != null && !blurMode.isBlank()) {
            OverlayClientConfig.BlurModePref parsedBlur = OverlayClientConfig.BlurModePref.fromWireId(blurMode);
            if (cfg.getBlurMode() != parsedBlur) {
                cfg.setBlurMode(parsedBlur);
                cfgChanged = true;
            }
        }
        if (cfgChanged) {
            cfg.save();
        }
        if (isNative && !prev) {
            Minecraft client = Minecraft.getInstance();
            if (client != null) {
                client.execute(() -> renderer.releaseTexture(client));
            }
            if (bridgeClient != null) {
                bridgeClient.releaseRetainedBuffers();
            }
        }
        LOGGER.info(
            "Overlay render mode synced: mode={}, powerProfile={}, renderPref={}, blur={}",
            isNative ? "native" : "osr",
            this.desktopPowerProfile,
            cfg.getOverlayRenderMode().wireId(),
            cfg.getBlurMode().wireId()
        );
    }

    @Override
    public void onDisplayModeRequested(String mode) {
        Minecraft client = Minecraft.getInstance();
        if (client == null || mode == null || mode.isBlank()) {
            return;
        }
        client.execute(() -> {
            if (client.getWindow() == null) {
                return;
            }
            try {
                var window = client.getWindow();
                if ("borderless-for-capture".equalsIgnoreCase(mode)) {
                    if (isWindowFullscreen(window)) {
                        setWindowExclusiveFullscreen(window, false);
                        switchedFullscreenForCapture = true;
                        lastDisplayW = -1;
                        syncDisplayStateIfChanged(client);
                        LOGGER.info("Switched Minecraft from Exclusive Fullscreen to Borderless/Windowed for Clean Capture.");
                    }
                } else if ("restore-fullscreen".equalsIgnoreCase(mode)) {
                    if (switchedFullscreenForCapture && !isWindowFullscreen(window)) {
                        setWindowExclusiveFullscreen(window, true);
                        lastDisplayW = -1;
                        syncDisplayStateIfChanged(client);
                        LOGGER.info("Restored Minecraft Exclusive Fullscreen after Clean Capture ended.");
                    }
                    switchedFullscreenForCapture = false;
                }
            } catch (Throwable ex) {
                LOGGER.warn("Failed to switch display mode '{}': {}", mode, ex.getMessage());
            }
        });
    }

    private static boolean isWindowFullscreen(com.mojang.blaze3d.platform.Window window) {
        //? if >=26.1 {
        return window.isExclusiveFullscreen();
        //?} else {
        /*return window.isFullscreen() && GLFW.glfwGetWindowMonitor(window.getWindow()) != 0L;*/
        //?}
    }

    private static void setWindowExclusiveFullscreen(com.mojang.blaze3d.platform.Window window, boolean exclusive) {
        //? if >=26.1 {
        window.setExclusiveFullscreen(exclusive);
        window.updateFullscreenIfChanged();
        //?} else {
        /*if (window.isFullscreen() != exclusive) {
            window.toggleFullScreen();
        }*/
        //?}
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

    @Override
    public void onRuntimeModsListRequested(String requestId) {
        if (bridgeClient == null || !bridgeClient.isConnected()) return;
        try {
            String json = RuntimeModBridge.buildRuntimeModsPayload(requestId).toString();
            bridgeClient.sendText(json);
        } catch (Throwable ex) {
            LOGGER.warn("Failed to enumerate runtime mods: {}", ex.getMessage());
        }
    }

    @Override
    public void onOpenModConfigScreenRequested(String requestId, String modId) {
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildOpenConfigResultMessage(requestId, modId, false, "Minecraft client unavailable")
                );
            }
            return;
        }
        setOverlayVisible(false);
        client.execute(() -> {
            net.minecraft.client.gui.screens.Screen parent = RuntimeModBridge.getCurrentScreen(client);
            net.minecraft.client.gui.screens.Screen cfgScreen = RuntimeModBridge.resolveConfigScreen(client, modId, parent);
            if (cfgScreen != null) {
                RuntimeModBridge.setCurrentScreen(client, cfgScreen);
                if (bridgeClient != null && bridgeClient.isConnected()) {
                    bridgeClient.sendText(
                        OverlayProtocol.buildOpenConfigResultMessage(requestId, modId, true, null)
                    );
                }
            } else if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildOpenConfigResultMessage(
                        requestId,
                        modId,
                        false,
                        "No in-game config screen registered for " + modId
                    )
                );
            }
        });
    }

    @Override
    public void onGraphicsStatusRequested(String requestId) {
        if (bridgeClient == null || !bridgeClient.isConnected()) return;
        GraphicsCompatDetector.DetectedGraphicsStack stack = GraphicsCompatDetector.getCached();
        GraphicsCompatDetector.LiveShaderState liveShader = GraphicsCompatDetector.queryLiveShaderState();
        bridgeClient.sendText(OverlayProtocol.buildGraphicsStatusMessage(requestId, stack, liveShader));
    }

    @Override
    public void onResourcePacksListRequested(String requestId) {
        Minecraft client = Minecraft.getInstance();
        if (client == null || bridgeClient == null || !bridgeClient.isConnected()) return;
        client.execute(() -> {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(ResourcePackBridge.buildResourcePacksPayload(client, requestId).toString());
            }
        });
    }

    @Override
    public void onResourcePacksApplyRequested(String requestId, List<String> selectedIds) {
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("resourcepacks:apply-result", requestId, false, "Minecraft client unavailable")
                );
            }
            return;
        }
        client.execute(() -> {
            String err = ResourcePackBridge.applyResourcePacks(client, selectedIds);
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("resourcepacks:apply-result", requestId, err == null, err)
                );
            }
        });
    }

    @Override
    public void onKeybindsListRequested(String requestId) {
        Minecraft client = Minecraft.getInstance();
        if (client == null || bridgeClient == null || !bridgeClient.isConnected()) return;
        client.execute(() -> {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(KeybindBridge.buildKeybindsPayload(client, requestId).toString());
            }
        });
    }

    @Override
    public void onKeybindRebindRequested(
        String requestId,
        String name,
        String keyName,
        boolean shift,
        boolean ctrl,
        boolean alt,
        boolean unbound,
        boolean resetDefault
    ) {
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("keybinds:rebind-result", requestId, false, "Minecraft client unavailable")
                );
            }
            return;
        }
        client.execute(() -> {
            String err = KeybindBridge.applyRebind(client, name, keyName, shift, ctrl, alt, unbound, resetDefault);
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("keybinds:rebind-result", requestId, err == null, err)
                );
            }
        });
    }

    @Override
    public void onOpenControlsScreenRequested() {
        Minecraft client = Minecraft.getInstance();
        if (client == null) return;
        setOverlayVisible(false);
        client.execute(() -> KeybindBridge.openControlsScreen(client));
    }

    @Override
    public void onVoiceHudConfigUpdated(OverlayClientConfig.VoiceHudConfig voiceHud) {
        if (voiceHud == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setVoiceHud(voiceHud);
        cfg.save();
    }

    @Override
    public void onMusicHudConfigUpdated(OverlayClientConfig.MusicHudConfig musicHud) {
        if (musicHud == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setMusicHud(musicHud);
        cfg.save();
        refreshWorld3dFastFlag();
    }

    @Override
    public void onMusicHudSynced(OverlayProtocol.MusicHudState state) {
        this.latestMusicHudState = state != null ? state : OverlayProtocol.MusicHudState.empty();
        refreshWorld3dFastFlag();
    }

    @Override
    public void onAutoMuteGameMusicUpdated(boolean enabled) {
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setAutoMuteGameMusic(enabled);
        cfg.save();
        Minecraft client = Minecraft.getInstance();
        if (client != null) {
            client.execute(() -> MelodyCompatBridge.applyOverlayMusicState(client, overlayMusicPlaying, enabled));
        }
    }

    @Override
    public void onSvcStateRequested(String requestId) {
        Minecraft client = Minecraft.getInstance();
        if (bridgeClient == null || !bridgeClient.isConnected()) return;
        Runnable task = () -> {
            SimpleVoiceChatBridge.SvcStateSnapshot snap = SimpleVoiceChatBridge.captureSnapshot(client);
            latestSvcState = snap;
            lastSentSvcSig = snap.diffSignature();
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(OverlayProtocol.buildSvcStateMessage(requestId, snap));
            }
        };
        if (client != null) {
            client.execute(task);
        } else {
            task.run();
        }
    }

    @Override
    public void onSvcActionRequested(
        String requestId,
        String action,
        Boolean boolVal,
        Double volumeVal,
        String playerUuid
    ) {
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("svc:action-result", requestId, false, "Minecraft client unavailable")
                );
            }
            return;
        }
        client.execute(() -> {
            String err = SimpleVoiceChatBridge.executeAction(action, boolVal, volumeVal, playerUuid);
            SimpleVoiceChatBridge.SvcStateSnapshot fresh = SimpleVoiceChatBridge.captureSnapshot(client);
            latestSvcState = fresh;
            lastSentSvcSig = fresh.diffSignature();
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("svc:action-result", requestId, err == null, err)
                );
                bridgeClient.sendText(OverlayProtocol.buildSvcStateMessage(null, fresh));
            }
        });
    }

    @Override
    public void onFlashbackStateRequested(String requestId) {
        if (!companionOverlayActive) return;
        Minecraft client = Minecraft.getInstance();
        if (bridgeClient == null || !bridgeClient.isConnected()) return;
        Runnable task = () -> {
            if (!companionOverlayActive) return;
            FlashbackBridge.FlashbackStateSnapshot snap = FlashbackBridge.captureSnapshot(client);
            latestFlashbackState = snap;
            lastSentFlashbackSig = snap.diffSignature();
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(OverlayProtocol.buildFlashbackStateMessage(requestId, snap));
            }
        };
        if (client != null) {
            client.execute(task);
        } else {
            task.run();
        }
    }

    @Override
    public void onFlashbackActionRequested(String requestId, String action, com.google.gson.JsonObject payload) {
        if (!companionOverlayActive) return;
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("flashback:action-result", requestId, false, "Minecraft client unavailable")
                );
            }
            return;
        }
        client.execute(() -> {
            if (!companionOverlayActive) return;
            FlashbackBridge.ActionResult res = FlashbackBridge.executeAction(client, action, payload);
            if (res.success() && res.closeOverlay()) {
                setOverlayVisible(false);
            }
            FlashbackBridge.FlashbackStateSnapshot fresh = FlashbackBridge.captureSnapshot(client);
            latestFlashbackState = fresh;
            lastSentFlashbackSig = fresh.diffSignature();
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("flashback:action-result", requestId, res.success(), res.error())
                );
                bridgeClient.sendText(OverlayProtocol.buildFlashbackStateMessage(null, fresh));
            }
        });
    }

    @Override
    public void onMusicPlaybackStateUpdated(boolean playing, boolean autoMuteGameMusic) {
        overlayMusicPlaying = playing;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setAutoMuteGameMusic(autoMuteGameMusic);
        Minecraft client = Minecraft.getInstance();
        if (client != null) {
            client.execute(() -> MelodyCompatBridge.applyOverlayMusicState(client, playing, autoMuteGameMusic));
        }
    }

    @Override
    public void onWaypointHudConfigUpdated(OverlayClientConfig.WaypointHudConfig waypointHud) {
        if (waypointHud == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setWaypointHud(waypointHud);
        cfg.save();
    }

    @Override
    public void onActiveWaypointSynced(OverlayProtocol.ActiveWaypointTarget target) {
        this.activeWaypointTarget = target != null ? target : OverlayProtocol.ActiveWaypointTarget.empty();
    }

    @Override
    public void onChatHistoryConfigUpdated(OverlayClientConfig.ChatHistoryConfig chatHistory) {
        if (chatHistory == null) return;
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        cfg.setChatHistory(chatHistory);
        cfg.save();
    }

    @Override
    public void onChatHistoryRequested(String requestId, String worldKey) {
        if (bridgeClient == null || !bridgeClient.isConnected()) return;
        Minecraft client = Minecraft.getInstance();
        Runnable task = () -> {
            WorldScopeResolver.WorldScope active = client != null ? WorldScopeResolver.resolve(client) : currentWorldScope;
            if (active != null && active.isPresent()) {
                currentWorldScope = active;
            }
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(ChatHistoryBuffer.buildHistoryListPayload(requestId, worldKey, active).toString());
            }
        };
        if (client != null) {
            client.execute(task);
        } else {
            task.run();
        }
    }

    @Override
    public void onChatClearRequested(String worldKey) {
        String targetKey = (worldKey != null && !worldKey.isBlank())
            ? worldKey
            : (currentWorldScope != null ? currentWorldScope.worldKey() : "");
        if (!targetKey.isEmpty()) {
            ChatHistoryBuffer.clear(targetKey);
        }
    }

    @Override
    public void onServerInfoRequested(String requestId) {
        Minecraft client = Minecraft.getInstance();
        if (client == null || bridgeClient == null || !bridgeClient.isConnected()) return;
        client.execute(() -> {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(ServerInfoBridge.buildServerInfoPayload(client, requestId, estimatedTps).toString());
            }
        });
    }

    @Override
    public void onLagScanRequested(String requestId) {
        Minecraft client = Minecraft.getInstance();
        if (client == null || bridgeClient == null || !bridgeClient.isConnected()) return;
        client.execute(() -> {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(LagDiagnosticsBridge.buildLagScanPayload(client, requestId, estimatedTps).toString());
            }
        });
    }

    @Override
    public void onSparkCommandRequested(String requestId, String command) {
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("diagnostics:command-result", requestId, false, "Minecraft client unavailable")
                );
            }
            return;
        }
        client.execute(() -> {
            String err = LagDiagnosticsBridge.runSparkClientCommand(client, command);
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(
                    OverlayProtocol.buildSimpleResultMessage("diagnostics:command-result", requestId, err == null, err)
                );
            }
        });
    }

    private void refreshAndBroadcastCompatCapabilities() {
        GraphicsCompatDetector.DetectedGraphicsStack fresh = GraphicsCompatDetector.refresh();
        if (bridgeClient != null && bridgeClient.isConnected()) {
            bridgeClient.sendText(OverlayProtocol.buildCompatCapabilitiesMessage(fresh));
        }
    }

    private void applyHomescreenModAction(GameContextGuard.PendingModAction action) {
        Minecraft client = Minecraft.getInstance();
        if (client == null) {
            return;
        }
        // Lazy HotSwap: materialize agent JAR only when a live hot-swap action is actually requested
        try {
            dev.loadmoder.companion.hotswap.HotSwapAgent.ensureAgentJar(
                dev.loadmoder.companion.hotswap.HotSwapAgent.defaultAgentJarPath()
            );
        } catch (Throwable ignored) {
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
                    if (outcome.success() && !outcome.requiresRestart()) {
                        refreshAndBroadcastCompatCapabilities();
                    }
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
                    if (outcome.success() && !outcome.requiresRestart()) {
                        refreshAndBroadcastCompatCapabilities();
                    }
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
                if (outcome.success() && !outcome.requiresRestart()) {
                    refreshAndBroadcastCompatCapabilities();
                }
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
