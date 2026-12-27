package dev.loadmoder.companion.mixin;

import dev.loadmoder.companion.LoadModerCompanionMod;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.state.GameRenderState;
//?} else {
/*import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.gui.GuiGraphics;
import org.joml.Matrix4f;
//? if >=1.21.2 {
import com.mojang.blaze3d.ProjectionType;
import org.joml.Matrix4fStack;
//?} elif >=1.21 {
import com.mojang.blaze3d.vertex.VertexSorting;
import org.joml.Matrix4fStack;
//?} else {
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexSorting;
//?}*/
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
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || minecraft == null || gameRenderState == null || gameRenderState.guiRenderState == null) {
            return;
        }
        boolean hudHidden = gameRenderState.guiRenderState.isHudHidden;
        mod.setLastHudHidden(hudHidden);
        boolean cleanCapture = mod.isCleanCaptureActive();
        boolean nativeOverlay = mod.isNativeOverlayActive();
        boolean showOverlay = mod.isOverlayVisible() && !cleanCapture && !nativeOverlay;
        boolean showRadial = !mod.isOverlayVisible() && mod.isRadialWheelHeld();
        boolean showPinnedHud = !mod.isOverlayVisible()
            && !cleanCapture
            && !hudHidden
            && mod.shouldRenderPinnedHud(minecraft);
        boolean showStreamChatHud = !mod.isOverlayVisible()
            && !cleanCapture
            && !hudHidden
            && mod.shouldRenderStreamChatHud(minecraft);
        boolean showVoiceHud = !mod.isOverlayVisible()
            && !cleanCapture
            && !hudHidden
            && mod.shouldRenderPinnedVoiceHud(minecraft);
        boolean showMusicHud = !mod.isOverlayVisible()
            && !cleanCapture
            && !hudHidden
            && mod.shouldRenderPinnedMusicHud(minecraft);
        boolean showWaypointHud = !mod.isOverlayVisible()
            && !cleanCapture
            && !hudHidden
            && mod.shouldRenderPinnedWaypointHud(minecraft);
        if (!showOverlay && !showPinnedHud && !showStreamChatHud && !showVoiceHud && !showMusicHud && !showWaypointHud && !showRadial) {
            return;
        }
        GuiGraphicsExtractor graphics = new GuiGraphicsExtractor(minecraft, gameRenderState.guiRenderState, 0, 0);
        if (showOverlay || showRadial) {
            graphics.nextStratum();
        }
        if (showOverlay) {
            mod.getRenderer().render(minecraft, graphics);
        } else {
            var cfg = dev.loadmoder.companion.config.OverlayClientConfig.getInstance();
            if (showPinnedHud) {
                mod.getRenderer().renderPinnedHud(
                    minecraft,
                    graphics,
                    mod.getLatestTelemetry(),
                    cfg.getHudConfig()
                );
            }
            if (showStreamChatHud) {
                mod.getRenderer().renderPinnedStreamChatHud(
                    minecraft,
                    graphics,
                    mod.getStreamChatEntries(),
                    mod.isStreamChatConnected(),
                    cfg.getStreamChatHud(),
                    mod.getLatestTelemetry(),
                    cfg.getHudConfig(),
                    showPinnedHud
                );
            }
            if (showVoiceHud) {
                mod.getRenderer().renderPinnedVoiceHud(
                    minecraft,
                    graphics,
                    mod.getLatestSvcState(),
                    cfg.getVoiceHud(),
                    mod.getLatestTelemetry(),
                    cfg.getHudConfig(),
                    showPinnedHud
                );
            }
            if (showMusicHud) {
                mod.getRenderer().renderPinnedMusicHud(
                    minecraft,
                    graphics,
                    mod.getLatestMusicHudState(),
                    cfg.getMusicHud(),
                    mod.getLatestTelemetry(),
                    cfg.getHudConfig(),
                    showPinnedHud
                );
            }
            if (showWaypointHud) {
                mod.getRenderer().renderPinnedWaypointHud(
                    minecraft,
                    graphics,
                    mod.getActiveWaypointTarget(),
                    cfg.getWaypointHud(),
                    mod.getLatestTelemetry(),
                    cfg.getHudConfig(),
                    showPinnedHud
                );
            }
            if (showRadial) {
                mod.getRenderer().renderRadialWheel(
                    minecraft,
                    graphics,
                    mod.getRadialMouseGuiX(),
                    mod.getRadialMouseGuiY(),
                    cfg.getRadialSlots()
                );
            }
        }
    }
    //?} else {
    /*@Inject(method = "render", at = @At("TAIL"))
    private void loadmoder$renderOverlay(CallbackInfo ci) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || minecraft == null || minecraft.renderBuffers() == null) {
            return;
        }
        boolean cleanCapture = mod.isCleanCaptureActive();
        boolean nativeOverlay = mod.isNativeOverlayActive();
        boolean showOverlay = mod.isOverlayVisible() && !cleanCapture && !nativeOverlay;
        boolean showRadial = !mod.isOverlayVisible() && mod.isRadialWheelHeld();
        boolean showPinnedHud = !mod.isOverlayVisible() && !cleanCapture && mod.shouldRenderPinnedHud(minecraft);
        boolean showStreamChatHud = !mod.isOverlayVisible() && !cleanCapture && mod.shouldRenderStreamChatHud(minecraft);
        boolean showVoiceHud = !mod.isOverlayVisible() && !cleanCapture && mod.shouldRenderPinnedVoiceHud(minecraft);
        boolean showMusicHud = !mod.isOverlayVisible() && !cleanCapture && mod.shouldRenderPinnedMusicHud(minecraft);
        boolean showWaypointHud = !mod.isOverlayVisible() && !cleanCapture && mod.shouldRenderPinnedWaypointHud(minecraft);
        if (!showOverlay && !showPinnedHud && !showStreamChatHud && !showVoiceHud && !showMusicHud && !showWaypointHud && !showRadial) {
            return;
        }
        var window = minecraft.getWindow();
        if (window == null) {
            return;
        }
        minecraft.getMainRenderTarget().bindWrite(false);
        RenderSystem.backupProjectionMatrix();
        float guiW = (float) ((double) window.getWidth() / window.getGuiScale());
        float guiH = (float) ((double) window.getHeight() / window.getGuiScale());
        Matrix4f ortho = new Matrix4f().setOrtho(0.0F, guiW, guiH, 0.0F, 1000.0F, 21000.0F);
        //? if >=1.21.2 {
        RenderSystem.setProjectionMatrix(ortho, ProjectionType.ORTHOGRAPHIC);
        Matrix4fStack mvStack = RenderSystem.getModelViewStack();
        mvStack.pushMatrix();
        mvStack.translation(0.0F, 0.0F, -11000.0F);
        //?} elif >=1.21 {
        RenderSystem.setProjectionMatrix(ortho, VertexSorting.ORTHOGRAPHIC_Z);
        Matrix4fStack mvStack = RenderSystem.getModelViewStack();
        mvStack.pushMatrix();
        mvStack.translation(0.0F, 0.0F, -11000.0F);
        RenderSystem.applyModelViewMatrix();
        //?} else {
        RenderSystem.setProjectionMatrix(ortho, VertexSorting.ORTHOGRAPHIC_Z);
        PoseStack mvStack = RenderSystem.getModelViewStack();
        mvStack.pushPose();
        mvStack.setIdentity();
        mvStack.translate(0.0F, 0.0F, -11000.0F);
        RenderSystem.applyModelViewMatrix();
        //?}
        RenderSystem.enableBlend();
        RenderSystem.defaultBlendFunc();
        RenderSystem.disableDepthTest();
        RenderSystem.depthMask(false);
        RenderSystem.setShaderColor(1.0F, 1.0F, 1.0F, 1.0F);
        try {
            GuiGraphics graphics = new GuiGraphics(minecraft, minecraft.renderBuffers().bufferSource());
            if (showOverlay) {
                mod.getRenderer().render(minecraft, graphics);
            } else {
                var cfg = dev.loadmoder.companion.config.OverlayClientConfig.getInstance();
                if (showPinnedHud) {
                    mod.getRenderer().renderPinnedHud(
                        minecraft,
                        graphics,
                        mod.getLatestTelemetry(),
                        cfg.getHudConfig()
                    );
                }
                if (showStreamChatHud) {
                    mod.getRenderer().renderPinnedStreamChatHud(
                        minecraft,
                        graphics,
                        mod.getStreamChatEntries(),
                        mod.isStreamChatConnected(),
                        cfg.getStreamChatHud(),
                        mod.getLatestTelemetry(),
                        cfg.getHudConfig(),
                        showPinnedHud
                    );
                }
                if (showVoiceHud) {
                    mod.getRenderer().renderPinnedVoiceHud(
                        minecraft,
                        graphics,
                        mod.getLatestSvcState(),
                        cfg.getVoiceHud(),
                        mod.getLatestTelemetry(),
                        cfg.getHudConfig(),
                        showPinnedHud
                    );
                }
                if (showMusicHud) {
                    mod.getRenderer().renderPinnedMusicHud(
                        minecraft,
                        graphics,
                        mod.getLatestMusicHudState(),
                        cfg.getMusicHud(),
                        mod.getLatestTelemetry(),
                        cfg.getHudConfig(),
                        showPinnedHud
                    );
                }
                if (showWaypointHud) {
                    mod.getRenderer().renderPinnedWaypointHud(
                        minecraft,
                        graphics,
                        mod.getActiveWaypointTarget(),
                        cfg.getWaypointHud(),
                        mod.getLatestTelemetry(),
                        cfg.getHudConfig(),
                        showPinnedHud
                    );
                }
                if (showRadial) {
                    mod.getRenderer().renderRadialWheel(
                        minecraft,
                        graphics,
                        mod.getRadialMouseGuiX(),
                        mod.getRadialMouseGuiY(),
                        cfg.getRadialSlots()
                    );
                }
            }
            graphics.flush();
        } finally {
            //? if >=1.21.2 {
            mvStack.popMatrix();
            //?} elif >=1.21 {
            mvStack.popMatrix();
            RenderSystem.applyModelViewMatrix();
            //?} else {
            mvStack.popPose();
            RenderSystem.applyModelViewMatrix();
            //?}
            RenderSystem.restoreProjectionMatrix();
            RenderSystem.depthMask(true);
            RenderSystem.setShaderColor(1.0F, 1.0F, 1.0F, 1.0F);
            RenderSystem.enableDepthTest();
        }
    }*/
    //?}
}
