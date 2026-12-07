package dev.loadmoder.companion.hotswap;

//? if fabric {
import net.fabricmc.loader.api.entrypoint.PreLaunchEntrypoint;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Clean-room Milestone 1 preLaunch entrypoint reserving the instrumentation hook point
 * for Milestone 2 (Homescreen-only mod JAR hot-swap & classloader delegation).
 */
public final class PreLaunchHook implements PreLaunchEntrypoint {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static final AtomicBoolean INITIALIZED = new AtomicBoolean(false);

    @Override
    public void onPreLaunch() {
        if (INITIALIZED.compareAndSet(false, true)) {
            LOGGER.info("LoadModer Companion preLaunch hook initialized (Milestone 1).");
        }
    }

    public static boolean isInitialized() {
        return INITIALIZED.get();
    }
}
//?} else {
/*public final class PreLaunchHook {
    private PreLaunchHook() {}

    public static boolean isInitialized() {
        return false;
    }
}*/
//?}
