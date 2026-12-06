package dev.loadmoder.companion;

import dev.loadmoder.companion.bridge.GameContextGuard;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GameContextGuardTest {
    @Test
    void alwaysAllowsLiveShaderAndResourcePackReload() {
        GameContextGuard guard = new GameContextGuard();
        assertTrue(guard.canReloadAssetsLive("shader"));
        assertTrue(guard.canReloadAssetsLive("resourcepack"));
        assertTrue(guard.canReloadAssetsLive("all"));

        guard.updateMode(GameContextGuard.ContextMode.IN_WORLD);
        assertTrue(guard.canReloadAssetsLive("shader"));
        assertTrue(guard.canReloadAssetsLive("resourcepack"));
        assertFalse(guard.canApplyModHotswapNow());
    }

    @Test
    void appliesModActionsAtHomescreenAndStagesWhileInWorld() {
        GameContextGuard guard = new GameContextGuard();

        GameContextGuard.PendingModAction sodium =
            new GameContextGuard.PendingModAction("1", "install", "sodium.jar", true);
        assertEquals(GameContextGuard.ModDispatchDecision.APPLY_NOW, guard.evaluateModAction(sodium));
        assertTrue(guard.getStagedQueue().isEmpty());

        guard.updateMode(GameContextGuard.ContextMode.IN_WORLD);
        GameContextGuard.PendingModAction lithium =
            new GameContextGuard.PendingModAction("2", "install", "lithium.jar", true);
        assertEquals(GameContextGuard.ModDispatchDecision.STAGED_FOR_HOMESCREEN, guard.evaluateModAction(lithium));
        assertEquals(1, guard.getStagedQueue().size());

        List<GameContextGuard.PendingModAction> flushed = guard.updateMode(GameContextGuard.ContextMode.HOMESCREEN);
        assertEquals(1, flushed.size());
        assertEquals("lithium.jar", flushed.get(0).target());
        assertTrue(guard.getStagedQueue().isEmpty());
    }
}
