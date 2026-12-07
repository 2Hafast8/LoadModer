package dev.loadmoder.companion.hotswap;

import java.lang.instrument.Instrumentation;
import java.lang.reflect.Method;

/**
 * Pure JDK-only helper packaged into loadmoder-agent.jar.
 * MUST NOT import slf4j, Minecraft, or FabricLoader so child helper JVMs never hit NoClassDefFoundError.
 */
public final class AgentAttachHelper {
    public static final String PROP_INSTRUMENTATION = "loadmoder.companion.instrumentation";

    private AgentAttachHelper() {}

    public static void premain(String agentArgs, Instrumentation inst) {
        agentmain(agentArgs, inst);
    }

    public static void agentmain(String agentArgs, Instrumentation inst) {
        if (inst != null) {
            System.getProperties().put(PROP_INSTRUMENTATION, inst);
        }
    }

    public static Instrumentation getInstrumentation() {
        Object obj = System.getProperties().get(PROP_INSTRUMENTATION);
        return (obj instanceof Instrumentation inst) ? inst : null;
    }

    public static void main(String[] args) {
        if (args.length < 2) {
            System.exit(1);
            return;
        }
        String targetPid = args[0];
        String agentJarPath = args[1];
        try {
            Class<?> vmClass = Class.forName("com.sun.tools.attach.VirtualMachine");
            Method attach = vmClass.getMethod("attach", String.class);
            Method loadAgent = vmClass.getMethod("loadAgent", String.class);
            Method detach = vmClass.getMethod("detach");

            Object vm = attach.invoke(null, targetPid);
            try {
                loadAgent.invoke(vm, agentJarPath);
            } finally {
                detach.invoke(vm);
            }
            System.exit(0);
        } catch (Throwable ex) {
            System.err.println("Attach failed: " + ex.getClass().getSimpleName() + ": " + ex.getMessage());
            System.exit(2);
        }
    }
}
