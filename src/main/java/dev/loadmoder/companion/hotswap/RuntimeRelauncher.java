package dev.loadmoder.companion.hotswap;

import dev.loadmoder.companion.bridge.OverlayBridgeClient;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.platform.PlatformBridge;
import net.minecraft.client.Minecraft;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * 3A automatic relauncher: captures current JVM flags, classpath, entrypoint, and Fabric launch arguments.
 * Primary path delegates relaunch + locked-JAR swap to LoadModer Desktop over WebSocket;
 * fallback spawns the pure-JDK RelaunchProcessHelper (zero slf4j/Minecraft imports) with an @argfile.
 */
public final class RuntimeRelauncher {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    public record LaunchSpec(
        long pid,
        String javaExe,
        List<String> vmArgs,
        String classPath,
        String mainClass,
        List<String> gameArgs,
        String workDir
    ) {}

    private RuntimeRelauncher() {}

    public static List<String> buildRelaunchCommand(
        String javaExecutable,
        List<String> vmArgs,
        String classPath,
        String mainClass,
        String[] gameArgs
    ) {
        List<String> cmd = new ArrayList<>();
        cmd.add(javaExecutable);
        if (vmArgs != null) {
            for (String arg : vmArgs) {
                if (arg != null && !arg.isBlank() && !arg.startsWith("-agentlib:jdwp")) {
                    cmd.add(arg);
                }
            }
        }
        if (classPath != null && !classPath.isBlank()) {
            cmd.add("-cp");
            cmd.add(classPath);
        }
        cmd.add(mainClass);
        if (gameArgs != null) {
            cmd.addAll(Arrays.asList(gameArgs));
        }
        return cmd;
    }

    public static String resolveMainClass() {
        String sunCmd = System.getProperty("sun.java.command", "").trim();
        if (!sunCmd.isEmpty()) {
            String first = sunCmd.split("\\s+")[0];
            if (first.contains(".") && !first.endsWith(".jar")) {
                return first;
            }
        }
        return PlatformBridge.defaultMainClass();
    }

    public static void writeCommandFile(Path file, List<String> command) throws IOException {
        Files.createDirectories(file.getParent());
        Files.write(file, command, StandardCharsets.UTF_8);
    }

    public static List<String> readCommandFile(Path file) throws IOException {
        return Files.readAllLines(file, StandardCharsets.UTF_8);
    }

    public static LaunchSpec captureLaunchSpec() {
        String javaExe = HotSwapAgent.resolveJavaExecutable(true);
        List<String> rawVmArgs = ManagementFactory.getRuntimeMXBean().getInputArguments();
        List<String> vmArgs = new ArrayList<>();
        if (rawVmArgs != null) {
            for (String arg : rawVmArgs) {
                if (arg != null && !arg.isBlank() && !arg.startsWith("-agentlib:jdwp")) {
                    vmArgs.add(arg);
                }
            }
        }
        String classPath = System.getProperty("java.class.path", "");
        String mainClass = resolveMainClass();
        String[] rawGameArgs = PlatformBridge.getLaunchArguments();
        List<String> gameArgs = rawGameArgs != null ? Arrays.asList(rawGameArgs) : List.of();
        Path launchDir = PlatformBridge.getLaunchDirectory();

        return new LaunchSpec(
            ProcessHandle.current().pid(),
            javaExe,
            vmArgs,
            classPath,
            mainClass,
            gameArgs,
            launchDir.toAbsolutePath().toString()
        );
    }

    /**
     * Triggers an automatic clean shutdown and relaunch of the running Minecraft client.
     * Prefers delegating to LoadModer Desktop so locked JAR operations can complete before relaunch.
     */
    public static boolean triggerAutoRelaunch(Minecraft client, OverlayBridgeClient bridgeClient) {
        if (client == null) {
            return false;
        }
        try {
            LaunchSpec spec = captureLaunchSpec();
            if (bridgeClient != null && bridgeClient.isConnected()) {
                bridgeClient.sendText(OverlayProtocol.buildRelaunchSpecMessage(spec));
                LOGGER.info("Dispatched relaunch spec (PID {}) to LoadModer Desktop; stopping client cleanly.", spec.pid());
                // Short delay allows WebSocket frame flush before stopping client
                Thread stopper = new Thread(() -> {
                    try {
                        Thread.sleep(180);
                    } catch (InterruptedException ignored) {
                    }
                    client.execute(client::stop);
                }, "loadmoder-relaunch-stop");
                stopper.setDaemon(true);
                stopper.start();
                return true;
            }

            // Fallback when bridge is unavailable: spawn zero-dependency RelaunchProcessHelper with @argfile
            return triggerFallbackHelperRelaunch(client, spec);
        } catch (Throwable ex) {
            LOGGER.error("Failed to schedule automatic Minecraft relaunch", ex);
            return false;
        }
    }

    public static boolean triggerAutoRelaunch(Minecraft client) {
        return triggerAutoRelaunch(client, null);
    }

    private static boolean triggerFallbackHelperRelaunch(Minecraft client, LaunchSpec spec) throws IOException {
        Path baseDir = Path.of(System.getProperty("user.home"), ".loadmoder");
        Files.createDirectories(baseDir);

        Path argFile = baseDir.resolve("relaunch-args-" + spec.pid() + ".txt");
        StringBuilder sb = new StringBuilder();
        for (String arg : spec.vmArgs()) {
            sb.append(quoteForArgFile(arg)).append('\n');
        }
        if (spec.classPath() != null && !spec.classPath().isBlank()) {
            sb.append("-cp\n").append(quoteForArgFile(spec.classPath())).append('\n');
        }
        Files.writeString(argFile, sb.toString(), StandardCharsets.UTF_8);

        List<String> relaunchCmd = new ArrayList<>();
        relaunchCmd.add(spec.javaExe());
        relaunchCmd.add("@" + argFile.toAbsolutePath());
        relaunchCmd.add(spec.mainClass());
        relaunchCmd.addAll(spec.gameArgs());

        Path cmdFile = baseDir.resolve("relaunch-command-" + spec.pid() + ".txt");
        writeCommandFile(cmdFile, relaunchCmd);

        Path helperJar = HotSwapAgent.ensureAgentJar(HotSwapAgent.defaultAgentJarPath());
        String helperJava = HotSwapAgent.resolveJavaExecutable(true);

        new ProcessBuilder(
            helperJava,
            "-cp",
            helperJar.toAbsolutePath().toString(),
            RelaunchProcessHelper.class.getName(),
            String.valueOf(spec.pid()),
            spec.workDir(),
            cmdFile.toAbsolutePath().toString()
        ).start();

        LOGGER.info("Scheduled fallback RelaunchProcessHelper; stopping current client cleanly.");
        client.execute(client::stop);
        return true;
    }

    private static String quoteForArgFile(String token) {
        String escaped = token.replace("\\", "\\\\").replace("\"", "\\\"");
        return "\"" + escaped + "\"";
    }
}
