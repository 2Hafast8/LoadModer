package dev.loadmoder.companion.hotswap;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.TimeUnit;

/**
 * Pure JDK-only detached relaunch fallback helper packaged into loadmoder-agent.jar.
 * MUST NOT import slf4j, Minecraft, or FabricLoader so child JVMs start cleanly without extra classpath jars.
 */
public final class RelaunchProcessHelper {
    private RelaunchProcessHelper() {}

    public static void main(String[] args) {
        if (args.length < 3) {
            return;
        }
        long oldPid = Long.parseLong(args[0]);
        Path workDir = Path.of(args[1]);
        Path cmdFile = Path.of(args[2]);

        try {
            Optional<ProcessHandle> oldProcess = ProcessHandle.of(oldPid);
            if (oldProcess.isPresent()) {
                try {
                    oldProcess.get().onExit().get(25, TimeUnit.SECONDS);
                } catch (Exception ignored) {
                }
            }
            Thread.sleep(600);

            List<String> command = Files.readAllLines(cmdFile, StandardCharsets.UTF_8);
            Files.deleteIfExists(cmdFile);
            if (!command.isEmpty()) {
                ProcessBuilder pb = new ProcessBuilder(command);
                if (Files.isDirectory(workDir)) {
                    pb.directory(workDir.toFile());
                }
                pb.start();
            }
        } catch (Throwable ex) {
            System.err.println("Relaunch helper error: " + ex.getMessage());
        }
    }
}
