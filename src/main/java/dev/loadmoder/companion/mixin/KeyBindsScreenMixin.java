package dev.loadmoder.companion.mixin;

import com.mojang.blaze3d.platform.InputConstants;
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.config.ComboKeyMapping;
import dev.loadmoder.companion.config.LoadModerKeyMappings;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;
import net.minecraft.client.gui.screens.Screen;
//? if >=26.1 {
import net.minecraft.client.gui.screens.options.OptionsSubScreen;
import net.minecraft.client.gui.screens.options.controls.KeyBindsScreen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.util.Util;
//?} elif >=1.21 {
/*import net.minecraft.Util;
import net.minecraft.client.gui.screens.options.OptionsSubScreen;
import net.minecraft.client.gui.screens.options.controls.KeyBindsList;
import net.minecraft.client.gui.screens.options.controls.KeyBindsScreen;*/
//?} else {
/*import net.minecraft.Util;
import net.minecraft.client.gui.screens.OptionsSubScreen;
import net.minecraft.client.gui.screens.controls.KeyBindsList;
import net.minecraft.client.gui.screens.controls.KeyBindsScreen;*/
//?}
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Captures Modifier + Key combos and standalone modifier keys in Key Binds without overriding
 * keyReleased (avoiding Mixin conflicts with JEI / Controlling).
 */
@Mixin(KeyBindsScreen.class)
public abstract class KeyBindsScreenMixin extends OptionsSubScreen {
    @Shadow
    public KeyMapping selectedKey;

    @Shadow
    public long lastKeySelection;

    //? if >=26.1 {
    @Shadow
    public abstract void refreshKeybindLabels();
    //?} else {
    /*@Shadow
    private KeyBindsList keyBindsList;*/
    //?}

    protected KeyBindsScreenMixin(Screen parent, Options options, Component title) {
        super(parent, options, title);
    }

    //? if >=26.1 {
    @Inject(method = "keyPressed", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onKeyPressed(KeyEvent event, CallbackInfoReturnable<Boolean> cir) {
        if (!(this.selectedKey instanceof ComboKeyMapping combo)) {
            LoadModerKeyMappings.clearPendingStandaloneModifier();
            return;
        }
        int key = event.key();
        if (loadmoder$handleComboKeyPress(combo, key, event.hasShiftDown(), event.hasControlDown(), event.hasAltDown())) {
            cir.setReturnValue(true);
        }
    }
    //?} else {
    /*@Inject(method = "keyPressed", at = @At("HEAD"), cancellable = true)
    private void loadmoder$onKeyPressed(int keyCode, int scanCode, int modifiers, CallbackInfoReturnable<Boolean> cir) {
        if (!(this.selectedKey instanceof ComboKeyMapping combo)) {
            LoadModerKeyMappings.clearPendingStandaloneModifier();
            return;
        }
        boolean shiftDown = (modifiers & 1) != 0;
        boolean ctrlDown = (modifiers & 2) != 0;
        boolean altDown = (modifiers & 4) != 0;
        if (loadmoder$handleComboKeyPress(combo, keyCode, shiftDown, ctrlDown, altDown)) {
            cir.setReturnValue(true);
        }
    }*/
    //?}

    @Unique
    private boolean loadmoder$handleComboKeyPress(
        ComboKeyMapping combo,
        int keyCode,
        boolean shiftDown,
        boolean ctrlDown,
        boolean altDown
    ) {
        if (keyCode == InputConstants.KEY_ESCAPE) {
            LoadModerKeyMappings.clearPendingStandaloneModifier();
            combo.setKeyWithModifiers(InputConstants.UNKNOWN, false, false, false);
            loadmoder$finishSelection();
            return true;
        }

        // Wait on modifier press so player can hold Shift/Ctrl/Alt and press a second key for a combo
        if (ComboKeyMapping.isModifierKeyCode(keyCode)) {
            LoadModerKeyMappings.setPendingStandaloneModifier(combo, keyCode, this::loadmoder$finishSelection);
            return true;
        }

        LoadModerKeyMappings.clearPendingStandaloneModifier();
        InputConstants.Key bound = LoadModerKeyMappings.keyboardInputType().getOrCreate(keyCode);
        combo.setKeyWithModifiers(bound, shiftDown, ctrlDown, altDown);
        loadmoder$finishSelection();
        return true;
    }

    @Unique
    private void loadmoder$finishSelection() {
        this.selectedKey = null;
        this.lastKeySelection = Util.getMillis();
        KeyMapping.resetMapping();
        Minecraft mc = Minecraft.getInstance();
        if (mc != null && mc.options != null) {
            mc.options.save();
        }
        //? if >=26.1 {
        this.refreshKeybindLabels();
        //?} else {
        /*if (this.keyBindsList != null) {
            this.keyBindsList.resetMappingAndUpdateButtons();
        }
        try {
            Object altList = this.getClass().getMethod("getKeyBindsList").invoke(this);
            if (altList != null && altList != this.keyBindsList) {
                try {
                    altList.getClass().getMethod("resetMappingAndUpdateButtons").invoke(altList);
                } catch (NoSuchMethodException ignored) {
                    try {
                        altList.getClass().getMethod("refreshList").invoke(altList);
                    } catch (Throwable ignored2) {
                    }
                }
            }
        } catch (Throwable ignored) {
        }*/
        //?}
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod != null) {
            mod.syncKeybindsFromMinecraftControlsNow();
        }
    }
}
