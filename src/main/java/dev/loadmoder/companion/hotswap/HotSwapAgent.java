package dev.loadmoder.companion.hotswap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.lang.instrument.ClassDefinition;
import java.lang.instrument.ClassFileTransformer;
import java.lang.instrument.Instrumentation;
import java.lang.management.ManagementFactory;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.ProtectionDomain;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.jar.Attributes;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;
import java.util.jar.Manifest;

/**
 * Clean-room Java Instrumentation agent supporting 3B live Mixin class retransformation
 * via external helper process attach (compatible with JDK 17/21/25 without requiring
 * -Djdk.attach.allowAttachSelf=true).
 */
public final class HotSwapAgent {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static final String PROP_INSTRUMENTATION = "loadmoder.companion.instrumentation";

    public record RetransformResult(boolean success, String detail) {}

    public static void agentmain(String agentArgs, Instrumentation inst) {
        AgentAttachHelper.agentmain(agentArgs, inst);
    }

    public static Instrumentation getInstrumentation() {
        return AgentAttachHelper.getInstrumentation();
    }

    public static Path defaultAgentJarPath() {
        return Path.of(System.getProperty("user.home"), ".loadmoder", "loadmoder-agent.jar");
    }

    /**
     * Builds a minimal self-contained agent JAR containing HotSwapAgent and RuntimeRelauncher
     * with Can-Retransform-Classes enabled.
     */
    public static Path ensureAgentJar(Path targetPath) throws IOException {
        Files.createDirectories(targetPath.getParent());

        Manifest manifest = new Manifest();
        Attributes attrs = manifest.getMainAttributes();
        attrs.put(Attributes.Name.MANIFEST_VERSION, "1.0");
        attrs.putValue("Premain-Class", AgentAttachHelper.class.getName());
        attrs.putValue("Agent-Class", AgentAttachHelper.class.getName());
        attrs.putValue("Can-Retransform-Classes", "true");
        attrs.putValue("Can-Redefine-Classes", "true");

        try (JarOutputStream jos = new JarOutputStream(Files.newOutputStream(targetPath), manifest)) {
            writeClassToJar(jos, AgentAttachHelper.class);
            writeClassToJar(jos, RelaunchProcessHelper.class);
        }
        return targetPath;
    }

    private static void writeClassToJar(JarOutputStream jos, Class<?> cls) throws IOException {
        String resourcePath = cls.getName().replace('.', '/') + ".class";
        try (InputStream is = cls.getClassLoader().getResourceAsStream(resourcePath)) {
            if (is == null) {
                throw new IOException("Unable to read class bytes for " + resourcePath);
            }
            jos.putNextEntry(new JarEntry(resourcePath));
            is.transferTo(jos);
            jos.closeEntry();
        }
    }

    /**
     * Ensures Instrumentation is attached to the current JVM by spawning a short-lived
     * child Java process using jdk.attach (works cleanly on JDK 17/21/25 without allowAttachSelf).
     */
    public static Instrumentation ensureAttached() {
        Instrumentation existing = getInstrumentation();
        if (existing != null) {
            return existing;
        }

        try {
            Path agentJar = ensureAgentJar(defaultAgentJarPath());
            String javaExe = resolveJavaExecutable(false);
            String pid = String.valueOf(ProcessHandle.current().pid());

            Process process = new ProcessBuilder(
                javaExe,
                "-cp",
                agentJar.toAbsolutePath().toString(),
                AgentAttachHelper.class.getName(),
                pid,
                agentJar.toAbsolutePath().toString()
            ).redirectErrorStream(true).start();

            boolean finished = process.waitFor(6, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                LOGGER.warn("External Instrumentation attach helper timed out.");
                return null;
            }
            if (process.exitValue() != 0) {
                LOGGER.info("External Instrumentation attach unavailable on this runtime (exit={}).", process.exitValue());
                return null;
            }
            return getInstrumentation();
        } catch (Throwable ex) {
            LOGGER.info("Instrumentation attach skipped: {}", ex.getMessage());
            return null;
        }
    }

    /**
     * Detects whether the running JVM has JetBrains Runtime / DCEVM Enhanced Class Redefinition active
     * (-XX:+AllowEnhancedClassRedefinition), which natively permits adding methods, fields, and interfaces.
     */
    public static boolean isEnhancedRedefinitionActive() {
        try {
            List<String> inputArgs = ManagementFactory.getRuntimeMXBean().getInputArguments();
            if (inputArgs != null) {
                for (String arg : inputArgs) {
                    if ("-XX:+AllowEnhancedClassRedefinition".equalsIgnoreCase(arg != null ? arg.trim() : "")) {
                        return true;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    public static String getJvmVendorLabel() {
        String vendor = System.getProperty("java.vm.vendor", "Unknown");
        String version = System.getProperty("java.version", "?");
        return vendor + " (" + version + ")";
    }

    /**
     * Forces Sponge Mixin's MixinProcessor to select and prepare newly registered Mixin configs.
     * Sponge Mixin's checkSelect() skips new configs once transformedCount > 0 after startup, so
     * calling processor.select(MixinEnvironment.getCurrentEnvironment()) explicitly is required
     * for live hot-swapped Mixin mods (e.g. ModMenu, FancyMenu, JEI) to actually apply.
     */
    public static boolean preparePendingMixinConfigs(ClassLoader targetLoader, String modId) {
        List<Object[]> savedRequiredStates = new java.util.ArrayList<>();
        java.lang.reflect.Field requiredField = null;
        java.lang.reflect.Field requiredValueField = null;
        try {
            ClassLoader cl = targetLoader != null ? targetLoader : HotSwapAgent.class.getClassLoader();
            Class<?> mixinsCls = Class.forName("org.spongepowered.asm.mixin.Mixins", false, cl);
            int unvisited = (int) mixinsCls.getMethod("getUnvisitedCount").invoke(null);
            if (unvisited <= 0) {
                return true;
            }

            // Use public Config.getConfig() (Config.get() is package-private) to relax required/requiredValue
            // while processor.select() runs so already-loaded targets (TitleScreen, PauseScreen) are accepted.
            @SuppressWarnings("unchecked")
            java.util.Set<Object> configs = (java.util.Set<Object>) mixinsCls.getMethod("getConfigs").invoke(null);
            if (configs != null) {
                for (Object cfgWrapper : configs) {
                    try {
                        Object mixinConfig = cfgWrapper.getClass().getMethod("getConfig").invoke(cfgWrapper);
                        if (mixinConfig == null) continue;
                        Method isVisited = mixinConfig.getClass().getDeclaredMethod("isVisited");
                        isVisited.setAccessible(true);
                        if (Boolean.TRUE.equals(isVisited.invoke(mixinConfig))) {
                            continue;
                        }
                        if (modId != null && !modId.isBlank()) {
                            try {
                                Method decorate = mixinConfig.getClass().getMethod("decorate", String.class, Object.class);
                                decorate.invoke(mixinConfig, "fabric-mod-id", modId);
                            } catch (Throwable ignored) {
                            }
                        }
                        if (requiredField == null) {
                            requiredField = mixinConfig.getClass().getDeclaredField("required");
                            requiredField.setAccessible(true);
                        }
                        if (requiredValueField == null) {
                            requiredValueField = mixinConfig.getClass().getDeclaredField("requiredValue");
                            requiredValueField.setAccessible(true);
                        }
                        Object origReq = requiredField.get(mixinConfig);
                        Object origReqVal = requiredValueField.get(mixinConfig);
                        savedRequiredStates.add(new Object[]{mixinConfig, origReq, origReqVal});
                        requiredField.setBoolean(mixinConfig, false);
                        requiredValueField.set(mixinConfig, Boolean.FALSE);
                    } catch (Throwable cfgErr) {
                        LOGGER.warn("MixinConfig relax warning: {}", cfgErr.getMessage());
                    }
                }
            }

            Class<?> serviceKnot = Class.forName(
                "net.fabricmc.loader.impl.launch.knot.MixinServiceKnot",
                false,
                cl
            );
            Method getTransformer = serviceKnot.getDeclaredMethod("getTransformer");
            getTransformer.setAccessible(true);
            Object mixinTransformer = getTransformer.invoke(null);
            if (mixinTransformer == null) {
                return false;
            }

            java.lang.reflect.Field processorField = null;
            for (Class<?> cur = mixinTransformer.getClass(); cur != null && processorField == null; cur = cur.getSuperclass()) {
                try {
                    processorField = cur.getDeclaredField("processor");
                } catch (NoSuchFieldException ignored) {
                }
            }
            if (processorField == null) {
                return false;
            }
            processorField.setAccessible(true);
            Object processor = processorField.get(mixinTransformer);
            if (processor == null) {
                return false;
            }

            Class<?> envCls = Class.forName("org.spongepowered.asm.mixin.MixinEnvironment", false, processor.getClass().getClassLoader());
            Object currentEnv = envCls.getMethod("getCurrentEnvironment").invoke(null);
            Method selectMethod = processor.getClass().getDeclaredMethod("select", envCls);
            selectMethod.setAccessible(true);
            selectMethod.invoke(processor, currentEnv);

            int remaining = (int) mixinsCls.getMethod("getUnvisitedCount").invoke(null);
            LOGGER.info(
                "Prepared pending Mixin configs live for {} (relaxed={}, unvisited {} -> {}).",
                modId,
                savedRequiredStates.size(),
                unvisited,
                remaining
            );
            return true;
        } catch (Throwable ex) {
            String msg = ex.getCause() != null ? ex.getCause().getMessage() : ex.getMessage();
            LOGGER.warn("Failed to force-select pending Mixin configs for {}: {}", modId, msg);
            return false;
        } finally {
            for (Object[] state : savedRequiredStates) {
                try {
                    if (requiredField != null && state[1] instanceof Boolean b) {
                        requiredField.setBoolean(state[0], b);
                    }
                    if (requiredValueField != null) {
                        requiredValueField.set(state[0], state[2]);
                    }
                } catch (Throwable ignored) {
                }
            }
        }
    }

    /**
     * Removes Mixin configurations belonging to a mod from Sponge Mixin's active registries
     * (MixinProcessor.configs, pendingConfigs, Mixins.getConfigs(), Mixins.registeredConfigs)
     * and returns all target class names (dot-notation) that were previously mixed by those configs.
     */
    @SuppressWarnings("unchecked")
    public static Set<String> unregisterMixinConfigs(
        ClassLoader targetLoader,
        Set<String> configNames,
        String modId
    ) {
        Set<String> affectedTargets = new java.util.LinkedHashSet<>();
        Set<String> matchedNames = new java.util.LinkedHashSet<>();
        if (configNames != null) {
            matchedNames.addAll(configNames);
        }

        try {
            ClassLoader cl = targetLoader != null ? targetLoader : HotSwapAgent.class.getClassLoader();
            Class<?> mixinsCls = Class.forName("org.spongepowered.asm.mixin.Mixins", false, cl);

            Set<Object> globalConfigs = (Set<Object>) mixinsCls.getMethod("getConfigs").invoke(null);
            if (globalConfigs != null) {
                java.util.Iterator<Object> it = globalConfigs.iterator();
                while (it.hasNext()) {
                    Object cfgWrapper = it.next();
                    try {
                        Object mixinConfig = cfgWrapper.getClass().getMethod("getConfig").invoke(cfgWrapper);
                        if (mixinConfig == null) continue;
                        if (matchesMixinConfig(mixinConfig, matchedNames, modId)) {
                            String cfgName = getMixinConfigName(mixinConfig);
                            if (cfgName != null) matchedNames.add(cfgName);
                            collectMixinConfigTargets(mixinConfig, affectedTargets);
                            it.remove();
                        }
                    } catch (Throwable ignored) {
                    }
                }
            }

            try {
                java.lang.reflect.Field regField = mixinsCls.getDeclaredField("registeredConfigs");
                regField.setAccessible(true);
                Set<String> registered = (Set<String>) regField.get(null);
                if (registered != null && !matchedNames.isEmpty()) {
                    registered.removeAll(matchedNames);
                }
            } catch (Throwable ignored) {
            }

            Class<?> serviceKnot = Class.forName(
                "net.fabricmc.loader.impl.launch.knot.MixinServiceKnot",
                false,
                cl
            );
            Method getTransformer = serviceKnot.getDeclaredMethod("getTransformer");
            getTransformer.setAccessible(true);
            Object mixinTransformer = getTransformer.invoke(null);
            if (mixinTransformer != null) {
                java.lang.reflect.Field processorField = null;
                for (Class<?> cur = mixinTransformer.getClass(); cur != null && processorField == null; cur = cur.getSuperclass()) {
                    try {
                        processorField = cur.getDeclaredField("processor");
                    } catch (NoSuchFieldException ignored) {
                    }
                }
                if (processorField != null) {
                    processorField.setAccessible(true);
                    Object processor = processorField.get(mixinTransformer);
                    if (processor != null) {
                        for (String listFieldName : new String[]{"configs", "pendingConfigs"}) {
                            try {
                                java.lang.reflect.Field listField = processor.getClass().getDeclaredField(listFieldName);
                                listField.setAccessible(true);
                                List<Object> cfgList = (List<Object>) listField.get(processor);
                                if (cfgList != null) {
                                    java.util.Iterator<Object> it = cfgList.iterator();
                                    while (it.hasNext()) {
                                        Object mc = it.next();
                                        if (matchesMixinConfig(mc, matchedNames, modId)) {
                                            String cfgName = getMixinConfigName(mc);
                                            if (cfgName != null) matchedNames.add(cfgName);
                                            collectMixinConfigTargets(mc, affectedTargets);
                                            it.remove();
                                        }
                                    }
                                }
                            } catch (Throwable ignored) {
                            }
                        }
                    }
                }
            }

            if (!matchedNames.isEmpty() || !affectedTargets.isEmpty()) {
                LOGGER.info(
                    "Unregistered {} Mixin config(s) for {} ({} target classes).",
                    matchedNames.size(),
                    modId,
                    affectedTargets.size()
                );
            }
        } catch (Throwable ex) {
            LOGGER.warn("Mixin config unregister warning for {}: {}", modId, ex.getMessage());
        }
        return affectedTargets;
    }

    private static String getMixinConfigName(Object mixinConfig) {
        try {
            Object name = mixinConfig.getClass().getMethod("getName").invoke(mixinConfig);
            return name instanceof String s ? s : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static boolean matchesMixinConfig(Object mixinConfig, Set<String> configNames, String modId) {
        String name = getMixinConfigName(mixinConfig);
        if (name != null && configNames != null && configNames.contains(name)) {
            return true;
        }
        if (modId != null && !modId.isBlank()) {
            try {
                Method getDecoration = mixinConfig.getClass().getMethod("getDecoration", String.class);
                Object dec = getDecoration.invoke(mixinConfig, "fabric-mod-id");
                if (modId.equals(dec)) {
                    return true;
                }
            } catch (Throwable ignored) {
            }
        }
        return false;
    }

    @SuppressWarnings("unchecked")
    private static void collectMixinConfigTargets(Object mixinConfig, Set<String> outTargets) {
        try {
            java.lang.reflect.Field mappingField = mixinConfig.getClass().getDeclaredField("mixinMapping");
            mappingField.setAccessible(true);
            Object mapping = mappingField.get(mixinConfig);
            if (mapping instanceof java.util.Map<?, ?> map) {
                for (Object key : map.keySet()) {
                    if (key instanceof String s && !s.isBlank()) {
                        outTargets.add(s.replace('/', '.'));
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    /**
     * Redefines already-loaded mod classes in memory with updated bytecode from the new mod JAR
     * using JVM Instrumentation.redefineClasses (supports structural changes on JBR DCEVM and
     * method-body updates on standard HotSpot).
     */
    public static RetransformResult redefineModClassesFromJar(
        Instrumentation inst,
        Path newJarPath,
        ClassLoader targetLoader,
        Set<String> skipClassNames
    ) {
        if (inst == null || !inst.isRedefineClassesSupported()) {
            return new RetransformResult(false, "JVM Instrumentation redefineClasses tidak aktif");
        }
        if (newJarPath == null || !Files.isRegularFile(newJarPath)) {
            return new RetransformResult(false, "Berkas JAR baru tidak ditemukan untuk redefinisi kelas");
        }

        java.util.Map<String, byte[]> jarClasses = new java.util.LinkedHashMap<>();
        try (java.util.zip.ZipFile zip = new java.util.zip.ZipFile(newJarPath.toFile())) {
            java.util.Enumeration<? extends java.util.zip.ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                java.util.zip.ZipEntry ze = entries.nextElement();
                String entryName = ze.getName();
                if (ze.isDirectory()
                    || !entryName.endsWith(".class")
                    || entryName.startsWith("META-INF/")
                    || entryName.endsWith("module-info.class")
                    || entryName.endsWith("package-info.class")) {
                    continue;
                }
                String className = entryName.substring(0, entryName.length() - 6).replace('/', '.');
                if (skipClassNames != null && skipClassNames.contains(className)) {
                    continue;
                }
                try (InputStream is = zip.getInputStream(ze)) {
                    jarClasses.put(className, is.readAllBytes());
                }
            }
        } catch (IOException ex) {
            return new RetransformResult(false, "Gagal membaca bytecode JAR baru: " + ex.getMessage());
        }

        if (jarClasses.isEmpty()) {
            return new RetransformResult(true, "Tidak ada kelas dalam JAR baru");
        }

        List<ClassDefinition> definitions = new java.util.ArrayList<>();
        for (Class<?> loaded : inst.getAllLoadedClasses()) {
            if (loaded == null || !inst.isModifiableClass(loaded)) continue;
            if (targetLoader != null && loaded.getClassLoader() != targetLoader) continue;
            byte[] newBytes = jarClasses.get(loaded.getName());
            if (newBytes != null) {
                definitions.add(new ClassDefinition(loaded, newBytes));
            }
        }

        if (definitions.isEmpty()) {
            return new RetransformResult(true, "Belum ada kelas mod lama yang dimuat di memori");
        }

        try {
            inst.redefineClasses(definitions.toArray(new ClassDefinition[0]));
            LOGGER.info("Redefined {} live mod class(es) from {}", definitions.size(), newJarPath.getFileName());
            return new RetransformResult(true, "Redefinisi live sukses untuk " + definitions.size() + " kelas mod");
        } catch (UnsupportedOperationException ex) {
            return new RetransformResult(
                false,
                "Update mengubah struktur kelas mod aktif (" + definitions.size()
                    + " kelas) — aktifkan True Hot-Swap JBR atau klik Relaunch MC"
            );
        } catch (Throwable ex) {
            return new RetransformResult(false, "Redefinisi kelas mod gagal: " + ex.getMessage());
        }
    }

    /**
     * Attempts to retransform already-loaded classes through Fabric's Sponge Mixin transformer.
     * - On JBR / DCEVM (-XX:+AllowEnhancedClassRedefinition): applies full structural Mixin bytecode directly.
     * - On standard HotSpot JVM: rewrites new Mixin methods/fields into a hidden NestMate trampoline +
     *   HotSwapFieldStore so method-body-only retransformation succeeds without restarting Minecraft.
     */
    public static RetransformResult retransformWithMixin(Instrumentation inst, Set<String> targetClassNames) {
        if (inst == null || !inst.isRetransformClassesSupported()) {
            return new RetransformResult(false, "JVM Instrumentation tidak aktif");
        }
        if (targetClassNames == null || targetClassNames.isEmpty()) {
            return new RetransformResult(true, "Tidak ada kelas yang perlu retransform");
        }

        Class<?>[] allLoaded = inst.getAllLoadedClasses();
        List<Class<?>> matched = new java.util.ArrayList<>();
        for (Class<?> cls : allLoaded) {
            if (targetClassNames.contains(cls.getName()) && inst.isModifiableClass(cls)) {
                matched.add(cls);
            }
        }
        if (matched.isEmpty()) {
            return new RetransformResult(true, "Target belum dimuat di JVM");
        }

        final boolean enhancedJvm = isEnhancedRedefinitionActive();
        final java.util.concurrent.atomic.AtomicInteger transformedCount = new java.util.concurrent.atomic.AtomicInteger(0);
        final java.util.concurrent.atomic.AtomicInteger outlinedMethodsTotal = new java.util.concurrent.atomic.AtomicInteger(0);
        final java.util.concurrent.atomic.AtomicInteger offloadedFieldsTotal = new java.util.concurrent.atomic.AtomicInteger(0);
        final java.util.concurrent.atomic.AtomicReference<String> delegateError = new java.util.concurrent.atomic.AtomicReference<>(null);

        ClassFileTransformer transformer = new ClassFileTransformer() {
            @Override
            public byte[] transform(
                ClassLoader loader,
                String className,
                Class<?> classBeingRedefined,
                ProtectionDomain protectionDomain,
                byte[] classfileBuffer
            ) {
                if (className == null) return null;
                String dotName = className.replace('/', '.');
                if (!targetClassNames.contains(dotName)) {
                    return null;
                }
                try {
                    ClassLoader targetLoader = loader != null ? loader : HotSwapAgent.class.getClassLoader();
                    // Read pre-Mixin bytecode WITH FabricTransformer (runTransformers=true) so all
                    // AccessWideners/ClassTweakers (e.g. malilib, fabric-api, fancymenu) stay intact!
                    byte[] baseBytes = classfileBuffer;
                    try {
                        Class<?> launcherBase = Class.forName(
                            "net.fabricmc.loader.impl.launch.FabricLauncherBase",
                            false,
                            targetLoader
                        );
                        Object launcher = launcherBase.getMethod("getLauncher").invoke(null);
                        if (launcher != null) {
                            Method getClassByteArray = launcher.getClass().getMethod(
                                "getClassByteArray",
                                String.class,
                                boolean.class
                            );
                            Object preMixin = getClassByteArray.invoke(launcher, dotName, Boolean.TRUE);
                            if (preMixin instanceof byte[] preMixinBytes && preMixinBytes.length > 0) {
                                baseBytes = preMixinBytes;
                            } else {
                                Object raw = getClassByteArray.invoke(launcher, dotName, Boolean.FALSE);
                                if (raw instanceof byte[] rawBytes && rawBytes.length > 0) {
                                    baseBytes = rawBytes;
                                }
                            }
                        }
                    } catch (Throwable rawErr) {
                        LOGGER.debug("Pre-mixin bytecode lookup skipped for {}: {}", dotName, rawErr.getMessage());
                    }

                    Class<?> serviceKnot = Class.forName(
                        "net.fabricmc.loader.impl.launch.knot.MixinServiceKnot",
                        false,
                        targetLoader
                    );
                    Method getTransformer = serviceKnot.getDeclaredMethod("getTransformer");
                    getTransformer.setAccessible(true);
                    Object mixinTransformer = getTransformer.invoke(null);
                    if (mixinTransformer == null) {
                        delegateError.compareAndSet(null, "MixinTransformer belum tersedia");
                        return null;
                    }
                    Method transformBytes;
                    try {
                        Class<?> publicIface = Class.forName(
                            "org.spongepowered.asm.mixin.transformer.IMixinTransformer",
                            false,
                            mixinTransformer.getClass().getClassLoader()
                        );
                        transformBytes = publicIface.getMethod("transformClassBytes", String.class, String.class, byte[].class);
                    } catch (Throwable ignored) {
                        transformBytes = mixinTransformer.getClass().getDeclaredMethod(
                            "transformClassBytes",
                            String.class,
                            String.class,
                            byte[].class
                        );
                        transformBytes.setAccessible(true);
                    }
                    Object transformed = transformBytes.invoke(mixinTransformer, dotName, dotName, baseBytes);
                    if (!(transformed instanceof byte[] mixedBytes)) {
                        return null;
                    }

                    if (enhancedJvm) {
                        transformedCount.incrementAndGet();
                        return mixedBytes;
                    }

                    // Standard HotSpot JVM path: outline new Mixin methods/fields into NestMate trampoline
                    HotSwapBytecodeRewriter.RewriteResult rewritten = HotSwapBytecodeRewriter.rewriteForHotSpot(
                        classBeingRedefined,
                        classfileBuffer,
                        mixedBytes
                    );
                    if (rewritten.success() && rewritten.bytes() != null) {
                        transformedCount.incrementAndGet();
                        outlinedMethodsTotal.addAndGet(rewritten.outlinedMethods());
                        offloadedFieldsTotal.addAndGet(rewritten.offloadedFields());
                        return rewritten.bytes();
                    }
                    delegateError.compareAndSet(
                        null,
                        rewritten.reason() != null ? rewritten.reason() : "Butuh True Hot-Swap JBR atau Relaunch"
                    );
                    return null;
                } catch (Throwable ex) {
                    String msg = ex.getCause() != null ? ex.getCause().getMessage() : ex.getMessage();
                    delegateError.compareAndSet(null, msg != null ? msg : ex.getClass().getSimpleName());
                    LOGGER.warn("Mixin retransform delegate warning for {}: {}", dotName, msg);
                    return null;
                }
            }
        };

        inst.addTransformer(transformer, true);
        String targetSummary = summarizeTargetClasses(targetClassNames);
        try {
            inst.retransformClasses(matched.toArray(new Class<?>[0]));
            if (delegateError.get() != null) {
                return new RetransformResult(
                    false,
                    delegateError.get()
                );
            }
            if (transformedCount.get() == 0) {
                return new RetransformResult(
                    false,
                    "Mixin belum dapat mengubah kelas aktif (" + targetSummary + ")"
                );
            }
            if (enhancedJvm) {
                return new RetransformResult(
                    true,
                    "JBR DCEVM retransform sukses untuk " + transformedCount.get() + " kelas"
                );
            }
            return new RetransformResult(
                true,
                "ASM NestMate hot-swap sukses (" + transformedCount.get() + " kelas, "
                    + outlinedMethodsTotal.get() + " method, " + offloadedFieldsTotal.get() + " field)"
            );
        } catch (UnsupportedOperationException ex) {
            return new RetransformResult(
                false,
                "Mod mengubah struktur kelas inti aktif (" + targetSummary + ") — aktifkan True Hot-Swap JBR atau klik Relaunch MC"
            );
        } catch (Throwable ex) {
            return new RetransformResult(false, "Retransform gagal (" + targetSummary + "): " + ex.getMessage());
        } finally {
            inst.removeTransformer(transformer);
        }
    }

    public static String summarizeTargetClasses(Set<String> targetClassNames) {
        if (targetClassNames == null || targetClassNames.isEmpty()) {
            return "kelas inti";
        }
        List<String> simpleNames = new java.util.ArrayList<>();
        for (String fullName : targetClassNames) {
            if (fullName == null || fullName.isBlank()) continue;
            int idx = fullName.lastIndexOf('.');
            simpleNames.add(idx >= 0 ? fullName.substring(idx + 1) : fullName);
        }
        if (simpleNames.isEmpty()) {
            return "kelas inti";
        }
        if (simpleNames.size() <= 2) {
            return String.join(", ", simpleNames);
        }
        return simpleNames.get(0) + ", " + simpleNames.get(1) + " (+" + (simpleNames.size() - 2) + " lainnya)";
    }

    public static String resolveJavaExecutable(boolean preferWindowless) {
        boolean isWindows = System.getProperty("os.name", "").toLowerCase().contains("win");
        String binName = isWindows ? (preferWindowless ? "javaw.exe" : "java.exe") : "java";
        Path candidate = Path.of(System.getProperty("java.home"), "bin", binName);
        if (Files.isRegularFile(candidate)) {
            return candidate.toAbsolutePath().toString();
        }
        return ProcessHandle.current().info().command().orElse(binName);
    }

    public static void main(String[] args) {
        AgentAttachHelper.main(args);
    }
}
