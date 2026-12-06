package dev.loadmoder.companion.mixin;

import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.Mouse;
import org.lwjgl.glfw.GLFW;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Mouse.class)
public abstract class MouseMixin {
    @Shadow
    @Final
    private MinecraftClient client;

    @Shadow
    private double x;

    @Shadow
    private double y;

    @Inject(method = "onCursorPos", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onCursorPos(long window, double xpos, double ypos, CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || !mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        this.x = xpos;
        this.y = ypos;
        int sx = toScaledX(xpos);
        int sy = toScaledY(ypos);
        mod.getBridgeClient().sendText(OverlayProtocol.buildMouseMoveMessage(sx, sy));
        ci.cancel();
    }

    @Inject(method = "onMouseButton", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onMouseButton(long window, int button, int action, int mods, CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || !mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        boolean down = action == GLFW.GLFW_PRESS;
        String btn = switch (button) {
            case GLFW.GLFW_MOUSE_BUTTON_RIGHT -> "right";
            case GLFW.GLFW_MOUSE_BUTTON_MIDDLE -> "middle";
            default -> "left";
        };
        mod.getBridgeClient().sendText(
            OverlayProtocol.buildMouseButtonMessage(down, toScaledX(this.x), toScaledY(this.y), btn, 1)
        );
        ci.cancel();
    }

    @Inject(method = "onMouseScroll", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onMouseScroll(long window, double horizontal, double vertical, CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || !mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        mod.getBridgeClient().sendText(
            OverlayProtocol.buildMouseWheelMessage(toScaledX(this.x), toScaledY(this.y), horizontal, vertical)
        );
        ci.cancel();
    }

    private int toScaledX(double rawX) {
        double scale = client.getWindow().getScaleFactor();
        return (int) Math.round(rawX / Math.max(1.0, scale));
    }

    private int toScaledY(double rawY) {
        double scale = client.getWindow().getScaleFactor();
        return (int) Math.round(rawY / Math.max(1.0, scale));
    }
}
