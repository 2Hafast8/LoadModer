package dev.loadmoder.companion.mixin;

import dev.loadmoder.companion.LoadModerCompanionMod;
import net.minecraft.client.gui.components.ChatComponent;
//? if >=26.1 {
import net.minecraft.client.multiplayer.chat.GuiMessageTag;
//?} else {
/*import net.minecraft.client.GuiMessageTag;*/
//?}
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MessageSignature;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ChatComponent.class)
public abstract class ChatComponentMixin {
    //? if >=26.1 {
    @Inject(method = "addClientSystemMessage", at = @At("HEAD"))
    private void loadmoder$onClientSystemMessage(Component message, CallbackInfo ci) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod != null && message != null) {
            mod.onClientChatRecorded(message.getString(), false);
        }
    }

    @Inject(method = "addPlayerMessage", at = @At("HEAD"))
    private void loadmoder$onPlayerMessage(
        Component message,
        MessageSignature signature,
        GuiMessageTag tag,
        CallbackInfo ci
    ) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod != null && message != null) {
            mod.onClientChatRecorded(message.getString(), true);
        }
    }
    //?} else {
    /*@Inject(
        method = "addMessage(Lnet/minecraft/network/chat/Component;Lnet/minecraft/network/chat/MessageSignature;Lnet/minecraft/client/GuiMessageTag;)V",
        at = @At("HEAD")
    )
    private void loadmoder$onAddMessage(
        Component message,
        MessageSignature signature,
        GuiMessageTag tag,
        CallbackInfo ci
    ) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod != null && message != null) {
            mod.onClientChatRecorded(message.getString(), signature != null);
        }
    }*/
    //?}
}
