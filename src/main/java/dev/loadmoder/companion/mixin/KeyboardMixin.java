package dev.loadmoder.companion.mixin;

import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import net.minecraft.client.Keyboard;
import org.lwjgl.glfw.GLFW;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Keyboard.class)
public abstract class KeyboardMixin {
    @Inject(method = "onKey", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onKey(long window, int key, int scancode, int action, int modifiers, CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null) {
            return;
        }

        if (action == GLFW.GLFW_PRESS && key == GLFW.GLFW_KEY_TAB && (modifiers & GLFW.GLFW_MOD_SHIFT) != 0) {
            mod.toggleOverlay();
            ci.cancel();
            return;
        }

        if (!mod.isOverlayVisible()) {
            return;
        }

        if (action == GLFW.GLFW_PRESS && key == GLFW.GLFW_KEY_ESCAPE) {
            mod.setOverlayVisible(false);
            ci.cancel();
            return;
        }

        String keyCode = mapGlfwKey(key);
        if (keyCode != null && mod.getBridgeClient() != null) {
            String eventType = action == GLFW.GLFW_RELEASE ? "keyUp" : "keyDown";
            mod.getBridgeClient().sendText(OverlayProtocol.buildKeyMessage(eventType, keyCode));
        }
        ci.cancel();
    }

    @Inject(method = "onChar", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onChar(long window, int codePoint, int modifiers, CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || !mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        String ch = new String(Character.toChars(codePoint));
        mod.getBridgeClient().sendText(OverlayProtocol.buildKeyMessage("char", ch));
        ci.cancel();
    }

    private static String mapGlfwKey(int key) {
        return switch (key) {
            case GLFW.GLFW_KEY_BACKSPACE -> "Backspace";
            case GLFW.GLFW_KEY_ENTER, GLFW.GLFW_KEY_KP_ENTER -> "Enter";
            case GLFW.GLFW_KEY_DELETE -> "Delete";
            case GLFW.GLFW_KEY_LEFT -> "Left";
            case GLFW.GLFW_KEY_RIGHT -> "Right";
            case GLFW.GLFW_KEY_UP -> "Up";
            case GLFW.GLFW_KEY_DOWN -> "Down";
            case GLFW.GLFW_KEY_HOME -> "Home";
            case GLFW.GLFW_KEY_END -> "End";
            case GLFW.GLFW_KEY_SPACE -> "Space";
            default -> {
                String name = GLFW.glfwGetKeyName(key, 0);
                yield name != null ? name : null;
            }
        };
    }
}
