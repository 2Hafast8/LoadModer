package dev.loadmoder.companion.compat;

import dev.loadmoder.companion.platform.PlatformBridge;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;

public final class GraphicsCompatDetector {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static volatile DetectedGraphicsStack cachedStack;

    public record DetectedGraphicsStack(
        boolean sodium,
        boolean embeddium,
        boolean rubidium,
        boolean iris,
        boolean oculus,
        boolean optifine,
        boolean vulkanMod,
        boolean modMenu,
        boolean litematica,
        boolean controlling,
        boolean searchables,
        boolean voicechat,
        boolean melody,
        boolean xaeroMinimap,
        boolean xaeroWorldMap,
        boolean spark,
        boolean flashback
    ) {
        public String summaryLabel() {
            List<String> names = new ArrayList<>();
            if (sodium) names.add("Sodium");
            if (embeddium) names.add("Embeddium");
            if (rubidium) names.add("Rubidium");
            if (iris) names.add("Iris");
            if (oculus) names.add("Oculus");
            if (optifine) names.add("OptiFine");
            if (vulkanMod) names.add("VulkanMod");
            if (names.isEmpty()) return "Vanilla Renderer";
            return String.join(" + ", names);
        }

        public String ecosystemSummaryLabel() {
            List<String> extras = new ArrayList<>();
            if (modMenu) {
                //? if fabric {
                extras.add("ModMenu");
                //?} else {
                /*extras.add(PlatformBridge.isModLoaded("configured") ? "ModList (+Configured)" : "ModList");*/
                //?}
            }
            if (litematica) extras.add("Litematica");
            if (controlling) extras.add("Controlling");
            if (searchables) extras.add("Searchables");
            if (voicechat) extras.add("SimpleVoiceChat");
            if (melody) extras.add("Melody");
            if (xaeroMinimap || xaeroWorldMap) extras.add("Xaero");
            if (spark) extras.add("Spark");
            if (flashback) extras.add("Flashback");
            return extras.isEmpty() ? "Vanilla (Standard)" : String.join(", ", extras);
        }

        public boolean hasShaderMod() {
            return iris || oculus || optifine;
        }
    }

    private GraphicsCompatDetector() {}

    public static DetectedGraphicsStack getCached() {
        DetectedGraphicsStack current = cachedStack;
        if (current != null) {
            return current;
        }
        return refresh();
    }

    public static DetectedGraphicsStack refresh() {
        SimpleVoiceChatBridge.resetInstalledCache();
        FlashbackBridge.resetInstalledCache();
        DetectedGraphicsStack fresh = detect();
        cachedStack = fresh;
        return fresh;
    }

    public static DetectedGraphicsStack detect() {
        boolean embeddium = PlatformBridge.isModLoaded("embeddium")
            || isClassPresent("org.embeddedt.embeddium.impl.Embeddium")
            || isClassPresent("org.embeddedt.embeddium.api.EmbeddiumConstants");
        boolean rubidium = PlatformBridge.isModLoaded("rubidium") && !embeddium;
        boolean sodium = isModOrClassPresent("sodium", "net.caffeinemc.mods.sodium.client.SodiumClientMod")
            || (!embeddium && !rubidium && isClassPresent("me.jellysquid.mods.sodium.client.SodiumClientMod"));
        // Check Oculus modId first because Oculus 1.8.0 (Forge 1.20.1) moved its main class to net.irisshaders.iris.Iris
        boolean oculus = PlatformBridge.isModLoaded("oculus") || isClassPresent("net.coderbot.iris.Iris");
        boolean iris = PlatformBridge.isModLoaded("iris")
            || (!oculus && isClassPresent("net.irisshaders.iris.Iris"));
        if (iris) {
            oculus = false;
        }
        boolean optifine = isClassPresent("net.optifine.Config");
        boolean vulkanMod = isModOrClassPresent("vulkanmod", "net.vulkanmod.Initializer");
        //? if fabric {
        boolean modMenu = isModOrClassPresent("modmenu", "com.terraformersmc.modmenu.api.ModMenuApi");
        //?} else {
        /*boolean modMenu = true;*/
        //?}
        boolean litematica = isModOrClassPresent("litematica", "fi.dy.masa.litematica.Litematica")
            || PlatformBridge.isModLoaded("forgematica");
        boolean controlling = PlatformBridge.isModLoaded("controlling")
            || isClassPresent("com.blamejared.controlling.ControllingCommon")
            || isClassPresent("com.blamejared.controlling.ControllingConstants")
            || isClassPresent("com.blamejared.controlling.Controlling");
        boolean searchables = PlatformBridge.isModLoaded("searchables")
            || isClassPresent("com.blamejared.searchables.api.SearchableType")
            || isClassPresent("com.blamejared.searchables.api.SearchablesConstants")
            || isClassPresent("com.blamejared.searchables.Searchables");
        boolean voicechat = SimpleVoiceChatBridge.isInstalled();
        boolean melody = MelodyCompatBridge.isMelodyInstalled();
        boolean xaeroMinimap = PlatformBridge.isModLoaded("xaerominimap")
            || PlatformBridge.isModLoaded("xaerominimapfair")
            || isClassPresent("xaero.common.XaeroMinimapSession")
            || isClassPresent("xaero.hud.minimap.BuiltInHudModules");
        boolean xaeroWorldMap = isModOrClassPresent("xaeroworldmap", "xaero.map.WorldMap");
        boolean spark = LagDiagnosticsBridge.isSparkInstalled();
        boolean flashback = FlashbackBridge.isInstalled();

        return new DetectedGraphicsStack(
            sodium,
            embeddium,
            rubidium,
            iris,
            oculus,
            optifine,
            vulkanMod,
            modMenu,
            litematica,
            controlling,
            searchables,
            voicechat,
            melody,
            xaeroMinimap,
            xaeroWorldMap,
            spark,
            flashback
        );
    }

    public record LiveShaderState(
        boolean known,
        boolean enabled,
        String activePack
    ) {
        public static LiveShaderState unknown() {
            return new LiveShaderState(false, false, "");
        }
    }

    /**
     * Reads the live in-memory shader pack & enabled state directly from Iris / Oculus
     * so Overlay UI never drifts out of sync with in-game shader toggles.
     */
    public static LiveShaderState queryLiveShaderState() {
        String[] irisClasses = {
            "net.irisshaders.iris.Iris",
            "net.coderbot.iris.Iris"
        };
        for (String clsName : irisClasses) {
            try {
                Class<?> irisClass = Class.forName(clsName);
                Method getConfig = irisClass.getMethod("getIrisConfig");
                Object irisConfig = getConfig.invoke(null);
                if (irisConfig == null) continue;

                boolean enabled = false;
                try {
                    Method areEnabled = irisConfig.getClass().getMethod("areShadersEnabled");
                    Object val = areEnabled.invoke(irisConfig);
                    enabled = Boolean.TRUE.equals(val);
                } catch (Throwable ignored) {}

                String packName = "";
                try {
                    Method getPackOpt = irisConfig.getClass().getMethod("getShaderPackName");
                    Object opt = getPackOpt.invoke(irisConfig);
                    if (opt instanceof java.util.Optional<?> optional && optional.isPresent()) {
                        packName = String.valueOf(optional.get()).trim();
                    } else if (opt instanceof String s) {
                        packName = s.trim();
                    }
                } catch (Throwable ignored) {}

                if (packName.isEmpty()) {
                    try {
                        Method getCurr = irisClass.getMethod("getCurrentPackName");
                        Object curr = getCurr.invoke(null);
                        if (curr instanceof String s) {
                            packName = s.trim();
                        }
                    } catch (Throwable ignored) {}
                }

                if ("(internal)".equalsIgnoreCase(packName) || "OFF".equalsIgnoreCase(packName)) {
                    packName = "";
                }
                if (packName.isEmpty()) {
                    enabled = false;
                }
                return new LiveShaderState(true, enabled, packName);
            } catch (ClassNotFoundException ignored) {
            } catch (Throwable ignored) {
            }
        }
        return LiveShaderState.unknown();
    }

    public static boolean tryReloadShaders() {
        String[] irisClasses = {
            "net.irisshaders.iris.Iris",
            "net.coderbot.iris.Iris"
        };
        for (String clsName : irisClasses) {
            try {
                Class<?> irisClass = Class.forName(clsName);
                // Re-read config/iris.properties (or oculus.properties) into IrisConfig before reloading
                try {
                    Method getConfig = irisClass.getMethod("getIrisConfig");
                    Object irisConfig = getConfig.invoke(null);
                    if (irisConfig != null) {
                        Method loadCfg = irisConfig.getClass().getMethod("load");
                        loadCfg.invoke(irisConfig);
                    }
                } catch (Throwable ignored) {
                }
                // Clear pending in-memory option queue so freshly written <pack>.txt takes full effect
                try {
                    Method getQueue = irisClass.getMethod("getShaderPackOptionQueue");
                    Object queue = getQueue.invoke(null);
                    if (queue instanceof java.util.Map<?, ?> map) {
                        map.clear();
                    }
                } catch (Throwable ignored) {
                }
                Method reload = irisClass.getMethod("reload");
                reload.invoke(null);
                LOGGER.info("Reloaded shader pipeline live via {}.", clsName);
                return true;
            } catch (ClassNotFoundException ignored) {
            } catch (Throwable ex) {
                LOGGER.warn("Failed to invoke shader reload on {}: {}", clsName, ex.getMessage());
            }
        }
        try {
            Class<?> optiShaders = Class.forName("net.optifine.shaders.Shaders");
            Method loadPack = optiShaders.getMethod("loadShaderPack");
            loadPack.invoke(null);
            LOGGER.info("Reloaded shader pipeline live via OptiFine Shaders.loadShaderPack().");
            return true;
        } catch (ClassNotFoundException ignored) {
        } catch (Throwable ex) {
            LOGGER.warn("Failed to invoke OptiFine shader reload: {}", ex.getMessage());
        }
        return false;
    }

    private static boolean isModOrClassPresent(String modId, String className) {
        if (PlatformBridge.isModLoaded(modId)) {
            return true;
        }
        return isClassPresent(className);
    }

    private static boolean isClassPresent(String className) {
        try {
            Class.forName(className, false, GraphicsCompatDetector.class.getClassLoader());
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }
}
