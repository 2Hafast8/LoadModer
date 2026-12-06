package dev.loadmoder.companion.mixin;

import dev.loadmoder.companion.LoadModerCompanionMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.GameRenderer;
import net.minecraft.client.render.VertexConsumerProvider;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(GameRenderer.class)
public abstract class GameRendererMixin {
    @Shadow
    @Final
    MinecraftClient client;

    @Inject(method = "render", at = @At("TAIL"))
    private void loadmoder$renderOverlay(CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || !mod.isOverlayVisible() || client == null) {
            return;
        }
        VertexConsumerProvider.Immediate consumers = client.getBufferBuilders().getEntityVertexConsumers();
        DrawContext drawContext = new DrawContext(client, consumers);
        mod.getRenderer().render(client, drawContext);
        drawContext.draw();
    }
}
