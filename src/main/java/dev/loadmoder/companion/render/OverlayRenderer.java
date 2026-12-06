package dev.loadmoder.companion.render;

import dev.loadmoder.companion.bridge.OverlayProtocol;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Method;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Renders offscreen RGBA overlay frames onto Minecraft's active OpenGL framebuffer.
 * Because rendering occurs inside Minecraft's own render pass, it works across
 * Exclusive Fullscreen, Borderless, and Windowed modes without OS window layering.
 */
public final class OverlayRenderer {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    //? if >=1.21 {
    private static final Identifier OVERLAY_TEXTURE_ID = Identifier.of("loadmoder-companion", "overlay_frame");
    //?} else {
    /*private static final Identifier OVERLAY_TEXTURE_ID = new Identifier("loadmoder-companion", "overlay_frame");*/
    //?}

    private final AtomicReference<OverlayProtocol.RgbaFrame> pendingFrame = new AtomicReference<>();
    private NativeImageBackedTexture texture;
    private int textureWidth = 0;
    private int textureHeight = 0;

    public void submitFrame(OverlayProtocol.RgbaFrame frame) {
        pendingFrame.set(frame);
    }

    public void render(MinecraftClient client, DrawContext context) {
        uploadPendingFrameIfPresent(client);
        if (texture == null || textureWidth <= 0 || textureHeight <= 0) {
            return;
        }

        int scaledW = client.getWindow().getScaledWidth();
        int scaledH = client.getWindow().getScaledHeight();

        //? if >=1.21.2 {
        context.drawTexture(
            net.minecraft.client.render.RenderLayer::getGuiTextured,
            OVERLAY_TEXTURE_ID,
            0,
            0,
            0.0f,
            0.0f,
            scaledW,
            scaledH,
            scaledW,
            scaledH
        );
        //?} else {
        /*context.drawTexture(OVERLAY_TEXTURE_ID, 0, 0, 0.0f, 0.0f, scaledW, scaledH, scaledW, scaledH);*/
        //?}
    }

    private void uploadPendingFrameIfPresent(MinecraftClient client) {
        OverlayProtocol.RgbaFrame frame = pendingFrame.getAndSet(null);
        if (frame == null) {
            return;
        }

        if (texture == null || textureWidth != frame.width() || textureHeight != frame.height()) {
            if (texture != null) {
                texture.close();
            }
            NativeImage image = new NativeImage(NativeImage.Format.RGBA, frame.width(), frame.height(), false);
            //? if >=1.21.5 {
            texture = new NativeImageBackedTexture(() -> OVERLAY_TEXTURE_ID.toString(), image);
            //?} else {
            /*texture = new NativeImageBackedTexture(image);*/
            //?}
            client.getTextureManager().registerTexture(OVERLAY_TEXTURE_ID, texture);
            textureWidth = frame.width();
            textureHeight = frame.height();
        }

        NativeImage image = texture.getImage();
        if (image == null) {
            return;
        }

        byte[] rgba = frame.rgba();
        int width = frame.width();
        int height = frame.height();
        int offset = 0;
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                int r = rgba[offset] & 0xFF;
                int g = rgba[offset + 1] & 0xFF;
                int b = rgba[offset + 2] & 0xFF;
                int a = rgba[offset + 3] & 0xFF;
                offset += 4;
                int abgr = (a << 24) | (b << 16) | (g << 8) | r;
                //? if >=1.21.2 {
                image.setColorArgb(x, y, (a << 24) | (r << 16) | (g << 8) | b);
                //?} else {
                /*image.setColor(x, y, abgr);*/
                //?}
            }
        }
        texture.upload();
    }

    /**
     * Triggers live resource/shader reload on the Minecraft client thread without restarting the game.
     */
    public void triggerLiveAssetReload(MinecraftClient client, String assetType) {
        client.execute(() -> {
            if ("shader".equals(assetType) || "all".equals(assetType)) {
                boolean reloadedIris = tryReloadIrisShaders();
                if (!reloadedIris && "shader".equals(assetType)) {
                    client.reloadResources();
                }
            }
            if ("resourcepack".equals(assetType) || "all".equals(assetType)) {
                client.reloadResources();
            }
        });
    }

    private boolean tryReloadIrisShaders() {
        try {
            Class<?> irisClass = Class.forName("net.irisshaders.iris.Iris");
            Method reload = irisClass.getMethod("reload");
            reload.invoke(null);
            LOGGER.info("Reloaded Iris shader pipeline live.");
            return true;
        } catch (ClassNotFoundException ignored) {
            return false;
        } catch (Exception ex) {
            LOGGER.warn("Failed to invoke Iris live shader reload: {}", ex.getMessage());
            return false;
        }
    }
}
