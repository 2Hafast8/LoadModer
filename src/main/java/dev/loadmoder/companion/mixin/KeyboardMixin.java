package dev.loadmoder.companion.mixin;

import com.mojang.blaze3d.platform.InputConstants;
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.config.OverlayClientConfig;
import dev.loadmoder.companion.gui.LoadModerConfigScreen;
import net.minecraft.client.KeyboardHandler;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
//?}
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.ArrayList;
import java.util.List;

@Mixin(KeyboardHandler.class)
public abstract class KeyboardMixin {
    //? if >=26.1 {
    @Inject(method = "keyPress", at = @At("HEAD"), cancellable = true)
    private void loadmoder$keyPress(long window, int action, KeyEvent keyEvent, CallbackInfo ci) {
        List<String> mods = new ArrayList<>(3);
        if (keyEvent.hasShiftDown()) mods.add("shift");
        if (keyEvent.hasControlDown()) mods.add("control");
        if (keyEvent.hasAltDown()) mods.add("alt");
        handleKeyPress(
            keyEvent.key(),
            keyEvent.keycode(),
            action,
            keyEvent.hasShiftDown(),
            keyEvent.hasControlDown(),
            keyEvent.hasAltDown(),
            mods,
            ci
        );
    }

    @Inject(method = "charTyped", at = @At("HEAD"), cancellable = true)
    private void loadmoder$charTyped(long window, CharacterEvent charEvent, CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || !mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        mod.getBridgeClient().sendText(OverlayProtocol.buildKeyMessage("char", charEvent.codepointAsString()));
        ci.cancel();
    }
    //?} else {
    /*@Inject(method = "keyPress", at = @At("HEAD"), cancellable = true)
    private void loadmoder$keyPress(long window, int key, int scancode, int action, int modifiers, CallbackInfo ci) {
        List<String> mods = new ArrayList<>(3);
        boolean shiftDown = (modifiers & 1) != 0;
        boolean ctrlDown = (modifiers & 2) != 0;
        boolean altDown = (modifiers & 4) != 0;
        if (shiftDown) mods.add("shift");
        if (ctrlDown) mods.add("control");
        if (altDown) mods.add("alt");
        handleKeyPress(key, key, action, shiftDown, ctrlDown, altDown, mods, ci);
    }

    @Inject(method = "charTyped", at = @At("HEAD"), cancellable = true)
    private void loadmoder$charTyped(long window, int codePoint, int modifiers, CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || !mod.isOverlayVisible() || mod.getBridgeClient() == null) {
            return;
        }
        String ch = new String(Character.toChars(codePoint));
        mod.getBridgeClient().sendText(OverlayProtocol.buildKeyMessage("char", ch));
        ci.cancel();
    }*/
    //?}

    private static void handleKeyPress(
        int key,
        int asciiKeycode,
        int action,
        boolean shiftDown,
        boolean ctrlDown,
        boolean altDown,
        List<String> modifiers,
        CallbackInfo ci
    ) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null) {
            return;
        }

        // Let LoadModerConfigScreen capture custom keybinds cleanly without triggering overlay toggle
        Minecraft mc = Minecraft.getInstance();
        if (mc != null) {
            //? if >=26.1 {
            if (mc.gui != null && mc.gui.screen() instanceof LoadModerConfigScreen) {
                return;
            }
            //?} else {
            /*if (mc.screen instanceof LoadModerConfigScreen) {
                return;
            }*/
            //?}
        }

        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        if (action == InputConstants.PRESS && cfg.getKeybind().matches(key, shiftDown, ctrlDown, altDown)) {
            if (mod.isOverlayVisible() || (mod.isBridgeConnected() && cfg.isOverlayEnabled())) {
                mod.toggleOverlay();
                ci.cancel();
            }
            return;
        }

        if (!mod.isOverlayVisible()) {
            return;
        }

        if (action == InputConstants.PRESS && key == InputConstants.KEY_ESCAPE) {
            mod.setOverlayVisible(false);
            ci.cancel();
            return;
        }

        String keyCode = mapKey(key, asciiKeycode);
        if (keyCode != null && mod.getBridgeClient() != null) {
            String eventType = action == InputConstants.RELEASE ? "keyUp" : "keyDown";
            mod.getBridgeClient().sendText(OverlayProtocol.buildKeyMessage(eventType, keyCode, modifiers));
        }
        ci.cancel();
    }

    private static String mapKey(int key, int asciiKeycode) {
        return switch (key) {
            case InputConstants.KEY_BACKSPACE -> "Backspace";
            case InputConstants.KEY_RETURN, InputConstants.KEY_NUMPADENTER -> "Enter";
            case InputConstants.KEY_DELETE -> "Delete";
            case InputConstants.KEY_LEFT -> "Left";
            case InputConstants.KEY_RIGHT -> "Right";
            case InputConstants.KEY_UP -> "Up";
            case InputConstants.KEY_DOWN -> "Down";
            case InputConstants.KEY_HOME -> "Home";
            case InputConstants.KEY_END -> "End";
            case InputConstants.KEY_TAB -> "Tab";
            case InputConstants.KEY_SPACE -> "Space";
            default -> (asciiKeycode >= 33 && asciiKeycode <= 126) ? String.valueOf((char) asciiKeycode) : null;
        };
    }
}
