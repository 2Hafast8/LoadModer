package dev.loadmoder.companion;

import dev.loadmoder.companion.hotswap.AgentAttachHelper;
import dev.loadmoder.companion.hotswap.HotSwapAgent;
import dev.loadmoder.companion.hotswap.RuntimeRelauncher;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.Attributes;
import java.util.jar.JarFile;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RuntimeRelauncherTest {
    @TempDir
    Path tempDir;

    @Test
    void buildsCleanRelaunchCommandAndFiltersJdwpAgent() {
        List<String> cmd = RuntimeRelauncher.buildRelaunchCommand(
            "C:\\Program Files\\Java\\jdk-25\\bin\\javaw.exe",
            List.of("-Xmx4G", "-agentlib:jdwp=transport=dt_socket", "-Dfabric.debug=false"),
            "C:\\mc\\fabric-loader.jar;C:\\mc\\knot.jar",
            "net.fabricmc.loader.impl.launch.knot.KnotClient",
            new String[]{"--username", "Player One", "--version", "26.3"}
        );

        assertEquals("C:\\Program Files\\Java\\jdk-25\\bin\\javaw.exe", cmd.get(0));
        assertTrue(cmd.contains("-Xmx4G"));
        assertTrue(cmd.contains("-Dfabric.debug=false"));
        assertFalse(cmd.stream().anyMatch(arg -> arg.startsWith("-agentlib:jdwp")));
        assertTrue(cmd.contains("-cp"));
        assertTrue(cmd.contains("net.fabricmc.loader.impl.launch.knot.KnotClient"));
        assertTrue(cmd.contains("Player One"));
    }

    @Test
    void persistsAndReadsCommandFilePreservingSpaces() throws IOException {
        Path cmdFile = tempDir.resolve("relaunch.txt");
        List<String> expected = List.of(
            "C:\\Program Files\\Java\\jdk-25\\bin\\javaw.exe",
            "-Xmx2G",
            "--gameDir",
            "C:\\Users\\Test User\\AppData\\Roaming\\.minecraft"
        );
        RuntimeRelauncher.writeCommandFile(cmdFile, expected);
        assertEquals(expected, RuntimeRelauncher.readCommandFile(cmdFile));
    }

    @Test
    void generatesValidInstrumentationAgentJarWithRetransformManifest() throws IOException {
        Path agentJar = HotSwapAgent.ensureAgentJar(tempDir.resolve("test-agent.jar"));
        try (JarFile jf = new JarFile(agentJar.toFile())) {
            Attributes attrs = jf.getManifest().getMainAttributes();
            assertEquals(AgentAttachHelper.class.getName(), attrs.getValue("Agent-Class"));
            assertEquals("true", attrs.getValue("Can-Retransform-Classes"));
            assertEquals("true", attrs.getValue("Can-Redefine-Classes"));
            assertNotNull(jf.getEntry("dev/loadmoder/companion/hotswap/AgentAttachHelper.class"));
            assertNotNull(jf.getEntry("dev/loadmoder/companion/hotswap/RelaunchProcessHelper.class"));
        }
    }

    @Test
    void summarizesMixinTargetClassesConcisely() {
        java.util.Set<String> targets = new java.util.LinkedHashSet<>(List.of(
            "net.minecraft.client.gui.screens.Screen",
            "net.minecraft.client.Minecraft",
            "net.minecraft.client.Options",
            "net.minecraft.client.KeyboardHandler"
        ));
        assertEquals("Screen, Minecraft (+2 lainnya)", HotSwapAgent.summarizeTargetClasses(targets));
    }
}
