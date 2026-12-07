package dev.loadmoder.companion.compat;

import dev.loadmoder.companion.platform.PlatformBridge;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;

/**
 * Runtime-only cross-loader graphics & shader mod detector (zero compile-time hard dependencies).
 * Recognizes Sodium, Iris, Embeddium, Rubidium, Oculus, OptiFine, VulkanMod, and Mod Menu.
 */
public final class GraphicsCompatDetector {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    public record DetectedGraphicsStack(
        boolean sodium,
        boolean embeddium,
        boolean rubidium,
        boolean iris,
        boolean oculus,
        boolean optifine,
        boolean vulkanMod,
        boolean modMenu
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

        public boolean hasPerformanceMod() {
            return sodium || embeddium || rubidium || vulkanMod;
        }

        public boolean hasShaderMod() {
            return iris || oculus || optifine;
        }
    }

    private GraphicsCompatDetector() {}

    public static DetectedGraphicsStack detect() {
        boolean sodium = isModOrClassPresent("sodium", "net.caffeinemc.mods.sodium.client.SodiumClientMod")
            || isClassPresent("me.jellysquid.mods.sodium.client.SodiumClientMod");
        boolean embeddium = isModOrClassPresent("embeddium", "org.embeddedt.embeddium.impl.Embeddium");
        boolean rubidium = isModOrClassPresent("rubidium", "me.jellysquid.mods.sodium.client.SodiumClientMod") && !sodium;
        boolean iris = isModOrClassPresent("iris", "net.irisshaders.iris.Iris");
        boolean oculus = isModOrClassPresent("oculus", "net.coderbot.iris.Iris") && !iris;
        boolean optifine = isClassPresent("net.optifine.Config");
        boolean vulkanMod = isModOrClassPresent("vulkanmod", "net.vulkanmod.Initializer");
        boolean modMenu = isModOrClassPresent("modmenu", "com.terraformersmc.modmenu.api.ModMenuApi");

        return new DetectedGraphicsStack(sodium, embeddium, rubidium, iris, oculus, optifine, vulkanMod, modMenu);
    }

    /**
     * Triggers live shader pipeline reload across Iris (Fabric/NeoForge) and Oculus (Forge/NeoForge).
     */
    public static boolean tryReloadShaders() {
        String[] irisClasses = {
            "net.irisshaders.iris.Iris",
            "net.coderbot.iris.Iris"
        };
        for (String clsName : irisClasses) {
            try {
                Class<?> irisClass = Class.forName(clsName);
                Method reload = irisClass.getMethod("reload");
                reload.invoke(null);
                LOGGER.info("Reloaded shader pipeline live via {}.", clsName);
                return true;
            } catch (ClassNotFoundException ignored) {
            } catch (Exception ex) {
                LOGGER.warn("Failed to invoke shader reload on {}: {}", clsName, ex.getMessage());
            }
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
