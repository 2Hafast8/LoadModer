package dev.loadmoder.companion.mixin;

import dev.loadmoder.companion.LoadModerCompanionMod;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.state.GameRenderState;
//?} else {
/*import net.minecraft.client.gui.GuiGraphics;*/
//?}
import net.minecraft.client.renderer.GameRenderer;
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
    private Minecraft minecraft;

    //? if >=26.1 {
    @Shadow
    @Final
    private GameRenderState gameRenderState;

    @Inject(method = "extract", at = @At("TAIL"))
    private void loadmoder$extractOverlay(CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || minecraft == null) {
            return;
        }
        boolean showOverlay = mod.isOverlayVisible();
        boolean showPinnedHud = !showOverlay
            && !gameRenderState.guiRenderState.isHudHidden
            && mod.shouldRenderPinnedHud(minecraft);
        if (!showOverlay && !showPinnedHud) {
            return;
        }
        GuiGraphicsExtractor graphics = new GuiGraphicsExtractor(minecraft, gameRenderState.guiRenderState, 0, 0);
        graphics.nextStratum();
        if (showOverlay) {
            mod.getRenderer().render(minecraft, graphics);
        } else {
            mod.getRenderer().renderPinnedHud(
                minecraft,
                graphics,
                mod.getLatestTelemetry(),
                dev.loadmoder.companion.config.OverlayClientConfig.getInstance().getHudConfig()
            );
        }
    }
    //?} else {
    /*@Inject(method = "render", at = @At("TAIL"))
    private void loadmoder$renderOverlay(CallbackInfo ci) {
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || minecraft == null) {
            return;
        }
        boolean showOverlay = mod.isOverlayVisible();
        boolean showPinnedHud = !showOverlay && mod.shouldRenderPinnedHud(minecraft);
        if (!showOverlay && !showPinnedHud) {
            return;
        }
        GuiGraphics graphics = new GuiGraphics(minecraft, minecraft.renderBuffers().bufferSource());
        if (showOverlay) {
            mod.getRenderer().render(minecraft, graphics);
        } else {
            mod.getRenderer().renderPinnedHud(
                minecraft,
                graphics,
                mod.getLatestTelemetry(),
                dev.loadmoder.companion.config.OverlayClientConfig.getInstance().getHudConfig()
            );
        }
        graphics.flush();
    }*/
    //?}
}
