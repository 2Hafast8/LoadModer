package dev.loadmoder.companion.mixin;

//? if fabric && >=26.1 {
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.hotswap.RuntimeModHotSwapper;
import net.minecraft.client.KeyMapping;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.List;

import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingContext;
import net.fabricmc.fabric.impl.client.keymapping.KeyMappingExtensions;
import net.fabricmc.fabric.impl.client.keymapping.KeyMappingRegistryImpl;

@Pseudo
@Mixin(value = KeyMappingRegistryImpl.class, remap = false)
public abstract class KeyMappingBypassMixin {
    @Shadow
    @Final
    private static List<KeyMapping> MODDED_KEY_BINDINGS;

    @Inject(method = "registerKeyMapping", at = @At("HEAD"), cancellable = true, require = 0)
    private static void loadmoder$allowHotSwapKeyMapping(
        KeyMapping keyMapping,
        KeyMappingContext context,
        CallbackInfoReturnable<KeyMapping> cir
    ) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive() || !RuntimeModHotSwapper.isHotSwapping()) {
            return;
        }
        if (context != null && keyMapping instanceof KeyMappingExtensions ext) {
            ext.fabric_setContext(context);
        }
        boolean duplicate = MODDED_KEY_BINDINGS.stream().anyMatch(
            existing -> existing == keyMapping || existing.getName().equals(keyMapping.getName())
        );
        if (!duplicate) {
            MODDED_KEY_BINDINGS.add(keyMapping);
        }
        cir.setReturnValue(keyMapping);
    }
}
//?} elif fabric {
/*import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.hotswap.RuntimeModHotSwapper;
import net.minecraft.client.KeyMapping;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.util.List;

import net.fabricmc.fabric.impl.client.keybinding.KeyBindingRegistryImpl;

@Pseudo
@Mixin(value = KeyBindingRegistryImpl.class, remap = false)
public abstract class KeyMappingBypassMixin {
    @Shadow
    @Final
    private static List<KeyMapping> MODDED_KEY_BINDINGS;

    @Inject(method = "registerKeyBinding", at = @At("HEAD"), cancellable = true, require = 0)
    private static void loadmoder$allowHotSwapKeyBinding(
        KeyMapping keyMapping,
        CallbackInfoReturnable<KeyMapping> cir
    ) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive() || !RuntimeModHotSwapper.isHotSwapping()) {
            return;
        }
        boolean duplicate = MODDED_KEY_BINDINGS.stream().anyMatch(
            existing -> existing == keyMapping || existing.getName().equals(keyMapping.getName())
        );
        if (!duplicate) {
            MODDED_KEY_BINDINGS.add(keyMapping);
        }
        cir.setReturnValue(keyMapping);
    }
}*/
//?} else {
/*import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;

@Pseudo
@Mixin(targets = "dev.loadmoder.companion.hotswap.AgentAttachHelper", remap = false)
public abstract class KeyMappingBypassMixin {
}*/
//?}
