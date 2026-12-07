package dev.loadmoder.companion.bridge;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Enforces context-safe runtime operations:
 * - Shaders and resource packs always reload live without restart.
 * - Mod JAR hot-swap is only permitted on the Homescreen (client.world == null);
 *   actions requested while In-World are staged and flushed upon returning to Homescreen.
 */
public final class GameContextGuard {
    public enum ContextMode {
        HOMESCREEN,
        IN_WORLD
    }

    public enum ModDispatchDecision {
        APPLY_NOW,
        STAGED_FOR_HOMESCREEN
    }

    public record PendingModAction(
        String id,
        String action,
        String target,
        List<String> targetPaths,
        String oldTargetPath,
        boolean enable
    ) {
        public PendingModAction(String id, String action, String target, List<String> targetPaths, boolean enable) {
            this(id, action, target, targetPaths, null, enable);
        }

        public PendingModAction(String id, String action, String target, boolean enable) {
            this(id, action, target, List.of(), null, enable);
        }
    }

    private ContextMode mode = ContextMode.HOMESCREEN;
    private final List<PendingModAction> stagedQueue = new ArrayList<>();

    public synchronized ContextMode getMode() {
        return mode;
    }

    public synchronized boolean canApplyModHotswapNow() {
        return mode == ContextMode.HOMESCREEN;
    }

    public boolean canReloadAssetsLive(String assetType) {
        return "shader".equals(assetType) || "resourcepack".equals(assetType) || "all".equals(assetType);
    }

    public synchronized ModDispatchDecision evaluateModAction(PendingModAction action) {
        if (mode == ContextMode.HOMESCREEN) {
            return ModDispatchDecision.APPLY_NOW;
        }
        stagedQueue.add(action);
        return ModDispatchDecision.STAGED_FOR_HOMESCREEN;
    }

    /**
     * Updates the current Minecraft context. Returns any staged mod actions ready to flush
     * when transitioning from IN_WORLD back to HOMESCREEN.
     */
    public synchronized List<PendingModAction> updateMode(ContextMode nextMode) {
        ContextMode previous = this.mode;
        this.mode = nextMode;

        if (previous == ContextMode.IN_WORLD && nextMode == ContextMode.HOMESCREEN && !stagedQueue.isEmpty()) {
            List<PendingModAction> ready = new ArrayList<>(stagedQueue);
            stagedQueue.clear();
            return ready;
        }
        return Collections.emptyList();
    }

    public synchronized List<PendingModAction> getStagedQueue() {
        return List.copyOf(stagedQueue);
    }
}
