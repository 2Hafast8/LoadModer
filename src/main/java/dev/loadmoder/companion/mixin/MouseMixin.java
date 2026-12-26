package dev.loadmoder.companion.mixin;

import com.mojang.blaze3d.platform.InputConstants;
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import net.minecraft.client.Minecraft;
import net.minecraft.client.MouseHandler;
//? if >=26.1 {
import net.minecraft.client.input.MouseButtonInfo;
//?}
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(MouseHandler.class)
public abstract class MouseMixin {
    /** 4ms (~250 Hz) coalescing prevents 1000-8000 Hz gaming mice from flooding the WebSocket queue. */
    @Unique
    private static final long LOADMODER_MIN_MOVE_INTERVAL_NANOS = 4_000_000L;

    @Shadow
    @Final
    private Minecraft minecraft;

    @Shadow
    private double xpos;

    @Shadow
    private double ypos;

    @Unique
    private long loadmoder$lastMoveSentNanos = 0L;

    @Unique
    private boolean loadmoder$hasPendingMove = false;

    @Unique
    private double loadmoder$pendingMoveX = 0.0;

    @Unique
    private double loadmoder$pendingMoveY = 0.0;

    @Unique
    private long loadmoder$lastClickTimeNanos = 0L;

    @Unique
    private int loadmoder$lastClickButton = -1;

    @Unique
    private double loadmoder$lastClickX = 0.0;

    @Unique
    private double loadmoder$lastClickY = 0.0;

    @Unique
    private int loadmoder$clickCount = 1;

    //? if >=26.1 {
    @Inject(method = "onMove", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onMove(long window, double x, double y, double dx, double dy, CallbackInfo ci) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null) {
            return;
        }
        if (!mod.isOverlayVisible() && mod.isRadialWheelHeld()) {
            this.xpos = x;
            this.ypos = y;
            mod.updateRadialCursor(minecraft, x, y);
            ci.cancel();
            return;
        }
        if (!mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        this.xpos = x;
        this.ypos = y;
        if (!mod.isNativeOverlayActive()) {
            loadmoder$dispatchCoalescedMove(mod, x, y);
        }
        ci.cancel();
    }

    @Inject(method = "onButton", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onButton(long window, MouseButtonInfo buttonInfo, int action, CallbackInfo ci) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null) {
            return;
        }
        if (!mod.isOverlayVisible() && mod.isRadialWheelHeld()) {
            if (action == InputConstants.PRESS && buttonInfo.button() == InputConstants.MOUSE_BUTTON_LEFT) {
                mod.handleRadialLeftClick(minecraft);
            }
            ci.cancel();
            return;
        }
        if (!mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        if (mod.isNativeOverlayActive()) {
            ci.cancel();
            return;
        }
        loadmoder$flushPendingMove(mod);
        boolean down = action == InputConstants.PRESS;
        int rawBtn = buttonInfo.button();
        int clicks = loadmoder$resolveClickCount(down, rawBtn, this.xpos, this.ypos);
        String btn = mapButton(rawBtn);
        mod.getBridgeClient().sendText(
            OverlayProtocol.buildMouseButtonMessage(
                down,
                (int) Math.round(this.xpos),
                (int) Math.round(this.ypos),
                normX(this.xpos),
                normY(this.ypos),
                btn,
                clicks
            )
        );
        ci.cancel();
    }
    //?} else {
    /*@Inject(method = "onMove", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onMove(long window, double x, double y, CallbackInfo ci) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null) {
            return;
        }
        if (!mod.isOverlayVisible() && mod.isRadialWheelHeld()) {
            this.xpos = x;
            this.ypos = y;
            mod.updateRadialCursor(minecraft, x, y);
            ci.cancel();
            return;
        }
        if (!mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        this.xpos = x;
        this.ypos = y;
        if (!mod.isNativeOverlayActive()) {
            loadmoder$dispatchCoalescedMove(mod, x, y);
        }
        ci.cancel();
    }

    @Inject(method = "onPress", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onPress(long window, int button, int action, int mods, CallbackInfo ci) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null) {
            return;
        }
        if (!mod.isOverlayVisible() && mod.isRadialWheelHeld()) {
            if (action == InputConstants.PRESS && button == InputConstants.MOUSE_BUTTON_LEFT) {
                mod.handleRadialLeftClick(minecraft);
            }
            ci.cancel();
            return;
        }
        if (!mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        if (mod.isNativeOverlayActive()) {
            ci.cancel();
            return;
        }
        loadmoder$flushPendingMove(mod);
        boolean down = action == InputConstants.PRESS;
        int clicks = loadmoder$resolveClickCount(down, button, this.xpos, this.ypos);
        String btn = mapButton(button);
        mod.getBridgeClient().sendText(
            OverlayProtocol.buildMouseButtonMessage(
                down,
                (int) Math.round(this.xpos),
                (int) Math.round(this.ypos),
                normX(this.xpos),
                normY(this.ypos),
                btn,
                clicks
            )
        );
        ci.cancel();
    }*/
    //?}

    @Inject(method = "onScroll", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onScroll(long window, double horizontal, double vertical, CallbackInfo ci) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null) {
            return;
        }
        if (!mod.isOverlayVisible() && mod.isRadialWheelHeld()) {
            ci.cancel();
            return;
        }
        if (!mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        if (mod.isNativeOverlayActive()) {
            ci.cancel();
            return;
        }
        loadmoder$flushPendingMove(mod);
        mod.getBridgeClient().sendText(
            OverlayProtocol.buildMouseWheelMessage(
                (int) Math.round(this.xpos),
                (int) Math.round(this.ypos),
                normX(this.xpos),
                normY(this.ypos),
                horizontal,
                vertical
            )
        );
        ci.cancel();
    }

    @Unique
    private void loadmoder$dispatchCoalescedMove(LoadModerCompanionMod mod, double x, double y) {
        long now = System.nanoTime();
        if (now - this.loadmoder$lastMoveSentNanos >= LOADMODER_MIN_MOVE_INTERVAL_NANOS) {
            this.loadmoder$lastMoveSentNanos = now;
            this.loadmoder$hasPendingMove = false;
            mod.getBridgeClient().sendText(
                OverlayProtocol.buildMouseMoveMessage((int) Math.round(x), (int) Math.round(y), normX(x), normY(y))
            );
        } else {
            this.loadmoder$pendingMoveX = x;
            this.loadmoder$pendingMoveY = y;
            this.loadmoder$hasPendingMove = true;
        }
    }

    @Unique
    private void loadmoder$flushPendingMove(LoadModerCompanionMod mod) {
        if (!this.loadmoder$hasPendingMove) {
            return;
        }
        this.loadmoder$hasPendingMove = false;
        this.loadmoder$lastMoveSentNanos = System.nanoTime();
        double x = this.loadmoder$pendingMoveX;
        double y = this.loadmoder$pendingMoveY;
        mod.getBridgeClient().sendText(
            OverlayProtocol.buildMouseMoveMessage((int) Math.round(x), (int) Math.round(y), normX(x), normY(y))
        );
    }

    @Unique
    private int loadmoder$resolveClickCount(boolean down, int button, double x, double y) {
        if (!down) {
            return Math.max(1, this.loadmoder$clickCount);
        }
        long now = System.nanoTime();
        boolean withinTime = (now - this.loadmoder$lastClickTimeNanos) <= 400_000_000L;
        boolean sameButton = button == this.loadmoder$lastClickButton;
        double dx = x - this.loadmoder$lastClickX;
        double dy = y - this.loadmoder$lastClickY;
        boolean withinDist = (dx * dx + dy * dy) <= 36.0;
        if (withinTime && sameButton && withinDist) {
            this.loadmoder$clickCount = Math.min(3, this.loadmoder$clickCount + 1);
        } else {
            this.loadmoder$clickCount = 1;
        }
        this.loadmoder$lastClickTimeNanos = now;
        this.loadmoder$lastClickButton = button;
        this.loadmoder$lastClickX = x;
        this.loadmoder$lastClickY = y;
        return this.loadmoder$clickCount;
    }

    @Unique
    private static String mapButton(int button) {
        if (button == InputConstants.MOUSE_BUTTON_RIGHT) {
            return "right";
        }
        if (button == InputConstants.MOUSE_BUTTON_MIDDLE) {
            return "middle";
        }
        return "left";
    }

    @Unique
    private double normX(double rawX) {
        if (minecraft == null || minecraft.getWindow() == null) return 0.0;
        int screenW = Math.max(1, minecraft.getWindow().getScreenWidth());
        return Math.max(0.0, Math.min(1.0, rawX / (double) screenW));
    }

    @Unique
    private double normY(double rawY) {
        if (minecraft == null || minecraft.getWindow() == null) return 0.0;
        int screenH = Math.max(1, minecraft.getWindow().getScreenHeight());
        return Math.max(0.0, Math.min(1.0, rawY / (double) screenH));
    }
}
