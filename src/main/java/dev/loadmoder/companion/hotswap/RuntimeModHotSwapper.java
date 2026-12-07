package dev.loadmoder.companion.hotswap;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import dev.loadmoder.companion.mixin.OptionsAccessor;
import dev.loadmoder.companion.platform.PlatformBridge;
//? if fabric {
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.impl.FabricLoaderImpl;
import net.fabricmc.loader.impl.discovery.ModCandidateImpl;
import net.fabricmc.loader.impl.launch.FabricLauncher;
import net.fabricmc.loader.impl.launch.FabricLauncherBase;
import net.fabricmc.loader.impl.metadata.DependencyOverrides;
import net.fabricmc.loader.impl.metadata.LoaderModMetadata;
import net.fabricmc.loader.impl.metadata.ModMetadataParser;
import net.fabricmc.loader.impl.metadata.VersionOverrides;
//?}
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.core.MappedRegistry;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import org.objectweb.asm.AnnotationVisitor;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.FieldVisitor;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.spongepowered.asm.mixin.Mixins;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.lang.instrument.Instrumentation;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileSystem;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.CodeSource;
import java.security.ProtectionDomain;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Clean-room layered Homescreen mod loader (3B primary + 3A safe fallback):
 * 1. Unfreezes BuiltInRegistries & bypasses Fabric KeyMapping GameOptions guard during hot-swap.
 * 2. Injects JAR (+ nested jars) into KnotClassLoader and registers ModContainerImpl with FabricLoaderImpl.
 * 3. Attaches Mixins live and attempts 3B Instrumentation.retransformClasses for already-loaded targets.
 * 4. Invokes main/client entrypoints, syncs Options.keyMappings, refreshes TitleScreen, and reloads resources.
 * 5. Falls back cleanly (requiresRestart=true, zero crash) whenever JVM rejects structural redefinition.
 */
public final class RuntimeModHotSwapper {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static final String MIXIN_DESC = "Lorg/spongepowered/asm/mixin/Mixin;";
    private static final String SHADOW_DESC = "Lorg/spongepowered/asm/mixin/Shadow;";
    private static final Set<String> PERSISTENT_BOOT_SINGLETONS = Set.of(
        // Mojang / unobfuscated (MC 26.x+)
        "net.minecraft.client.Minecraft",
        "net.minecraft.client.gui.Gui",
        "net.minecraft.client.gui.render.GuiRenderer",
        "net.minecraft.client.renderer.GameRenderer",
        "net.minecraft.client.renderer.LevelRenderer",
        "net.minecraft.client.MouseHandler",
        "net.minecraft.client.KeyboardHandler",
        "net.minecraft.client.Options",
        "net.minecraft.client.sounds.SoundManager",
        "net.minecraft.client.sounds.SoundEngine",
        "net.minecraft.client.sounds.MusicManager",
        "net.minecraft.client.resources.model.ModelManager",
        "com.mojang.blaze3d.platform.Window",
        // Fabric intermediary equivalents (MC 1.20.1 - 1.21.x)
        "net.minecraft.class_310",
        "net.minecraft.class_329",
        "net.minecraft.class_757",
        "net.minecraft.class_761",
        "net.minecraft.class_312",
        "net.minecraft.class_309",
        "net.minecraft.class_315",
        "net.minecraft.class_1144",
        "net.minecraft.class_1140",
        "net.minecraft.class_1142",
        "net.minecraft.class_1092",
        "net.minecraft.class_1041"
    );
    private static final AtomicBoolean HOT_SWAPPING = new AtomicBoolean(false);

    public record ModJarDescriptor(
        String id,
        String version,
        String name,
        String environment,
        List<String> mainEntrypoints,
        List<String> clientEntrypoints,
        List<String> mixinConfigs,
        List<String> nestedJarEntries
    ) {}

    public record HotSwapOutcome(
        boolean success,
        boolean requiresRestart,
        List<String> loadedModIds,
        String error
    ) {}

    private final Path nestedJarCacheDir;

    public RuntimeModHotSwapper() {
        this(Path.of(System.getProperty("user.home"), ".loadmoder", "runtime-nested-jars"));
    }

    public RuntimeModHotSwapper(Path nestedJarCacheDir) {
        this.nestedJarCacheDir = nestedJarCacheDir;
    }

    public static boolean isHotSwapping() {
        return HOT_SWAPPING.get();
    }

    public static boolean isProtectedCoreMod(String modId) {
        if (modId == null || modId.isBlank()) {
            return true;
        }
        String lower = modId.trim().toLowerCase(Locale.ROOT);
        return lower.equals("minecraft")
            || lower.equals("java")
            || lower.equals("fabricloader")
            || lower.equals("loadmoder_companion")
            || lower.equals("mixinextras")
            || lower.equals("fabric")
            || lower.equals("fabric-api")
            || lower.startsWith("fabric-");
    }

    public static Set<String> collectJarClassNames(Path jarPath) throws IOException {
        Set<String> classes = new LinkedHashSet<>();
        if (jarPath == null || !Files.isRegularFile(jarPath)) {
            return classes;
        }
        try (ZipFile zip = new ZipFile(jarPath.toFile())) {
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry ze = entries.nextElement();
                String name = ze.getName();
                if (ze.isDirectory()
                    || !name.endsWith(".class")
                    || name.startsWith("META-INF/")
                    || name.endsWith("module-info.class")
                    || name.endsWith("package-info.class")) {
                    continue;
                }
                classes.add(name.substring(0, name.length() - 6).replace('/', '.'));
            }
        }
        return classes;
    }

    public static Set<String> extractMixinClassNames(Path jarPath, List<String> mixinConfigs) throws IOException {
        Set<String> mixinClasses = new LinkedHashSet<>();
        if (jarPath == null || !Files.isRegularFile(jarPath) || mixinConfigs == null || mixinConfigs.isEmpty()) {
            return mixinClasses;
        }
        try (ZipFile zip = new ZipFile(jarPath.toFile())) {
            for (String configName : mixinConfigs) {
                ZipEntry cfgEntry = zip.getEntry(configName);
                if (cfgEntry == null) continue;
                JsonObject cfg;
                try (InputStream is = zip.getInputStream(cfgEntry);
                     InputStreamReader reader = new InputStreamReader(is, StandardCharsets.UTF_8)) {
                    cfg = JsonParser.parseReader(reader).getAsJsonObject();
                } catch (Exception ignored) {
                    continue;
                }
                String pkg = cfg.has("package") ? cfg.get("package").getAsString() : "";
                List<String> relList = new ArrayList<>();
                collectStrings(cfg.get("mixins"), relList);
                collectStrings(cfg.get("client"), relList);
                collectStrings(cfg.get("server"), relList);
                for (String rel : relList) {
                    mixinClasses.add(pkg.isEmpty() ? rel : pkg + "." + rel);
                }
            }
        }
        return mixinClasses;
    }

    /**
     * Pre-flight ASM scan detecting Mixins that add new non-static, non-@Shadow reference or final
     * instance fields to long-lived Minecraft boot singletons (e.g. GuiRenderer, MouseHandler,
     * SoundManager, Minecraft). Because those singletons were already constructed at startup,
     * newly added fields would remain null/uninitialized and trigger NullPointerExceptions.
     */
    public static Set<String> detectUnsafeSingletonFieldTargets(Path jarPath, List<String> mixinConfigs) throws IOException {
        Set<String> unsafeTargets = new LinkedHashSet<>();
        if (jarPath == null || !Files.isRegularFile(jarPath) || mixinConfigs == null || mixinConfigs.isEmpty()) {
            return unsafeTargets;
        }

        try (ZipFile zip = new ZipFile(jarPath.toFile())) {
            for (String configName : mixinConfigs) {
                ZipEntry cfgEntry = zip.getEntry(configName);
                if (cfgEntry == null) continue;

                JsonObject cfg;
                try (InputStream is = zip.getInputStream(cfgEntry);
                     InputStreamReader reader = new InputStreamReader(is, StandardCharsets.UTF_8)) {
                    cfg = JsonParser.parseReader(reader).getAsJsonObject();
                } catch (Exception ignored) {
                    continue;
                }

                String pkg = cfg.has("package") ? cfg.get("package").getAsString() : "";
                List<String> mixinClasses = new ArrayList<>();
                collectStrings(cfg.get("mixins"), mixinClasses);
                collectStrings(cfg.get("client"), mixinClasses);

                for (String relClass : mixinClasses) {
                    String fullClass = pkg.isEmpty() ? relClass : pkg + "." + relClass;
                    ZipEntry classEntry = zip.getEntry(fullClass.replace('.', '/') + ".class");
                    if (classEntry == null) continue;

                    Set<String> declaredTargets = new LinkedHashSet<>();
                    boolean[] hasNewInitializedField = new boolean[]{false};

                    try (InputStream cis = zip.getInputStream(classEntry)) {
                        ClassReader cr = new ClassReader(cis);
                        cr.accept(new ClassVisitor(Opcodes.ASM9) {
                            @Override
                            public AnnotationVisitor visitAnnotation(String descriptor, boolean visible) {
                                if (!MIXIN_DESC.equals(descriptor)) {
                                    return null;
                                }
                                return new AnnotationVisitor(Opcodes.ASM9) {
                                    @Override
                                    public AnnotationVisitor visitArray(String name) {
                                        if ("value".equals(name) || "targets".equals(name)) {
                                            return new AnnotationVisitor(Opcodes.ASM9) {
                                                @Override
                                                public void visit(String ignoredName, Object value) {
                                                    if (value instanceof Type t) {
                                                        declaredTargets.add(t.getClassName());
                                                    } else if (value instanceof String s) {
                                                        declaredTargets.add(s.replace('/', '.'));
                                                    }
                                                }
                                            };
                                        }
                                        return null;
                                    }
                                };
                            }

                            @Override
                            public FieldVisitor visitField(int access, String name, String descriptor, String signature, Object value) {
                                boolean isStatic = (access & Opcodes.ACC_STATIC) != 0;
                                boolean isSynthetic = (access & Opcodes.ACC_SYNTHETIC) != 0;
                                if (isStatic || isSynthetic) {
                                    return null;
                                }
                                boolean isFinal = (access & Opcodes.ACC_FINAL) != 0;
                                boolean isReference = descriptor != null
                                    && (descriptor.startsWith("L") || descriptor.startsWith("["));
                                if (!isFinal && !isReference) {
                                    return null;
                                }
                                boolean[] isShadow = new boolean[]{false};
                                return new FieldVisitor(Opcodes.ASM9) {
                                    @Override
                                    public AnnotationVisitor visitAnnotation(String annDesc, boolean visible) {
                                        if (SHADOW_DESC.equals(annDesc)) {
                                            isShadow[0] = true;
                                        }
                                        return null;
                                    }

                                    @Override
                                    public void visitEnd() {
                                        if (!isShadow[0]) {
                                            hasNewInitializedField[0] = true;
                                        }
                                    }
                                };
                            }
                        }, ClassReader.SKIP_CODE | ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
                    } catch (Exception ignored) {
                    }

                    if (hasNewInitializedField[0] && !declaredTargets.isEmpty()) {
                        for (String target : declaredTargets) {
                            if (PERSISTENT_BOOT_SINGLETONS.contains(target)) {
                                unsafeTargets.add(target);
                            }
                        }
                    }
                }
            }
        }
        return unsafeTargets;
    }

    public static ModJarDescriptor inspectModJar(Path jarPath) throws IOException {
        if (jarPath == null || !Files.isRegularFile(jarPath)) {
            throw new IOException("Mod JAR not found: " + jarPath);
        }

        try (ZipFile zip = new ZipFile(jarPath.toFile())) {
            ZipEntry entry = zip.getEntry("fabric.mod.json");
            if (entry == null) {
                throw new IOException("Not a Fabric mod (missing fabric.mod.json): " + jarPath.getFileName());
            }

            JsonObject root;
            try (InputStream is = zip.getInputStream(entry);
                 InputStreamReader reader = new InputStreamReader(is, StandardCharsets.UTF_8)) {
                root = JsonParser.parseReader(reader).getAsJsonObject();
            }

            String id = root.has("id") ? root.get("id").getAsString() : "";
            if (id.isBlank()) {
                throw new IOException("Invalid fabric.mod.json: missing mod id");
            }
            String version = root.has("version") ? root.get("version").getAsString() : "0.0.0";
            String name = root.has("name") ? root.get("name").getAsString() : id;
            String environment = root.has("environment") ? root.get("environment").getAsString() : "*";

            return new ModJarDescriptor(
                id,
                version,
                name,
                environment,
                extractEntrypoints(root, "main"),
                extractEntrypoints(root, "client"),
                extractMixinConfigs(root),
                extractNestedJars(root)
            );
        }
    }

    public static Set<String> extractMixinTargetClasses(Path jarPath, List<String> mixinConfigs) throws IOException {
        Set<String> targets = new LinkedHashSet<>();
        if (mixinConfigs == null || mixinConfigs.isEmpty()) {
            return targets;
        }

        try (ZipFile zip = new ZipFile(jarPath.toFile())) {
            for (String configName : mixinConfigs) {
                ZipEntry cfgEntry = zip.getEntry(configName);
                if (cfgEntry == null) continue;

                JsonObject cfg;
                try (InputStream is = zip.getInputStream(cfgEntry);
                     InputStreamReader reader = new InputStreamReader(is, StandardCharsets.UTF_8)) {
                    cfg = JsonParser.parseReader(reader).getAsJsonObject();
                } catch (Exception ignored) {
                    continue;
                }

                String pkg = cfg.has("package") ? cfg.get("package").getAsString() : "";
                List<String> mixinClasses = new ArrayList<>();
                collectStrings(cfg.get("mixins"), mixinClasses);
                collectStrings(cfg.get("client"), mixinClasses);

                for (String relClass : mixinClasses) {
                    String fullClass = pkg.isEmpty() ? relClass : pkg + "." + relClass;
                    String entryPath = fullClass.replace('.', '/') + ".class";
                    ZipEntry classEntry = zip.getEntry(entryPath);
                    if (classEntry == null) continue;

                    try (InputStream cis = zip.getInputStream(classEntry)) {
                        ClassReader cr = new ClassReader(cis);
                        cr.accept(new ClassVisitor(Opcodes.ASM9) {
                            @Override
                            public AnnotationVisitor visitAnnotation(String descriptor, boolean visible) {
                                if (!MIXIN_DESC.equals(descriptor)) {
                                    return null;
                                }
                                return new AnnotationVisitor(Opcodes.ASM9) {
                                    @Override
                                    public AnnotationVisitor visitArray(String name) {
                                        if ("value".equals(name) || "targets".equals(name)) {
                                            return new AnnotationVisitor(Opcodes.ASM9) {
                                                @Override
                                                public void visit(String ignoredName, Object value) {
                                                    if (value instanceof Type t) {
                                                        targets.add(t.getClassName());
                                                    } else if (value instanceof String s) {
                                                        targets.add(s.replace('/', '.'));
                                                    }
                                                }
                                            };
                                        }
                                        return null;
                                    }
                                };
                            }
                        }, ClassReader.SKIP_CODE | ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
                    } catch (Exception ignored) {
                    }
                }
            }
        }
        return targets;
    }

    public HotSwapOutcome hotLoadAtHomescreen(Minecraft client, List<Path> jarPaths) {
        if (client == null) {
            return new HotSwapOutcome(false, false, List.of(), "Minecraft client instance unavailable");
        }
        if (client.level != null) {
            return new HotSwapOutcome(false, false, List.of(), "Hot-swap hanya diizinkan di Homescreen");
        }
        if (jarPaths == null || jarPaths.isEmpty()) {
            return new HotSwapOutcome(false, false, List.of(), "Tidak ada berkas JAR untuk dimuat");
        }

        //? if fabric {
        List<String> loadedModIds = new ArrayList<>();
        boolean requiresRestart = false;
        String restartReason = null;
        Set<Path> visited = new LinkedHashSet<>();

        UnfrozenRegistries unfrozenRegistries = unfreezeBuiltInRegistries();
        HOT_SWAPPING.set(true);
        boolean registriesRestored = false;
        try {
            for (Path jarPath : jarPaths) {
                HotSwapOutcome single = loadSingleJarRecursive(jarPath, visited, loadedModIds);
                if (!single.success()) {
                    return new HotSwapOutcome(
                        false,
                        requiresRestart || single.requiresRestart(),
                        loadedModIds,
                        single.error()
                    );
                }
                if (single.requiresRestart()) {
                    requiresRestart = true;
                    if (single.error() != null && restartReason == null) {
                        restartReason = single.error();
                    }
                }
            }

            // Restore frozen flags BEFORE resource reload so RegistryAccess.freeze() never sees unfrozen tagged registries
            HOT_SWAPPING.set(false);
            refreezeRegistries(unfrozenRegistries);
            registriesRestored = true;

            if (!loadedModIds.isEmpty() && !requiresRestart) {
                syncDynamicKeyMappings(client);
                // Reconstruct TitleScreen & its AbstractWidgets BEFORE reloadResourcePacks() so LoadingOverlay
                // never renders pre-hotswap widgets with uninitialized @Unique Mixin fields (e.g. FancyMenu).
                refreshHomescreenIfActive(client);
                try {
                    client.reloadResourcePacks().whenComplete((ignored, reloadErr) -> {
                        if (reloadErr != null) {
                            LOGGER.warn("Post-hotswap resource reload warning (non-fatal): {}", reloadErr.getMessage());
                        }
                        client.execute(() -> refreshHomescreenIfActive(client));
                    });
                } catch (Throwable reloadErr) {
                    LOGGER.warn("Post-hotswap resource reload warning (non-fatal): {}", reloadErr.getMessage());
                    refreshHomescreenIfActive(client);
                }
            }

            return new HotSwapOutcome(true, requiresRestart, loadedModIds, restartReason);
        } catch (Throwable ex) {
            LOGGER.error("Homescreen hot-swap failed cleanly without crashing Minecraft", ex);
            return new HotSwapOutcome(false, true, loadedModIds, ex.getClass().getSimpleName() + ": " + ex.getMessage());
        } finally {
            HOT_SWAPPING.set(false);
            if (!registriesRestored) {
                refreezeRegistries(unfrozenRegistries);
            }
        }
        //?} else {
        /*return new HotSwapOutcome(
            true,
            true,
            List.of(),
            "Mod terpasang di " + PlatformBridge.getLoaderName() + " — klik Relaunch MC untuk memuat otomatis"
        );*/
        //?}
    }

    /**
     * Live-unloads one or more mods at Homescreen (used for Delete and Disable actions):
     * strips Mixins & retransforms target classes back to clean bytecode, unsubscribes Fabric API
     * event listeners, unregisters from FabricLoaderImpl & EntrypointStorage, releases JAR handles,
     * and refreshes resource packs + TitleScreen.
     */
    public HotSwapOutcome hotUnloadAtHomescreen(Minecraft client, List<Path> targetPaths, String targetName) {
        if (client == null) {
            return new HotSwapOutcome(false, false, List.of(), "Minecraft client instance unavailable");
        }
        if (client.level != null) {
            return new HotSwapOutcome(false, false, List.of(), "Hot-swap unload hanya diizinkan di Homescreen");
        }

        //? if fabric {
        List<String> unloadedModIds = new ArrayList<>();
        boolean requiresRestart = false;
        String restartReason = null;

        try {
            List<ResolvedUnloadTarget> resolvedTargets = resolveUnloadTargets(targetPaths, targetName);
            if (resolvedTargets.isEmpty()) {
                return new HotSwapOutcome(true, false, List.of(), null);
            }

            Set<String> batchModIds = new LinkedHashSet<>();
            for (ResolvedUnloadTarget t : resolvedTargets) {
                batchModIds.add(t.modId());
            }

            FabricLauncher launcher = FabricLauncherBase.getLauncher();
            ClassLoader knotLoader = launcher.getTargetClassLoader();

            for (ResolvedUnloadTarget target : resolvedTargets) {
                String modId = target.modId();
                if (isProtectedCoreMod(modId)) {
                    requiresRestart = true;
                    if (restartReason == null) {
                        restartReason = "Mod sistem inti (" + modId + ") — klik Relaunch MC untuk menerapkan perubahan";
                    }
                    continue;
                }

                List<String> dependents = findDependentLoadedMods(modId, batchModIds);
                if (!dependents.isEmpty()) {
                    requiresRestart = true;
                    if (restartReason == null) {
                        restartReason = "Mod " + modId + " masih dibutuhkan oleh " + String.join(", ", dependents)
                            + " — klik Relaunch MC";
                    }
                    continue;
                }

                if (hasRegisteredBuiltInEntries(modId)) {
                    requiresRestart = true;
                    if (restartReason == null) {
                        restartReason = "Mod " + modId
                            + " mendaftarkan entri ke Registry (Block/Item/Entity) — klik Relaunch MC agar world aman";
                    }
                    continue;
                }

                Set<String> mixinConfigs = new LinkedHashSet<>(target.mixinConfigs());
                Set<String> targetClasses = new LinkedHashSet<>();
                for (Path p : target.jarPaths()) {
                    if (Files.isRegularFile(p) && !mixinConfigs.isEmpty()) {
                        try {
                            targetClasses.addAll(extractMixinTargetClasses(p, new ArrayList<>(mixinConfigs)));
                        } catch (Throwable ignored) {
                        }
                    }
                }
                targetClasses.addAll(HotSwapAgent.unregisterMixinConfigs(knotLoader, mixinConfigs, modId));

                Set<String> loadedTargets = new LinkedHashSet<>();
                for (String clsName : targetClasses) {
                    if (launcher.isClassLoaded(clsName)) {
                        loadedTargets.add(clsName);
                    }
                }

                if (!loadedTargets.isEmpty()) {
                    Instrumentation inst = HotSwapAgent.ensureAttached();
                    HotSwapAgent.RetransformResult retransform = HotSwapAgent.retransformWithMixin(inst, loadedTargets);
                    if (!retransform.success()) {
                        requiresRestart = true;
                        if (restartReason == null) {
                            restartReason = retransform.detail();
                        }
                        LOGGER.info("Live unload Mixin revert deferred to relaunch for {}: {}", modId, retransform.detail());
                        continue;
                    }
                }

                int removedListeners = unsubscribeFabricEventsForPaths(target.jarPaths());
                unregisterFromFabricLoader(modId);
                releaseModJarHandles(target.container(), target.jarPaths());
                unloadedModIds.add(modId);

                LOGGER.info(
                    "Homescreen live unload succeeded for {} (revertedTargets={}, removedListeners={})",
                    modId,
                    loadedTargets.size(),
                    removedListeners
                );
            }

            if (!unloadedModIds.isEmpty() && !requiresRestart) {
                syncDynamicKeyMappings(client);
                refreshHomescreenIfActive(client);
                try {
                    client.reloadResourcePacks().whenComplete((ignored, reloadErr) -> {
                        if (reloadErr != null) {
                            LOGGER.warn("Post-unload resource reload warning (non-fatal): {}", reloadErr.getMessage());
                        }
                        client.execute(() -> refreshHomescreenIfActive(client));
                    });
                } catch (Throwable reloadErr) {
                    LOGGER.warn("Post-unload resource reload warning (non-fatal): {}", reloadErr.getMessage());
                    refreshHomescreenIfActive(client);
                }
            }

            return new HotSwapOutcome(true, requiresRestart, unloadedModIds, restartReason);
        } catch (Throwable ex) {
            LOGGER.error("Homescreen hot-unload failed cleanly without crashing Minecraft", ex);
            return new HotSwapOutcome(false, true, unloadedModIds, ex.getClass().getSimpleName() + ": " + ex.getMessage());
        }
        //?} else {
        /*return new HotSwapOutcome(
            true,
            true,
            List.of(),
            "Perubahan mod di " + PlatformBridge.getLoaderName() + " — klik Relaunch MC untuk menerapkan otomatis"
        );*/
        //?}
    }

    /**
     * Live-updates one or more mods at Homescreen:
     * unregisters old Mixins/events/container, redefines already-loaded mod classes from the new JAR
     * via JBR DCEVM Instrumentation.redefineClasses, attaches new Mixins/AccessWidener/entrypoints,
     * and reloads resources + TitleScreen.
     */
    public HotSwapOutcome hotUpdateAtHomescreen(Minecraft client, Path oldJarPath, List<Path> newJarPaths) {
        if (client == null) {
            return new HotSwapOutcome(false, false, List.of(), "Minecraft client instance unavailable");
        }
        if (client.level != null) {
            return new HotSwapOutcome(false, false, List.of(), "Hot-swap update hanya diizinkan di Homescreen");
        }
        if (newJarPaths == null || newJarPaths.isEmpty()) {
            return new HotSwapOutcome(false, false, List.of(), "Tidak ada berkas JAR pembaruan untuk dimuat");
        }

        //? if fabric {
        List<String> updatedModIds = new ArrayList<>();
        boolean requiresRestart = false;
        String restartReason = null;
        Set<Path> visited = new LinkedHashSet<>();

        UnfrozenRegistries unfrozenRegistries = unfreezeBuiltInRegistries();
        HOT_SWAPPING.set(true);
        boolean registriesRestored = false;
        try {
            FabricLauncher launcher = FabricLauncherBase.getLauncher();
            ClassLoader knotLoader = launcher.getTargetClassLoader();

            for (Path jarPath : newJarPaths) {
                Path normalized = jarPath.toAbsolutePath().normalize();
                if (!Files.isRegularFile(normalized)) {
                    continue;
                }

                ModJarDescriptor desc;
                try {
                    desc = inspectModJar(normalized);
                } catch (IOException nonFabricJar) {
                    launcher.addToClassPath(normalized);
                    continue;
                }

                if ("server".equalsIgnoreCase(desc.environment())) {
                    continue;
                }

                if (!FabricLoader.getInstance().isModLoaded(desc.id())) {
                    HotSwapOutcome freshRes = loadSingleJarRecursive(normalized, visited, updatedModIds);
                    if (!freshRes.success()) {
                        return new HotSwapOutcome(false, requiresRestart || freshRes.requiresRestart(), updatedModIds, freshRes.error());
                    }
                    if (freshRes.requiresRestart()) {
                        requiresRestart = true;
                        if (restartReason == null) restartReason = freshRes.error();
                    }
                    continue;
                }

                String modId = desc.id();
                if (isProtectedCoreMod(modId)) {
                    requiresRestart = true;
                    if (restartReason == null) {
                        restartReason = "Mod sistem inti (" + modId + ") — klik Relaunch MC untuk menerapkan update";
                    }
                    continue;
                }

                if (hasRegisteredBuiltInEntries(modId)) {
                    requiresRestart = true;
                    if (restartReason == null) {
                        restartReason = "Mod " + modId
                            + " memiliki entri Registry (Block/Item/Entity) — klik Relaunch MC untuk update aman";
                    }
                    continue;
                }

                Set<String> unsafeSingletonTargets = findLoadedUnsafeSingletonTargets(normalized, desc.mixinConfigs(), launcher);
                if (!unsafeSingletonTargets.isEmpty()) {
                    requiresRestart = true;
                    if (restartReason == null) {
                        restartReason = "Mod " + modId + " menyisipkan field konstruktor baru ke komponen inti aktif ("
                            + HotSwapAgent.summarizeTargetClasses(unsafeSingletonTargets)
                            + ") — klik Relaunch MC agar stabil";
                    }
                    LOGGER.info("Pre-flight guard deferred update for {} to Relaunch MC (targets={})", modId, unsafeSingletonTargets);
                    continue;
                }

                net.fabricmc.loader.impl.ModContainerImpl oldContainer = findLoadedContainerById(modId);
                List<Path> oldPaths = new ArrayList<>();
                if (oldContainer != null && oldContainer.getCodeSourcePaths() != null) {
                    oldPaths.addAll(oldContainer.getCodeSourcePaths());
                }
                if (oldJarPath != null && !oldPaths.contains(oldJarPath.toAbsolutePath().normalize())) {
                    oldPaths.add(oldJarPath.toAbsolutePath().normalize());
                }

                Set<String> oldMixinConfigs = new LinkedHashSet<>();
                Set<String> retransformTargets = new LinkedHashSet<>();
                for (Path oldP : oldPaths) {
                    if (Files.isRegularFile(oldP)) {
                        try {
                            ModJarDescriptor oldDesc = inspectModJar(oldP);
                            oldMixinConfigs.addAll(oldDesc.mixinConfigs());
                            retransformTargets.addAll(extractMixinTargetClasses(oldP, oldDesc.mixinConfigs()));
                        } catch (Throwable ignored) {
                        }
                    }
                }
                retransformTargets.addAll(HotSwapAgent.unregisterMixinConfigs(knotLoader, oldMixinConfigs, modId));
                unsubscribeFabricEventsForPaths(oldPaths);
                unregisterFromFabricLoader(modId);
                releaseModJarHandles(oldContainer, oldPaths);

                if (!desc.nestedJarEntries().isEmpty()) {
                    List<Path> extractedNested = extractNestedJarsToCache(normalized, modId, desc.nestedJarEntries());
                    for (Path nested : extractedNested) {
                        try {
                            ModJarDescriptor nestedDesc = inspectModJar(nested);
                            if (!FabricLoader.getInstance().isModLoaded(nestedDesc.id())) {
                                HotSwapOutcome nestedRes = loadSingleJarRecursive(nested, visited, updatedModIds);
                                if (nestedRes.requiresRestart()) {
                                    requiresRestart = true;
                                    if (restartReason == null) restartReason = nestedRes.error();
                                }
                            }
                        } catch (IOException nonFabricNested) {
                            launcher.addToClassPath(nested);
                        }
                    }
                }

                launcher.addToClassPath(normalized);
                Set<String> newAwTargets = registerWithFabricLoader(normalized);
                retransformTargets.addAll(newAwTargets);

                Set<String> mixinClassNames = extractMixinClassNames(normalized, desc.mixinConfigs());
                Instrumentation inst = HotSwapAgent.ensureAttached();
                HotSwapAgent.RetransformResult redefineRes =
                    HotSwapAgent.redefineModClassesFromJar(inst, normalized, knotLoader, mixinClassNames);
                boolean modDeferredToRestart = false;
                if (!redefineRes.success()) {
                    requiresRestart = true;
                    modDeferredToRestart = true;
                    if (restartReason == null) restartReason = redefineRes.detail();
                }

                if (!desc.mixinConfigs().isEmpty()) {
                    retransformTargets.addAll(extractMixinTargetClasses(normalized, desc.mixinConfigs()));
                    for (String mixinConfig : desc.mixinConfigs()) {
                        try {
                            Mixins.addConfiguration(mixinConfig);
                        } catch (Throwable mixinErr) {
                            requiresRestart = true;
                            modDeferredToRestart = true;
                            if (restartReason == null) {
                                restartReason = "Mixin config update gagal dimuat live: " + mixinErr.getMessage();
                            }
                        }
                    }
                    HotSwapAgent.preparePendingMixinConfigs(knotLoader, modId);
                }

                if (!retransformTargets.isEmpty()) {
                    Set<String> alreadyLoadedTargets = new LinkedHashSet<>();
                    for (String targetClass : retransformTargets) {
                        if (launcher.isClassLoaded(targetClass)) {
                            alreadyLoadedTargets.add(targetClass);
                        }
                    }
                    if (!alreadyLoadedTargets.isEmpty()) {
                        HotSwapAgent.RetransformResult retransform = HotSwapAgent.retransformWithMixin(inst, alreadyLoadedTargets);
                        if (!retransform.success()) {
                            requiresRestart = true;
                            modDeferredToRestart = true;
                            if (restartReason == null) restartReason = retransform.detail();
                        }
                    }
                }

                if (!modDeferredToRestart) {
                    for (String className : desc.mainEntrypoints()) {
                        try {
                            Class<?> cls = Class.forName(className, true, knotLoader);
                            Object instance = cls.getDeclaredConstructor().newInstance();
                            if (instance instanceof ModInitializer init) {
                                init.onInitialize();
                            }
                        } catch (Throwable initErr) {
                            LOGGER.warn("Updated main entrypoint {} for {} failed live init: {}", className, modId, initErr.getMessage());
                            requiresRestart = true;
                            if (restartReason == null) restartReason = initErr.getMessage();
                        }
                    }

                    for (String className : desc.clientEntrypoints()) {
                        try {
                            Class<?> cls = Class.forName(className, true, knotLoader);
                            Object instance = cls.getDeclaredConstructor().newInstance();
                            if (instance instanceof ClientModInitializer clientInit) {
                                clientInit.onInitializeClient();
                            }
                        } catch (Throwable initErr) {
                            LOGGER.warn("Updated client entrypoint {} for {} failed live init: {}", className, modId, initErr.getMessage());
                            requiresRestart = true;
                            if (restartReason == null) restartReason = initErr.getMessage();
                        }
                    }
                }

                updatedModIds.add(modId);
                LOGGER.info(
                    "Homescreen live update finished for mod {} -> {} (requiresRestart={})",
                    modId,
                    desc.version(),
                    requiresRestart
                );
            }

            HOT_SWAPPING.set(false);
            refreezeRegistries(unfrozenRegistries);
            registriesRestored = true;

            if (!updatedModIds.isEmpty() && !requiresRestart) {
                syncDynamicKeyMappings(client);
                refreshHomescreenIfActive(client);
                try {
                    client.reloadResourcePacks().whenComplete((ignored, reloadErr) -> {
                        if (reloadErr != null) {
                            LOGGER.warn("Post-update resource reload warning (non-fatal): {}", reloadErr.getMessage());
                        }
                        client.execute(() -> refreshHomescreenIfActive(client));
                    });
                } catch (Throwable reloadErr) {
                    LOGGER.warn("Post-update resource reload warning (non-fatal): {}", reloadErr.getMessage());
                    refreshHomescreenIfActive(client);
                }
            }

            return new HotSwapOutcome(true, requiresRestart, updatedModIds, restartReason);
        } catch (Throwable ex) {
            LOGGER.error("Homescreen hot-update failed cleanly without crashing Minecraft", ex);
            return new HotSwapOutcome(false, true, updatedModIds, ex.getClass().getSimpleName() + ": " + ex.getMessage());
        } finally {
            HOT_SWAPPING.set(false);
            if (!registriesRestored) {
                refreezeRegistries(unfrozenRegistries);
            }
        }
        //?} else {
        /*return new HotSwapOutcome(
            true,
            true,
            List.of(),
            "Mod diperbarui di " + PlatformBridge.getLoaderName() + " — klik Relaunch MC untuk memuat otomatis"
        );*/
        //?}
    }

    //? if fabric {
    private HotSwapOutcome loadSingleJarRecursive(
        Path jarPath,
        Set<Path> visited,
        List<String> loadedModIds
    ) throws IOException {
        Path normalized = jarPath.toAbsolutePath().normalize();
        if (!visited.add(normalized)) {
            return new HotSwapOutcome(true, false, loadedModIds, null);
        }

        ModJarDescriptor desc = inspectModJar(normalized);
        if ("server".equalsIgnoreCase(desc.environment())) {
            return new HotSwapOutcome(true, false, loadedModIds, null);
        }

        if (FabricLoader.getInstance().isModLoaded(desc.id())) {
            return new HotSwapOutcome(true, false, loadedModIds, null);
        }

        boolean requiresRestart = false;
        String restartReason = null;

        if (!desc.nestedJarEntries().isEmpty()) {
            List<Path> extractedNested = extractNestedJarsToCache(normalized, desc.id(), desc.nestedJarEntries());
            for (Path nested : extractedNested) {
                try {
                    HotSwapOutcome nestedRes = loadSingleJarRecursive(nested, visited, loadedModIds);
                    if (nestedRes.requiresRestart()) {
                        requiresRestart = true;
                        if (restartReason == null) restartReason = nestedRes.error();
                    }
                } catch (IOException nonFabricNested) {
                    FabricLauncherBase.getLauncher().addToClassPath(nested);
                }
            }
        }

        FabricLauncher launcher = FabricLauncherBase.getLauncher();
        Set<String> unsafeSingletonTargets = findLoadedUnsafeSingletonTargets(normalized, desc.mixinConfigs(), launcher);
        if (!unsafeSingletonTargets.isEmpty()) {
            String summary = HotSwapAgent.summarizeTargetClasses(unsafeSingletonTargets);
            String reason = "Mod " + desc.id() + " menyisipkan field konstruktor baru ke komponen inti aktif ("
                + summary + ") — klik Relaunch MC agar stabil";
            LOGGER.info("Pre-flight guard deferred hot-swap for {} to Relaunch MC (targets={})", desc.id(), unsafeSingletonTargets);
            loadedModIds.add(desc.id());
            return new HotSwapOutcome(true, true, loadedModIds, reason);
        }

        launcher.addToClassPath(normalized);
        Set<String> accessWidenerTargets = registerWithFabricLoader(normalized);

        boolean mixinDeferredToRestart = false;
        Set<String> retransformTargets = new LinkedHashSet<>(accessWidenerTargets);
        if (!desc.mixinConfigs().isEmpty()) {
            retransformTargets.addAll(extractMixinTargetClasses(normalized, desc.mixinConfigs()));
            for (String mixinConfig : desc.mixinConfigs()) {
                try {
                    Mixins.addConfiguration(mixinConfig);
                } catch (Throwable mixinErr) {
                    requiresRestart = true;
                    mixinDeferredToRestart = true;
                    restartReason = "Mixin config gagal dimuat live: " + mixinErr.getMessage();
                }
            }
            // Explicitly trigger MixinProcessor.select() (non-blocking) so newly added configs are prepared even when transformedCount > 0
            HotSwapAgent.preparePendingMixinConfigs(launcher.getTargetClassLoader(), desc.id());
        }

        if (!retransformTargets.isEmpty()) {
            Set<String> alreadyLoadedTargets = new LinkedHashSet<>();
            for (String targetClass : retransformTargets) {
                if (launcher.isClassLoaded(targetClass)) {
                    alreadyLoadedTargets.add(targetClass);
                }
            }

            if (!alreadyLoadedTargets.isEmpty()) {
                // 3B primary attempt: attach Instrumentation agent and retransform loaded classes
                Instrumentation inst = HotSwapAgent.ensureAttached();
                HotSwapAgent.RetransformResult retransform = HotSwapAgent.retransformWithMixin(inst, alreadyLoadedTargets);
                if (retransform.success()) {
                    LOGGER.info("3B live Mixin retransform succeeded for {}: {}", desc.id(), retransform.detail());
                } else {
                    requiresRestart = true;
                    mixinDeferredToRestart = true;
                    restartReason = retransform.detail();
                    LOGGER.info(
                        "3B retransform deferred to 3A relaunch for {} (targets={}): {}",
                        desc.id(),
                        alreadyLoadedTargets,
                        retransform.detail()
                    );
                }
            }
        }

        if (!mixinDeferredToRestart) {
            ClassLoader knotLoader = launcher.getTargetClassLoader();
            for (String className : desc.mainEntrypoints()) {
                try {
                    Class<?> cls = Class.forName(className, true, knotLoader);
                    Object instance = cls.getDeclaredConstructor().newInstance();
                    if (instance instanceof ModInitializer init) {
                        init.onInitialize();
                    }
                } catch (Throwable initErr) {
                    LOGGER.warn("Main entrypoint {} for {} failed live init: {}", className, desc.id(), initErr.getMessage());
                    requiresRestart = true;
                    if (restartReason == null) restartReason = initErr.getMessage();
                }
            }

            for (String className : desc.clientEntrypoints()) {
                try {
                    Class<?> cls = Class.forName(className, true, knotLoader);
                    Object instance = cls.getDeclaredConstructor().newInstance();
                    if (instance instanceof ClientModInitializer clientInit) {
                        clientInit.onInitializeClient();
                    }
                } catch (Throwable initErr) {
                    LOGGER.warn("Client entrypoint {} for {} failed live init: {}", className, desc.id(), initErr.getMessage());
                    requiresRestart = true;
                    if (restartReason == null) restartReason = initErr.getMessage();
                }
            }
        }

        loadedModIds.add(desc.id());
        LOGGER.info(
            "Homescreen hot-swap finished for mod {} (version {}, requiresRestart={})",
            desc.id(),
            desc.version(),
            requiresRestart
        );
        return new HotSwapOutcome(true, requiresRestart, loadedModIds, restartReason);
    }

    private static Set<String> findLoadedUnsafeSingletonTargets(
        Path jarPath,
        List<String> mixinConfigs,
        FabricLauncher launcher
    ) throws IOException {
        Set<String> candidates = detectUnsafeSingletonFieldTargets(jarPath, mixinConfigs);
        if (candidates.isEmpty() || launcher == null) {
            return candidates;
        }
        Set<String> loaded = new LinkedHashSet<>();
        for (String target : candidates) {
            if (launcher.isClassLoaded(target)) {
                loaded.add(target);
            }
        }
        return loaded;
    }

    private void syncDynamicKeyMappings(Minecraft client) {
        if (client == null || client.options == null) return;
        try {
            KeyMapping[] updated = processFabricKeyMappings(client.options.keyMappings);
            if (updated != null && client.options instanceof OptionsAccessor accessor) {
                accessor.loadmoder$setKeyMappings(updated);
                KeyMapping.resetMapping();
            }
        } catch (Throwable ex) {
            LOGGER.debug("Dynamic KeyMapping sync skipped: {}", ex.getMessage());
        }
    }

    private void refreshHomescreenIfActive(Minecraft client) {
        try {
            resetTitleScreen(client);
        } catch (Throwable ex) {
            LOGGER.debug("TitleScreen refresh skipped: {}", ex.getMessage());
        }
    }

    private record UnfrozenRegistries(Field frozenField, List<MappedRegistry<?>> registries) {}

    private UnfrozenRegistries unfreezeBuiltInRegistries() {
        List<MappedRegistry<?>> unfrozen = new ArrayList<>();
        Field frozenField = null;
        try {
            for (Field f : MappedRegistry.class.getDeclaredFields()) {
                if (f.getType() == boolean.class) {
                    f.setAccessible(true);
                    frozenField = f;
                    break;
                }
            }
            if (frozenField == null) return new UnfrozenRegistries(null, unfrozen);

            for (Registry<?> reg : BuiltInRegistries.REGISTRY) {
                if (reg instanceof MappedRegistry<?> mapped) {
                    boolean wasFrozen = frozenField.getBoolean(mapped);
                    if (wasFrozen) {
                        frozenField.setBoolean(mapped, false);
                        unfrozen.add(mapped);
                    }
                }
            }
        } catch (Throwable ex) {
            LOGGER.debug("Registry unfreeze skipped: {}", ex.getMessage());
        }
        return new UnfrozenRegistries(frozenField, unfrozen);
    }

    private void refreezeRegistries(UnfrozenRegistries snapshot) {
        if (snapshot == null || snapshot.frozenField() == null) return;
        Field frozenField = snapshot.frozenField();
        for (MappedRegistry<?> reg : snapshot.registries()) {
            try {
                // Restore frozen=true directly without invoking reg.freeze() which throws if tags are already bound
                frozenField.setBoolean(reg, true);
            } catch (Throwable ignored) {
            }
        }
    }

    private Set<String> registerWithFabricLoader(Path jarPath) {
        Set<String> awTargets = new LinkedHashSet<>();
        try (ZipFile zip = new ZipFile(jarPath.toFile())) {
            ZipEntry entry = zip.getEntry("fabric.mod.json");
            if (entry == null) return awTargets;

            LoaderModMetadata metadata;
            try (InputStream is = zip.getInputStream(entry)) {
                metadata = ModMetadataParser.parseMetadata(
                    is,
                    jarPath.toString(),
                    Collections.emptyList(),
                    new VersionOverrides(),
                    new DependencyOverrides(FabricLoader.getInstance().getConfigDir()),
                    FabricLoader.getInstance().isDevelopmentEnvironment()
                );
            }

            Method createPlain = ModCandidateImpl.class.getDeclaredMethod(
                "createPlain",
                List.class,
                LoaderModMetadata.class,
                boolean.class,
                java.util.Collection.class
            );
            createPlain.setAccessible(true);
            ModCandidateImpl candidate = (ModCandidateImpl) createPlain.invoke(
                null,
                List.of(jarPath),
                metadata,
                false,
                Collections.emptyList()
            );

            Method addMod = FabricLoaderImpl.class.getDeclaredMethod("addMod", ModCandidateImpl.class);
            addMod.setAccessible(true);
            addMod.invoke(FabricLoaderImpl.INSTANCE, candidate);
            registerEntrypointsWithFabricLoader(metadata);
            awTargets.addAll(registerAccessWidenerWithFabricLoader(zip, metadata));
        } catch (Throwable ex) {
            LOGGER.warn("FabricLoaderImpl registration note for {}: {}", jarPath.getFileName(), ex.getMessage());
        }
        return awTargets;
    }

    private Set<String> registerAccessWidenerWithFabricLoader(ZipFile zip, LoaderModMetadata metadata) {
        Set<String> targets = new LinkedHashSet<>();
        String awPath = null;
        try {
            ZipEntry fmj = zip.getEntry("fabric.mod.json");
            if (fmj != null) {
                try (InputStream is = zip.getInputStream(fmj);
                     InputStreamReader reader = new InputStreamReader(is, StandardCharsets.UTF_8)) {
                    JsonObject root = JsonParser.parseReader(reader).getAsJsonObject();
                    if (root.has("accessWidener") && root.get("accessWidener").isJsonPrimitive()) {
                        awPath = root.get("accessWidener").getAsString();
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        if (awPath == null || awPath.isBlank()) {
            return targets;
        }
        ZipEntry awEntry = zip.getEntry(awPath);
        if (awEntry == null) {
            return targets;
        }
        try (InputStream is = zip.getInputStream(awEntry)) {
            byte[] awBytes = is.readAllBytes();
            String text = new String(awBytes, StandardCharsets.UTF_8);
            for (String rawLine : text.split("\\r?\\n")) {
                String line = rawLine.trim();
                if (line.isEmpty() || line.startsWith("#") || line.startsWith("accessWidener")) {
                    continue;
                }
                String[] parts = line.split("\\s+");
                if (parts.length >= 3) {
                    targets.add(parts[2].replace('/', '.'));
                }
            }

            String namespace = "intermediary";
            try {
                Object mc = FabricLauncherBase.getLauncher().getMappingConfiguration();
                Method getRtNs = mc.getClass().getMethod("getRuntimeNamespace");
                Object nsObj = getRtNs.invoke(mc);
                if (nsObj instanceof String s && !s.isBlank()) {
                    namespace = s;
                }
            } catch (Throwable ignored) {
            }

            // Fabric Loader 0.18+ (ClassTweaker)
            try {
                Method getTweaker = FabricLoaderImpl.class.getMethod("getClassTweaker");
                Object tweaker = getTweaker.invoke(FabricLoaderImpl.INSTANCE);
                if (tweaker != null) {
                    ClassLoader cl = tweaker.getClass().getClassLoader();
                    Class<?> readerCls = Class.forName("net.fabricmc.loader.impl.lib.classtweaker.api.ClassTweakerReader", false, cl);
                    Class<?> visitorIface = Class.forName("net.fabricmc.loader.impl.lib.classtweaker.api.visitor.ClassTweakerVisitor", false, cl);
                    Object reader = readerCls.getMethod("create", visitorIface).invoke(null, tweaker);
                    readerCls.getMethod("read", byte[].class, String.class).invoke(reader, awBytes, namespace);
                    LOGGER.info("Registered live ClassTweaker/AccessWidener {} for {} ({} targets).", awPath, metadata.getId(), targets.size());
                    return targets;
                }
            } catch (NoSuchMethodException ignored) {
            }

            // Fabric Loader 0.16-0.17 fallback (AccessWidener)
            try {
                Method getAw = FabricLoaderImpl.class.getMethod("getAccessWidener");
                Object aw = getAw.invoke(FabricLoaderImpl.INSTANCE);
                if (aw != null) {
                    ClassLoader cl = aw.getClass().getClassLoader();
                    Class<?> readerCls = Class.forName("net.fabricmc.loader.impl.lib.accesswidener.AccessWidenerReader", false, cl);
                    Class<?> visitorIface = Class.forName("net.fabricmc.loader.impl.lib.accesswidener.AccessWidenerVisitor", false, cl);
                    Object reader = readerCls.getConstructor(visitorIface).newInstance(aw);
                    try (java.io.BufferedReader br = new java.io.BufferedReader(
                        new InputStreamReader(new java.io.ByteArrayInputStream(awBytes), StandardCharsets.UTF_8)
                    )) {
                        readerCls.getMethod("read", java.io.BufferedReader.class, String.class).invoke(reader, br, namespace);
                    }
                    LOGGER.info("Registered live AccessWidener {} for {} ({} targets).", awPath, metadata.getId(), targets.size());
                }
            } catch (Throwable legacyErr) {
                LOGGER.debug("AccessWidener registration note for {}: {}", metadata.getId(), legacyErr.getMessage());
            }
        } catch (Throwable ex) {
            LOGGER.warn("Failed to register AccessWidener {} for {}: {}", awPath, metadata.getId(), ex.getMessage());
        }
        return targets;
    }

    private void registerEntrypointsWithFabricLoader(LoaderModMetadata metadata) {
        try {
            java.util.Optional<net.fabricmc.loader.api.ModContainer> opt =
                FabricLoader.getInstance().getModContainer(metadata.getId());
            if (opt.isEmpty() || !(opt.get() instanceof net.fabricmc.loader.impl.ModContainerImpl modContainer)) {
                return;
            }
            Field storageField = FabricLoaderImpl.class.getDeclaredField("entrypointStorage");
            storageField.setAccessible(true);
            net.fabricmc.loader.impl.entrypoint.EntrypointStorage storage =
                (net.fabricmc.loader.impl.entrypoint.EntrypointStorage) storageField.get(FabricLoaderImpl.INSTANCE);

            Field adapterField = FabricLoaderImpl.class.getDeclaredField("adapterMap");
            adapterField.setAccessible(true);
            @SuppressWarnings("unchecked")
            java.util.Map<String, net.fabricmc.loader.api.LanguageAdapter> adapterMap =
                (java.util.Map<String, net.fabricmc.loader.api.LanguageAdapter>) adapterField.get(FabricLoaderImpl.INSTANCE);

            if (storage == null || adapterMap == null) {
                return;
            }
            for (String key : metadata.getEntrypointKeys()) {
                for (net.fabricmc.loader.impl.metadata.EntrypointMetadata ep : metadata.getEntrypoints(key)) {
                    try {
                        storage.add(modContainer, key, ep, adapterMap);
                    } catch (Throwable epErr) {
                        LOGGER.debug(
                            "Entrypoint register skipped ({}:{}): {}",
                            metadata.getId(),
                            key,
                            epErr.getMessage()
                        );
                    }
                }
            }
        } catch (Throwable ex) {
            LOGGER.debug("FabricLoaderImpl entrypoint registration note for {}: {}", metadata.getId(), ex.getMessage());
        }
    }

    private record ResolvedUnloadTarget(
        String modId,
        net.fabricmc.loader.impl.ModContainerImpl container,
        List<Path> jarPaths,
        List<String> mixinConfigs
    ) {}

    private List<ResolvedUnloadTarget> resolveUnloadTargets(List<Path> targetPaths, String targetName) {
        List<ResolvedUnloadTarget> resolved = new ArrayList<>();
        Set<String> seenIds = new LinkedHashSet<>();

        List<Path> candidatePaths = new ArrayList<>();
        if (targetPaths != null) {
            for (Path p : targetPaths) {
                if (p != null) {
                    candidatePaths.add(p.toAbsolutePath().normalize());
                }
            }
        }
        if (candidatePaths.isEmpty() && targetName != null && !targetName.isBlank()) {
            Path modsDir = PlatformBridge.getGameDir().resolve("mods");
            String cleanName = targetName.replaceAll("(?i)\\.disabled$", "");
            candidatePaths.add(modsDir.resolve(cleanName).toAbsolutePath().normalize());
        }

        for (Path cand : candidatePaths) {
            String modId = null;
            List<String> mixinConfigs = new ArrayList<>();
            if (Files.isRegularFile(cand)) {
                try {
                    ModJarDescriptor desc = inspectModJar(cand);
                    modId = desc.id();
                    mixinConfigs.addAll(desc.mixinConfigs());
                } catch (Throwable ignored) {
                }
            }

            net.fabricmc.loader.impl.ModContainerImpl container = modId != null
                ? findLoadedContainerById(modId)
                : findLoadedContainerByPath(cand);

            if (container != null) {
                String resolvedId = container.getMetadata().getId();
                if (!seenIds.add(resolvedId)) continue;
                List<Path> allPaths = new ArrayList<>();
                if (container.getCodeSourcePaths() != null) {
                    for (Path cp : container.getCodeSourcePaths()) {
                        allPaths.add(cp.toAbsolutePath().normalize());
                    }
                }
                if (!allPaths.contains(cand)) {
                    allPaths.add(cand);
                }
                if (mixinConfigs.isEmpty()) {
                    for (Path cp : allPaths) {
                        if (Files.isRegularFile(cp)) {
                            try {
                                mixinConfigs.addAll(inspectModJar(cp).mixinConfigs());
                            } catch (Throwable ignored) {
                            }
                        }
                    }
                }
                resolved.add(new ResolvedUnloadTarget(resolvedId, container, allPaths, mixinConfigs));
            }
        }
        return resolved;
    }

    private net.fabricmc.loader.impl.ModContainerImpl findLoadedContainerById(String modId) {
        if (modId == null || modId.isBlank()) return null;
        return FabricLoader.getInstance()
            .getModContainer(modId)
            .filter(net.fabricmc.loader.impl.ModContainerImpl.class::isInstance)
            .map(net.fabricmc.loader.impl.ModContainerImpl.class::cast)
            .orElse(null);
    }

    private net.fabricmc.loader.impl.ModContainerImpl findLoadedContainerByPath(Path targetPath) {
        if (targetPath == null) return null;
        String targetFileName = targetPath.getFileName() != null
            ? targetPath.getFileName().toString().replaceAll("(?i)\\.disabled$", "").toLowerCase(Locale.ROOT)
            : "";
        Path normalizedTarget = targetPath.toAbsolutePath().normalize();

        for (net.fabricmc.loader.impl.ModContainerImpl container : FabricLoaderImpl.INSTANCE.getModsInternal()) {
            List<Path> codeSources = container.getCodeSourcePaths();
            if (codeSources == null) continue;
            for (Path cs : codeSources) {
                if (cs == null) continue;
                Path normCs = cs.toAbsolutePath().normalize();
                if (normCs.equals(normalizedTarget)) {
                    return container;
                }
                if (!targetFileName.isEmpty() && normCs.getFileName() != null) {
                    String csName = normCs.getFileName().toString().replaceAll("(?i)\\.disabled$", "").toLowerCase(Locale.ROOT);
                    if (csName.equals(targetFileName)) {
                        return container;
                    }
                }
            }
        }
        return null;
    }

    private List<String> findDependentLoadedMods(String modId, Set<String> excludedIds) {
        List<String> dependents = new ArrayList<>();
        for (net.fabricmc.loader.api.ModContainer mod : FabricLoader.getInstance().getAllMods()) {
            String otherId = mod.getMetadata().getId();
            if (otherId.equals(modId) || (excludedIds != null && excludedIds.contains(otherId))) {
                continue;
            }
            for (net.fabricmc.loader.api.metadata.ModDependency dep : mod.getMetadata().getDependencies()) {
                if (dep.getKind() == net.fabricmc.loader.api.metadata.ModDependency.Kind.DEPENDS
                    && modId.equals(dep.getModId())) {
                    dependents.add(otherId);
                    break;
                }
            }
        }
        return dependents;
    }

    private boolean hasRegisteredBuiltInEntries(String modId) {
        if (modId == null || modId.isBlank()) return false;
        String prefix = modId + ":";
        try {
            for (Registry<?> reg : BuiltInRegistries.REGISTRY) {
                for (Object key : reg.keySet()) {
                    if (key != null && key.toString().startsWith(prefix)) {
                        return true;
                    }
                }
            }
        } catch (Throwable ex) {
            LOGGER.debug("Registry ownership scan note for {}: {}", modId, ex.getMessage());
        }
        return false;
    }

    @SuppressWarnings("unchecked")
    private void unregisterFromFabricLoader(String modId) {
        if (modId == null || modId.isBlank()) return;
        try {
            Field modMapField = FabricLoaderImpl.class.getDeclaredField("modMap");
            modMapField.setAccessible(true);
            Map<String, Object> modMap = (Map<String, Object>) modMapField.get(FabricLoaderImpl.INSTANCE);
            if (modMap != null) {
                modMap.remove(modId);
            }

            Field modsField = FabricLoaderImpl.class.getDeclaredField("mods");
            modsField.setAccessible(true);
            List<net.fabricmc.loader.impl.ModContainerImpl> mods =
                (List<net.fabricmc.loader.impl.ModContainerImpl>) modsField.get(FabricLoaderImpl.INSTANCE);
            if (mods != null) {
                mods.removeIf(m -> m != null && modId.equals(m.getMetadata().getId()));
            }

            Field storageField = FabricLoaderImpl.class.getDeclaredField("entrypointStorage");
            storageField.setAccessible(true);
            Object storage = storageField.get(FabricLoaderImpl.INSTANCE);
            if (storage != null) {
                Field entryMapField = storage.getClass().getDeclaredField("entryMap");
                entryMapField.setAccessible(true);
                Map<String, List<Object>> entryMap = (Map<String, List<Object>>) entryMapField.get(storage);
                if (entryMap != null) {
                    for (List<Object> entries : entryMap.values()) {
                        if (entries == null) continue;
                        entries.removeIf(entry -> {
                            try {
                                Method getContainer = entry.getClass().getMethod("getModContainer");
                                Object mc = getContainer.invoke(entry);
                                if (mc instanceof net.fabricmc.loader.api.ModContainer container) {
                                    return modId.equals(container.getMetadata().getId());
                                }
                            } catch (Throwable ignored) {
                            }
                            return false;
                        });
                    }
                }
            }
        } catch (Throwable ex) {
            LOGGER.warn("FabricLoaderImpl unregister note for {}: {}", modId, ex.getMessage());
        }
    }

    @SuppressWarnings("unchecked")
    private int unsubscribeFabricEventsForPaths(List<Path> modJarPaths) {
        if (modJarPaths == null || modJarPaths.isEmpty()) return 0;
        Set<Path> normalizedPaths = new LinkedHashSet<>();
        Set<String> jarFileNames = new LinkedHashSet<>();
        for (Path p : modJarPaths) {
            if (p == null) continue;
            Path norm = p.toAbsolutePath().normalize();
            normalizedPaths.add(norm);
            if (norm.getFileName() != null) {
                jarFileNames.add(norm.getFileName().toString().toLowerCase(Locale.ROOT));
            }
        }

        int removedTotal = 0;
        try {
            ClassLoader knotLoader = FabricLauncherBase.getLauncher().getTargetClassLoader();
            Class<?> factoryCls = Class.forName(
                "net.fabricmc.fabric.impl.base.event.EventFactoryImpl",
                false,
                knotLoader
            );
            Field eventsField = factoryCls.getDeclaredField("ARRAY_BACKED_EVENTS");
            eventsField.setAccessible(true);
            Set<Object> events = (Set<Object>) eventsField.get(null);
            if (events == null || events.isEmpty()) return 0;

            for (Object event : new ArrayList<>(events)) {
                if (event == null) continue;
                try {
                    Field lockField = event.getClass().getDeclaredField("lock");
                    lockField.setAccessible(true);
                    Object lock = lockField.get(event);

                    Field handlersField = event.getClass().getDeclaredField("handlers");
                    handlersField.setAccessible(true);

                    Field componentTypeField = event.getClass().getDeclaredField("componentType");
                    componentTypeField.setAccessible(true);
                    Class<?> componentType = (Class<?>) componentTypeField.get(event);

                    Field sortedPhasesField = event.getClass().getDeclaredField("sortedPhases");
                    sortedPhasesField.setAccessible(true);

                    Method updateMethod = event.getClass().getDeclaredMethod("update");
                    updateMethod.setAccessible(true);

                    synchronized (lock) {
                        Object[] handlers = (Object[]) handlersField.get(event);
                        if (handlers == null || handlers.length == 0) continue;

                        boolean anyMatch = false;
                        for (Object h : handlers) {
                            if (h != null && isObjectFromModJars(h, normalizedPaths, jarFileNames)) {
                                anyMatch = true;
                                break;
                            }
                        }
                        if (!anyMatch) continue;

                        List<Object> sortedPhases = (List<Object>) sortedPhasesField.get(event);
                        if (sortedPhases != null && !sortedPhases.isEmpty()) {
                            Field startField = null;
                            Field sizeField = null;
                            Field dataField = null;
                            Class<?> phaseCls = sortedPhases.get(0).getClass();
                            try {
                                startField = phaseCls.getDeclaredField("start");
                                startField.setAccessible(true);
                                sizeField = phaseCls.getDeclaredField("size");
                                sizeField.setAccessible(true);
                            } catch (NoSuchFieldException legacyPhase) {
                                try {
                                    dataField = phaseCls.getDeclaredField("data");
                                    dataField.setAccessible(true);
                                } catch (NoSuchFieldException ignored) {
                                }
                            }

                            if (startField != null && sizeField != null) {
                                List<Object> keptAll = new ArrayList<>(handlers.length);
                                for (Object phase : sortedPhases) {
                                    int start = startField.getInt(phase);
                                    int size = sizeField.getInt(phase);
                                    int newStart = keptAll.size();
                                    int newSize = 0;
                                    for (int i = start; i < start + size && i < handlers.length; i++) {
                                        Object h = handlers[i];
                                        if (h != null && !isObjectFromModJars(h, normalizedPaths, jarFileNames)) {
                                            keptAll.add(h);
                                            newSize++;
                                        } else if (h != null) {
                                            removedTotal++;
                                        }
                                    }
                                    startField.setInt(phase, newStart);
                                    sizeField.setInt(phase, newSize);
                                }
                                Object[] newHandlers = (Object[]) Array.newInstance(componentType, keptAll.size());
                                keptAll.toArray(newHandlers);
                                handlersField.set(event, newHandlers);
                                updateMethod.invoke(event);
                            } else if (dataField != null) {
                                for (Object phase : sortedPhases) {
                                    Object[] phaseData = (Object[]) dataField.get(phase);
                                    if (phaseData == null || phaseData.length == 0) continue;
                                    List<Object> kept = new ArrayList<>(phaseData.length);
                                    for (Object h : phaseData) {
                                        if (h != null && !isObjectFromModJars(h, normalizedPaths, jarFileNames)) {
                                            kept.add(h);
                                        } else if (h != null) {
                                            removedTotal++;
                                        }
                                    }
                                    if (kept.size() != phaseData.length) {
                                        Object[] nextData = (Object[]) Array.newInstance(componentType, kept.size());
                                        kept.toArray(nextData);
                                        dataField.set(phase, nextData);
                                    }
                                }
                                updateMethod.invoke(event);
                            }
                        } else {
                            List<Object> kept = new ArrayList<>(handlers.length);
                            for (Object h : handlers) {
                                if (h != null && !isObjectFromModJars(h, normalizedPaths, jarFileNames)) {
                                    kept.add(h);
                                } else if (h != null) {
                                    removedTotal++;
                                }
                            }
                            Object[] newHandlers = (Object[]) Array.newInstance(componentType, kept.size());
                            kept.toArray(newHandlers);
                            handlersField.set(event, newHandlers);
                            updateMethod.invoke(event);
                        }
                    }
                } catch (Throwable ignored) {
                }
            }
        } catch (Throwable ex) {
            LOGGER.debug("Fabric API event unsubscribe skipped: {}", ex.getMessage());
        }
        return removedTotal;
    }

    private static boolean isObjectFromModJars(Object obj, Set<Path> normalizedPaths, Set<String> jarFileNames) {
        try {
            ProtectionDomain pd = obj.getClass().getProtectionDomain();
            if (pd == null) return false;
            CodeSource cs = pd.getCodeSource();
            if (cs == null || cs.getLocation() == null) return false;
            URL loc = cs.getLocation();
            URI uri = loc.toURI();
            if ("file".equalsIgnoreCase(uri.getScheme())) {
                Path p = Path.of(uri).toAbsolutePath().normalize();
                if (normalizedPaths.contains(p)) {
                    return true;
                }
                if (p.getFileName() != null
                    && jarFileNames.contains(p.getFileName().toString().toLowerCase(Locale.ROOT))) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    @SuppressWarnings("unchecked")
    private void releaseModJarHandles(net.fabricmc.loader.impl.ModContainerImpl container, List<Path> jarPaths) {
        Set<Path> normPaths = new LinkedHashSet<>();
        if (jarPaths != null) {
            for (Path p : jarPaths) {
                if (p != null) normPaths.add(p.toAbsolutePath().normalize());
            }
        }
        if (normPaths.isEmpty()) return;

        // 1. Remove code source paths from KnotClassDelegate so future lookups never resolve deleted JAR
        try {
            ClassLoader knotLoader = FabricLauncherBase.getLauncher().getTargetClassLoader();
            Field delegateField = knotLoader.getClass().getDeclaredField("delegate");
            delegateField.setAccessible(true);
            Object delegate = delegateField.get(knotLoader);
            if (delegate != null) {
                Field csField = delegate.getClass().getDeclaredField("codeSources");
                csField.setAccessible(true);
                Set<Path> current = (Set<Path>) csField.get(delegate);
                if (current != null) {
                    Set<Path> next = new LinkedHashSet<>(current);
                    next.removeAll(normPaths);
                    csField.set(delegate, next);
                }
                Field metaField = delegate.getClass().getDeclaredField("metadataCache");
                metaField.setAccessible(true);
                Map<Path, Object> metaCache = (Map<Path, Object>) metaField.get(delegate);
                if (metaCache != null) {
                    for (Path p : normPaths) {
                        metaCache.remove(p);
                    }
                }
            }
        } catch (Throwable ex) {
            LOGGER.debug("KnotClassDelegate codeSource cleanup note: {}", ex.getMessage());
        }

        // 2. Best-effort close ZipFileSystem root held by ModContainerImpl so Windows releases JAR file locks
        if (container != null) {
            try {
                Field rootsField = container.getClass().getDeclaredField("roots");
                rootsField.setAccessible(true);
                List<Path> roots = (List<Path>) rootsField.get(container);
                if (roots != null) {
                    for (Path root : roots) {
                        if (root != null) {
                            FileSystem fs = root.getFileSystem();
                            if (fs != null && fs.isOpen() && !"file".equalsIgnoreCase(fs.provider().getScheme())) {
                                try {
                                    fs.close();
                                } catch (Throwable ignored) {
                                }
                            }
                        }
                    }
                    rootsField.set(container, Collections.emptyList());
                }
            } catch (Throwable ex) {
                LOGGER.debug("ModContainerImpl ZipFS close note: {}", ex.getMessage());
            }
        }
    }
    //?}

    //? if fabric && >=26.1 {
    private static KeyMapping[] processFabricKeyMappings(KeyMapping[] current) {
        return net.fabricmc.fabric.impl.client.keymapping.KeyMappingRegistryImpl.process(current);
    }

    private static void resetTitleScreen(Minecraft client) {
        if (client.level == null) {
            client.gui.setScreen(new TitleScreen());
        }
    }
    //?} elif fabric {
    /*private static KeyMapping[] processFabricKeyMappings(KeyMapping[] current) {
        return net.fabricmc.fabric.impl.client.keybinding.KeyBindingRegistryImpl.process(current);
    }

    private static void resetTitleScreen(Minecraft client) {
        if (client.level == null && client.screen instanceof TitleScreen) {
            client.setScreen(new TitleScreen());
        }
    }*/
    //?}

    private List<Path> extractNestedJarsToCache(Path parentJar, String modId, List<String> entries) throws IOException {
        List<Path> extracted = new ArrayList<>();
        Path targetDir = nestedJarCacheDir.resolve(modId);
        Files.createDirectories(targetDir);

        try (ZipFile zip = new ZipFile(parentJar.toFile())) {
            for (String relEntry : entries) {
                ZipEntry ze = zip.getEntry(relEntry);
                if (ze == null) continue;
                String fileName = Path.of(relEntry).getFileName().toString();
                Path outPath = targetDir.resolve(fileName);
                try (InputStream is = zip.getInputStream(ze)) {
                    Files.copy(is, outPath, StandardCopyOption.REPLACE_EXISTING);
                }
                extracted.add(outPath);
            }
        }
        return extracted;
    }

    private static List<String> extractEntrypoints(JsonObject root, String key) {
        List<String> list = new ArrayList<>();
        if (!root.has("entrypoints") || !root.get("entrypoints").isJsonObject()) {
            return list;
        }
        JsonObject epObj = root.getAsJsonObject("entrypoints");
        if (!epObj.has(key) || !epObj.get(key).isJsonArray()) {
            return list;
        }
        for (JsonElement el : epObj.getAsJsonArray(key)) {
            if (el.isJsonPrimitive()) {
                list.add(el.getAsString());
            } else if (el.isJsonObject() && el.getAsJsonObject().has("value")) {
                list.add(el.getAsJsonObject().get("value").getAsString());
            }
        }
        return list;
    }

    private static List<String> extractMixinConfigs(JsonObject root) {
        List<String> list = new ArrayList<>();
        if (!root.has("mixins") || !root.get("mixins").isJsonArray()) {
            return list;
        }
        for (JsonElement el : root.getAsJsonArray("mixins")) {
            if (el.isJsonPrimitive()) {
                list.add(el.getAsString());
            } else if (el.isJsonObject()) {
                JsonObject obj = el.getAsJsonObject();
                String env = obj.has("environment") ? obj.get("environment").getAsString() : "*";
                if (!"server".equalsIgnoreCase(env) && obj.has("config")) {
                    list.add(obj.get("config").getAsString());
                }
            }
        }
        return list;
    }

    private static List<String> extractNestedJars(JsonObject root) {
        List<String> list = new ArrayList<>();
        if (!root.has("jars") || !root.get("jars").isJsonArray()) {
            return list;
        }
        for (JsonElement el : root.getAsJsonArray("jars")) {
            if (el.isJsonObject() && el.getAsJsonObject().has("file")) {
                list.add(el.getAsJsonObject().get("file").getAsString());
            }
        }
        return list;
    }

    private static void collectStrings(JsonElement element, List<String> out) {
        if (element == null || !element.isJsonArray()) return;
        JsonArray arr = element.getAsJsonArray();
        for (JsonElement item : arr) {
            if (item.isJsonPrimitive()) {
                out.add(item.getAsString());
            }
        }
    }
}
