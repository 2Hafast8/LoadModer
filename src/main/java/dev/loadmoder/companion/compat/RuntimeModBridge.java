package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.loadmoder.companion.gui.LoadModerConfigScreen;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
//? if fabric {
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.ModContainer;
import net.fabricmc.loader.api.metadata.CustomValue;
import net.fabricmc.loader.api.metadata.ModMetadata;
import net.fabricmc.loader.api.metadata.Person;
//?} elif neoforge {
/*import net.neoforged.fml.ModList;
import net.neoforged.neoforge.client.gui.IConfigScreenFactory;
import net.neoforged.neoforgespi.language.IModInfo;*/
//?} else {
/*import net.minecraftforge.client.ConfigScreenHandler;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.forgespi.language.IModInfo;*/
//?}
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * On-demand runtime mod enumerator and config screen launcher across Fabric, NeoForge, and Forge.
 */
public final class RuntimeModBridge {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    private RuntimeModBridge() {}

    public static JsonObject buildRuntimeModsPayload(String requestId) {
        JsonObject root = new JsonObject();
        root.addProperty("type", "mods:runtime-list");
        root.addProperty("requestId", requestId == null ? "" : requestId);
        root.addProperty("modMenuInstalled", GraphicsCompatDetector.getCached().modMenu());

        JsonArray arr = new JsonArray();
        //? if fabric {
        Set<String> configurableIds = discoverFabricConfigurableModIds();
        List<ModContainer> all = FabricLoader.getInstance().getAllMods().stream()
            .sorted(Comparator.comparing(c -> c.getMetadata().getName().toLowerCase(Locale.ROOT)))
            .toList();
        for (ModContainer container : all) {
            ModMetadata meta = container.getMetadata();
            String id = meta.getId();
            boolean isBuiltin = isBuiltinModId(id);
            boolean isLibrary = isFabricLibraryMod(meta);
            boolean hasConfig = isSelfModId(id) || configurableIds.contains(id);

            JsonObject obj = new JsonObject();
            obj.addProperty("id", id);
            obj.addProperty("name", meta.getName() != null ? meta.getName() : id);
            obj.addProperty("version", meta.getVersion() != null ? meta.getVersion().getFriendlyString() : "?");
            obj.addProperty("description", meta.getDescription() != null ? meta.getDescription() : "");
            JsonArray authors = new JsonArray();
            for (Person p : meta.getAuthors()) {
                if (p != null && p.getName() != null && !p.getName().isBlank()) {
                    authors.add(p.getName());
                }
            }
            obj.add("authors", authors);
            obj.addProperty("hasConfigScreen", hasConfig);
            obj.addProperty("isLibrary", isLibrary);
            obj.addProperty("isBuiltin", isBuiltin);
            arr.add(obj);
        }
        //?} elif neoforge {
        /*ModList modList = ModList.get();
        if (modList != null) {
            List<IModInfo> sorted = modList.getMods().stream()
                .sorted(Comparator.comparing(m -> m.getDisplayName().toLowerCase(Locale.ROOT)))
                .toList();
            for (IModInfo info : sorted) {
                String id = info.getModId();
                boolean hasConfig = isSelfModId(id)
                    || modList.getModContainerById(id)
                        .flatMap(c -> c.getCustomExtension(IConfigScreenFactory.class))
                        .isPresent();
                JsonObject obj = new JsonObject();
                obj.addProperty("id", id);
                obj.addProperty("name", info.getDisplayName() != null ? info.getDisplayName() : id);
                obj.addProperty("version", info.getVersion() != null ? info.getVersion().toString() : "?");
                obj.addProperty("description", info.getDescription() != null ? info.getDescription() : "");
                obj.add("authors", extractForgeAuthors(info));
                obj.addProperty("hasConfigScreen", hasConfig);
                obj.addProperty("isLibrary", isHeuristicLibraryId(id));
                obj.addProperty("isBuiltin", isBuiltinModId(id));
                arr.add(obj);
            }
        }*/
        //?} else {
        /*ModList modList = ModList.get();
        if (modList != null) {
            List<IModInfo> sorted = modList.getMods().stream()
                .sorted(Comparator.comparing(m -> m.getDisplayName().toLowerCase(Locale.ROOT)))
                .toList();
            for (IModInfo info : sorted) {
                String id = info.getModId();
                boolean hasConfig = isSelfModId(id)
                    || modList.getModContainerById(id)
                        .flatMap(c -> c.getCustomExtension(ConfigScreenHandler.ConfigScreenFactory.class))
                        .isPresent();
                JsonObject obj = new JsonObject();
                obj.addProperty("id", id);
                obj.addProperty("name", info.getDisplayName() != null ? info.getDisplayName() : id);
                obj.addProperty("version", info.getVersion() != null ? info.getVersion().toString() : "?");
                obj.addProperty("description", info.getDescription() != null ? info.getDescription() : "");
                obj.add("authors", extractForgeAuthors(info));
                obj.addProperty("hasConfigScreen", hasConfig);
                obj.addProperty("isLibrary", isHeuristicLibraryId(id));
                obj.addProperty("isBuiltin", isBuiltinModId(id));
                arr.add(obj);
            }
        }*/
        //?}
        root.add("mods", arr);
        return root;
    }

    public static Screen resolveConfigScreen(Minecraft client, String modId, Screen parent) {
        if (client == null || modId == null || modId.isBlank()) {
            return null;
        }
        if (isSelfModId(modId)) {
            return new LoadModerConfigScreen(parent);
        }

        //? if fabric {
        try {
            Class<?> modMenuCls = Class.forName("com.terraformersmc.modmenu.ModMenu");
            Method getCfg = modMenuCls.getMethod("getConfigScreen", String.class, Screen.class);
            Object result = getCfg.invoke(null, modId, parent);
            if (result instanceof Screen screen) {
                return screen;
            }
        } catch (Throwable ignored) {
        }

        // Fallback: inspect Fabric "modmenu" entrypoints directly when Mod Menu is absent.
        try {
            var containers = FabricLoader.getInstance().getEntrypointContainers("modmenu", Object.class);
            for (var ep : containers) {
                try {
                    Object apiObj = ep.getEntrypoint();
                    if (apiObj == null) continue;
                    if (modId.equals(ep.getProvider().getMetadata().getId())) {
                        Method getFactory = apiObj.getClass().getMethod("getModConfigScreenFactory");
                        Object factory = getFactory.invoke(apiObj);
                        Screen screen = invokeConfigScreenFactory(factory, parent);
                        if (screen != null) {
                            return screen;
                        }
                    }
                    try {
                        Method getProvided = apiObj.getClass().getMethod("getProvidedConfigScreenFactories");
                        Object mapObj = getProvided.invoke(apiObj);
                        if (mapObj instanceof java.util.Map<?, ?> provided && provided.containsKey(modId)) {
                            Screen screen = invokeConfigScreenFactory(provided.get(modId), parent);
                            if (screen != null) {
                                return screen;
                            }
                        }
                    } catch (Throwable ignored) {
                    }
                } catch (Throwable ignored) {
                }
            }
        } catch (Throwable ex) {
            LOGGER.warn("Failed to open Fabric config screen for {}: {}", modId, ex.getMessage());
        }
        return null;
        //?} elif neoforge {
        /*try {
            ModList modList = ModList.get();
            if (modList == null) return null;
            var containerOpt = modList.getModContainerById(modId);
            if (containerOpt.isEmpty()) return null;
            var container = containerOpt.get();
            var ext = container.getCustomExtension(IConfigScreenFactory.class);
            return ext.map(f -> f.createScreen(container, parent)).orElse(null);
        } catch (Throwable ex) {
            LOGGER.warn("Failed to open NeoForge config screen for {}: {}", modId, ex.getMessage());
            return null;
        }*/
        //?} else {
        /*try {
            ModList modList = ModList.get();
            if (modList == null) return null;
            var containerOpt = modList.getModContainerById(modId);
            if (containerOpt.isEmpty()) return null;
            var ext = containerOpt.get().getCustomExtension(ConfigScreenHandler.ConfigScreenFactory.class);
            return ext.map(f -> f.screenFunction().apply(client, parent)).orElse(null);
        } catch (Throwable ex) {
            LOGGER.warn("Failed to open Forge config screen for {}: {}", modId, ex.getMessage());
            return null;
        }*/
        //?}
    }

    public static Screen getCurrentScreen(Minecraft client) {
        if (client == null) return null;
        //? if >=26.1 {
        return client.gui != null ? client.gui.screen() : null;
        //?} else {
        /*return client.screen;*/
        //?}
    }

    public static void setCurrentScreen(Minecraft client, Screen screen) {
        if (client == null) return;
        //? if >=26.1 {
        if (client.gui != null) {
            client.gui.setScreen(screen);
        }
        //?} else {
        /*client.setScreen(screen);*/
        //?}
    }

    private static boolean isSelfModId(String id) {
        return "loadmoder_companion".equals(id) || "loadmoder-companion".equals(id);
    }

    //? if !fabric {
    /*private static JsonArray extractForgeAuthors(IModInfo info) {
        JsonArray authors = new JsonArray();
        if (info == null || info.getConfig() == null) {
            return authors;
        }
        try {
            var opt = info.getConfig().getConfigElement("authors");
            if (opt.isPresent()) {
                Object val = opt.get();
                if (val instanceof String s && !s.isBlank()) {
                    for (String part : s.split(",")) {
                        String trimmed = part.trim();
                        if (!trimmed.isEmpty()) authors.add(trimmed);
                    }
                } else if (val instanceof java.util.Collection<?> col) {
                    for (Object item : col) {
                        if (item != null) {
                            String trimmed = item.toString().trim();
                            if (!trimmed.isEmpty()) authors.add(trimmed);
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return authors;
    }*/
    //?}

    private static boolean isBuiltinModId(String id) {
        if (id == null) return true;
        return "minecraft".equals(id)
            || "java".equals(id)
            || "fabricloader".equals(id)
            || "forge".equals(id)
            || "neoforge".equals(id)
            || "fmlcore".equals(id)
            || "javafmllanguage".equals(id)
            || "lowcodelanguage".equals(id)
            || "mclanguage".equals(id);
    }

    private static boolean isHeuristicLibraryId(String id) {
        if (id == null) return false;
        String lower = id.toLowerCase(Locale.ROOT);
        return lower.startsWith("fabric-")
            || lower.endsWith("-api")
            || lower.endsWith("_api")
            || lower.endsWith("lib")
            || lower.contains("library")
            || "cloth-config".equals(lower)
            || "architectury".equals(lower)
            || "kotlinforforge".equals(lower)
            || "fabric-language-kotlin".equals(lower);
    }

    //? if fabric {
    private static boolean isFabricLibraryMod(ModMetadata meta) {
        String id = meta.getId();
        if (isHeuristicLibraryId(id)) return true;
        try {
            CustomValue mm = meta.getCustomValue("modmenu");
            if (mm != null && mm.getType() == CustomValue.CvType.OBJECT) {
                CustomValue badges = mm.getAsObject().get("badges");
                if (badges != null && badges.getType() == CustomValue.CvType.ARRAY) {
                    for (CustomValue b : badges.getAsArray()) {
                        if (b.getType() == CustomValue.CvType.STRING && "library".equalsIgnoreCase(b.getAsString())) {
                            return true;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    private static Screen invokeConfigScreenFactory(Object factory, Screen parent) {
        if (factory == null) return null;
        // Invoke via public interface so synthetic lambda classes do not trigger IllegalAccessException.
        try {
            Class<?> factoryIface = Class.forName("com.terraformersmc.modmenu.api.ConfigScreenFactory");
            if (factoryIface.isInstance(factory)) {
                Method create = factoryIface.getMethod("create", Screen.class);
                Object created = create.invoke(factory, parent);
                if (created instanceof Screen screen) {
                    return screen;
                }
            }
        } catch (Throwable ignored) {
        }
        for (Class<?> iface : factory.getClass().getInterfaces()) {
            if (!Modifier.isPublic(iface.getModifiers())) continue;
            try {
                Method create = iface.getMethod("create", Screen.class);
                Object created = create.invoke(factory, parent);
                if (created instanceof Screen screen) {
                    return screen;
                }
            } catch (Throwable ignored) {
            }
        }
        try {
            Method create = factory.getClass().getMethod("create", Screen.class);
            Object created = create.invoke(factory, parent);
            if (created instanceof Screen screen) {
                return screen;
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private static Set<String> discoverFabricConfigurableModIds() {
        Set<String> ids = new HashSet<>();
        ids.add("loadmoder_companion");
        ids.add("loadmoder-companion");
        boolean modMenuQueried = false;
        try {
            Class<?> modMenuCls = Class.forName("com.terraformersmc.modmenu.ModMenu");
            try {
                Method hasCfg = modMenuCls.getMethod("hasConfigScreen", String.class);
                for (ModContainer c : FabricLoader.getInstance().getAllMods()) {
                    String modId = c.getMetadata().getId();
                    Object res = hasCfg.invoke(null, modId);
                    if (Boolean.TRUE.equals(res)) {
                        ids.add(modId);
                    }
                }
                modMenuQueried = true;
            } catch (Throwable ignored) {
            }
            if (!modMenuQueried) {
                try {
                    var field = modMenuCls.getDeclaredField("configScreenFactories");
                    field.setAccessible(true);
                    Object mapObj = field.get(null);
                    if (mapObj instanceof java.util.Map<?, ?> map) {
                        for (Object k : map.keySet()) {
                            if (k instanceof String s) ids.add(s);
                        }
                        modMenuQueried = true;
                    }
                } catch (Throwable ignored) {
                }
            }
        } catch (Throwable ignored) {
        }
        if (!modMenuQueried) {
            try {
                var containers = FabricLoader.getInstance().getEntrypointContainers("modmenu", Object.class);
                for (var ep : containers) {
                    try {
                        Object apiObj = ep.getEntrypoint();
                        if (apiObj == null) continue;
                        try {
                            Method getFactory = apiObj.getClass().getMethod("getModConfigScreenFactory");
                            if (!"com.terraformersmc.modmenu.api.ModMenuApi".equals(getFactory.getDeclaringClass().getName())) {
                                ids.add(ep.getProvider().getMetadata().getId());
                            }
                        } catch (Throwable ignored) {
                        }
                        try {
                            Method getProvided = apiObj.getClass().getMethod("getProvidedConfigScreenFactories");
                            Object mapObj = getProvided.invoke(apiObj);
                            if (mapObj instanceof java.util.Map<?, ?> provided) {
                                for (Object k : provided.keySet()) {
                                    if (k instanceof String s) ids.add(s);
                                }
                            }
                        } catch (Throwable ignored) {
                        }
                    } catch (Throwable ignored) {
                    }
                }
            } catch (Throwable ignored) {
            }
        }
        return ids;
    }
    //?}
}
