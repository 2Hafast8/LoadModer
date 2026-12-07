package dev.loadmoder.companion.platform;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

//? if fabric {
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.impl.FabricLoaderImpl;
//?} elif neoforge {
/*import net.minecraft.SharedConstants;
import net.neoforged.fml.ModList;
import net.neoforged.fml.loading.FMLPaths;*/
//?} else {
/*import net.minecraft.SharedConstants;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.fml.loading.FMLPaths;*/
//?}

/**
 * Zero-dependency platform abstraction compiled via Stonecutter constants for Fabric/Quilt, NeoForge, and Forge.
 */
public final class PlatformBridge {
    private PlatformBridge() {}

    public static String getLoaderName() {
        //? if fabric {
        return "fabric";
        //?} elif neoforge {
        /*return "neoforge";*/
        //?} else {
        /*return "forge";*/
        //?}
    }

    public static String getMinecraftVersion() {
        //? if fabric {
        return FabricLoader.getInstance()
            .getModContainer("minecraft")
            .map(c -> c.getMetadata().getVersion().getFriendlyString())
            .orElse("unknown");
        //?} elif >=26.1 {
        /*try {
            return SharedConstants.getCurrentVersion().name();
        } catch (Throwable ignored) {
            return "unknown";
        }*/
        //?} else {
        /*try {
            return SharedConstants.getCurrentVersion().getName();
        } catch (Throwable ignored) {
            return "unknown";
        }*/
        //?}
    }

    public static boolean isModLoaded(String modId) {
        if (modId == null || modId.isBlank()) {
            return false;
        }
        try {
            //? if fabric {
            return FabricLoader.getInstance().isModLoaded(modId);
            //?} else {
            /*ModList modList = ModList.get();
            return modList != null && modList.isLoaded(modId);*/
            //?}
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static Path getGameDir() {
        //? if fabric {
        return FabricLoader.getInstance().getGameDir();
        //?} else {
        /*return FMLPaths.GAMEDIR.get();*/
        //?}
    }

    public static Path getLaunchDirectory() {
        //? if fabric {
        return FabricLoaderImpl.INSTANCE.getGameProvider().getLaunchDirectory();
        //?} else {
        /*return FMLPaths.GAMEDIR.get();*/
        //?}
    }

    public static String[] getLaunchArguments() {
        //? if fabric {
        String[] args = FabricLoaderImpl.INSTANCE.getGameProvider().getLaunchArguments(false);
        return args != null ? args : new String[0];
        //?} else {
        /*return parseCommandArgsAfterMainClass(System.getProperty("sun.java.command", ""));*/
        //?}
    }

    public static String defaultMainClass() {
        //? if fabric {
        return "net.fabricmc.loader.impl.launch.knot.KnotClient";
        //?} elif neoforge && >=26.1 {
        /*return "net.neoforged.fml.startup.Client";*/
        //?} else {
        /*return "cpw.mods.bootstraplauncher.BootstrapLauncher";*/
        //?}
    }

    static String[] parseCommandArgsAfterMainClass(String sunJavaCommand) {
        if (sunJavaCommand == null || sunJavaCommand.isBlank()) {
            return new String[0];
        }
        List<String> tokens = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < sunJavaCommand.length(); i++) {
            char c = sunJavaCommand.charAt(i);
            if (c == '"') {
                inQuotes = !inQuotes;
            } else if (Character.isWhitespace(c) && !inQuotes) {
                if (!current.isEmpty()) {
                    tokens.add(current.toString());
                    current.setLength(0);
                }
            } else {
                current.append(c);
            }
        }
        if (!current.isEmpty()) {
            tokens.add(current.toString());
        }
        if (tokens.size() <= 1) {
            return new String[0];
        }
        return tokens.subList(1, tokens.size()).toArray(new String[0]);
    }
}
