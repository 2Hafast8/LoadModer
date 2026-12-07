package dev.loadmoder.companion.render;

import com.mojang.blaze3d.platform.NativeImage;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.compat.GraphicsCompatDetector;
import dev.loadmoder.companion.config.OverlayClientConfig;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.resources.Identifier;
import java.nio.ByteBuffer;
//?} else {
/*import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.resources.ResourceLocation;*/
//?}
import net.minecraft.client.renderer.texture.DynamicTexture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * Renders offscreen RGBA overlay frames onto Minecraft's active GPU framebuffer.
 * On MC >= 26.1, dirty sub-rectangles are uploaded directly to VRAM via RenderPearl
 * CommandEncoder.writeToTexture without full-texture re-uploads or Java pixel loops.
 */
public final class OverlayRenderer {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static final int MAX_PENDING_DIRTY_FRAMES = 8;

    //? if >=26.1 {
    private static final Identifier OVERLAY_TEXTURE_ID = Identifier.fromNamespaceAndPath("loadmoder-companion", "overlay_frame");

    private record PreparedFrame(
        int width,
        int height,
        int dirtyX,
        int dirtyY,
        int dirtyWidth,
        int dirtyHeight,
        boolean fullFrame,
        byte[] rgbaBytes
    ) {}

    /** Reusable off-heap staging buffer on render thread: avoids per-frame native DirectByteBuffer GC churn. */
    private ByteBuffer directUploadScratch;
    //?} elif >=1.21 {
    /*private static final ResourceLocation OVERLAY_TEXTURE_ID = ResourceLocation.fromNamespaceAndPath("loadmoder-companion", "overlay_frame");

    private record PreparedFrame(
        int width,
        int height,
        int dirtyX,
        int dirtyY,
        int dirtyWidth,
        int dirtyHeight,
        boolean fullFrame,
        int[] packedPixels
    ) {}*/
    //?} else {
    /*private static final ResourceLocation OVERLAY_TEXTURE_ID = new ResourceLocation("loadmoder-companion", "overlay_frame");

    private record PreparedFrame(
        int width,
        int height,
        int dirtyX,
        int dirtyY,
        int dirtyWidth,
        int dirtyHeight,
        boolean fullFrame,
        int[] packedPixels
    ) {}*/
    //?}

    private final ConcurrentLinkedQueue<PreparedFrame> pendingFrames = new ConcurrentLinkedQueue<>();
    private DynamicTexture texture;
    private int textureWidth = 0;
    private int textureHeight = 0;

    /**
     * Called on the WebSocket worker thread: prepares direct GPU buffer (MC >= 26.1)
     * or pre-packed pixels (MC < 26.1) off the Minecraft render thread.
     */
    public void submitFrame(OverlayProtocol.RgbaFrame frame) {
        boolean isFull = frame.isFullFrame();
        //? if >=26.1 {
        PreparedFrame prepared = new PreparedFrame(
            frame.width(),
            frame.height(),
            isFull ? 0 : frame.dirtyX(),
            isFull ? 0 : frame.dirtyY(),
            isFull ? frame.width() : frame.dirtyWidth(),
            isFull ? frame.height() : frame.dirtyHeight(),
            isFull,
            frame.rgba()
        );
        //?} elif <1.21.2 {
        /*int[] packed = frame.toAbgrPixels();
        PreparedFrame prepared = new PreparedFrame(
            frame.width(),
            frame.height(),
            isFull ? 0 : frame.dirtyX(),
            isFull ? 0 : frame.dirtyY(),
            isFull ? frame.width() : frame.dirtyWidth(),
            isFull ? frame.height() : frame.dirtyHeight(),
            isFull,
            packed
        );*/
        //?} else {
        /*int[] packed = frame.toArgbPixels();
        PreparedFrame prepared = new PreparedFrame(
            frame.width(),
            frame.height(),
            isFull ? 0 : frame.dirtyX(),
            isFull ? 0 : frame.dirtyY(),
            isFull ? frame.width() : frame.dirtyWidth(),
            isFull ? frame.height() : frame.dirtyHeight(),
            isFull,
            packed
        );*/
        //?}

        int maxPending = OverlayClientConfig.getInstance().getFrameQueueLimit();
        if (isFull) {
            pendingFrames.clear();
        } else {
            while (pendingFrames.size() >= maxPending) {
                pendingFrames.poll();
            }
        }
        pendingFrames.offer(prepared);
    }

    //? if >=26.1 {
    public void render(Minecraft client, GuiGraphicsExtractor graphics) {
        uploadPendingFramesIfPresent(client);
        if (texture == null || textureWidth <= 0 || textureHeight <= 0) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        graphics.blit(
            RenderPipelines.GUI_TEXTURED,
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
        if (OverlayClientConfig.getInstance().isShowDebugHud()) {
            String dbg = "LoadModer HUD • " + textureWidth + "x" + textureHeight
                + " • " + OverlayClientConfig.getInstance().getGpuUploadMode().name();
            graphics.text(client.font, dbg, 6, scaledH - 12, 0xFF34D399);
        }
    }

    public void renderPinnedHud(
        Minecraft client,
        GuiGraphicsExtractor graphics,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig cfg
    ) {
        if (client == null || client.font == null || telemetry == null || cfg == null || !cfg.pinned()) {
            return;
        }
        List<HudLine> lines = buildPinnedHudLines(telemetry, cfg);
        if (lines.isEmpty()) {
            return;
        }
        int padX = cfg.compact() ? 5 : 6;
        int padY = cfg.compact() ? 4 : 5;
        int lineH = cfg.compact() ? 10 : 11;
        int maxW = 0;
        for (HudLine line : lines) {
            int w = client.font.width(line.text());
            if (w > maxW) maxW = w;
        }
        int boxW = maxW + padX * 2 + 2;
        int boxH = lines.size() * lineH + padY * 2 - 2;
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int[] origin = computePinnedOrigin(cfg.position(), scaledW, scaledH, boxW, boxH);
        int x = origin[0];
        int y = origin[1];

        graphics.fill(x, y, x + boxW, y + boxH, 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + boxH, 0xFF10B981);
        graphics.fill(x + 2, y, x + boxW, y + 1, 0x4434D399);
        graphics.fill(x + 2, y + boxH - 1, x + boxW, y + boxH, 0x4434D399);
        graphics.fill(x + boxW - 1, y, x + boxW, y + boxH, 0x4434D399);

        int ty = y + padY;
        for (HudLine line : lines) {
            graphics.text(client.font, line.text(), x + padX + 2, ty, line.color(), true);
            ty += lineH;
        }
    }
    //?} else {
    /*public void render(Minecraft client, GuiGraphics graphics) {
        uploadPendingFramesIfPresent(client);
        if (texture == null || textureWidth <= 0 || textureHeight <= 0) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        //? if >=1.21.2 {
        graphics.blit(
            net.minecraft.client.renderer.RenderType::guiTextured,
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
        graphics.blit(OVERLAY_TEXTURE_ID, 0, 0, 0.0f, 0.0f, scaledW, scaledH, scaledW, scaledH);
        //?}
    }

    public void renderPinnedHud(
        Minecraft client,
        GuiGraphics graphics,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig cfg
    ) {
        if (client == null || client.font == null || telemetry == null || cfg == null || !cfg.pinned()) {
            return;
        }
        List<HudLine> lines = buildPinnedHudLines(telemetry, cfg);
        if (lines.isEmpty()) {
            return;
        }
        int padX = cfg.compact() ? 5 : 6;
        int padY = cfg.compact() ? 4 : 5;
        int lineH = cfg.compact() ? 10 : 11;
        int maxW = 0;
        for (HudLine line : lines) {
            int w = client.font.width(line.text());
            if (w > maxW) maxW = w;
        }
        int boxW = maxW + padX * 2 + 2;
        int boxH = lines.size() * lineH + padY * 2 - 2;
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int[] origin = computePinnedOrigin(cfg.position(), scaledW, scaledH, boxW, boxH);
        int x = origin[0];
        int y = origin[1];

        graphics.fill(x, y, x + boxW, y + boxH, 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + boxH, 0xFF10B981);
        graphics.fill(x + 2, y, x + boxW, y + 1, 0x4434D399);
        graphics.fill(x + 2, y + boxH - 1, x + boxW, y + boxH, 0x4434D399);
        graphics.fill(x + boxW - 1, y, x + boxW, y + boxH, 0x4434D399);

        int ty = y + padY;
        for (HudLine line : lines) {
            graphics.drawString(client.font, line.text(), x + padX + 2, ty, line.color(), true);
            ty += lineH;
        }
    }*/
    //?}

    private record HudLine(String text, int color) {}

    private static int resolveFpsColor(int fps) {
        if (fps >= 60) return 0xFF34D399;
        if (fps >= 30) return 0xFFFBBF24;
        return 0xFFF87171;
    }

    private static List<HudLine> buildPinnedHudLines(
        OverlayProtocol.HudTelemetry t,
        OverlayClientConfig.HudPinConfig cfg
    ) {
        List<HudLine> lines = new ArrayList<>();
        if (cfg.compact()) {
            List<String> topParts = new ArrayList<>();
            if (cfg.showFps()) topParts.add(t.fps() + " FPS");
            if (cfg.showMemory() && t.memoryMaxMb() > 0) topParts.add("RAM " + t.memoryPercent() + "%");
            if (cfg.showClock() && t.inWorld() && t.timeFormatted() != null) {
                topParts.add(t.timeFormatted() + " D" + t.day());
            }
            if (cfg.showPing() && t.inWorld() && t.pingMs() >= 0) {
                topParts.add(t.pingMs() + "ms");
            }
            if (!topParts.isEmpty()) {
                int color = cfg.showFps() ? resolveFpsColor(t.fps()) : 0xFFE5E7EB;
                lines.add(new HudLine(String.join(" | ", topParts), color));
            }

            if (t.inWorld()) {
                List<String> worldParts = new ArrayList<>();
                if (cfg.showCoords()) {
                    String dir = t.facing() != null ? " (" + t.facing() + ")" : "";
                    worldParts.add(t.x() + ", " + t.y() + ", " + t.z() + dir);
                }
                if (cfg.showBiome() && t.biome() != null && !t.biome().isBlank()) {
                    worldParts.add(t.biome());
                }
                if (!worldParts.isEmpty()) {
                    lines.add(new HudLine(String.join(" • ", worldParts), 0xFFD1D5DB));
                }
            }
            return lines;
        }

        if (cfg.showFps()) {
            String pingSuffix = (cfg.showPing() && t.inWorld() && t.pingMs() >= 0)
                ? "  •  " + t.pingMs() + "ms"
                : "";
            lines.add(new HudLine("FPS  " + t.fps() + pingSuffix, resolveFpsColor(t.fps())));
        } else if (cfg.showPing() && t.inWorld() && t.pingMs() >= 0) {
            lines.add(new HudLine("PING " + t.pingMs() + "ms", 0xFF34D399));
        }
        if (t.inWorld() && cfg.showCoords()) {
            String dir = t.facing() != null ? " (" + t.facing() + ")" : "";
            lines.add(new HudLine("XYZ  " + t.x() + " / " + t.y() + " / " + t.z() + dir, 0xFFE5E7EB));
        }
        if (t.inWorld() && cfg.showBiome() && t.biome() != null) {
            String dim = t.dimension() != null ? " • " + t.dimension() : "";
            lines.add(new HudLine("BIO  " + t.biome() + dim, 0xFF93C5FD));
        }
        if (cfg.showMemory() && t.memoryMaxMb() > 0) {
            lines.add(new HudLine("RAM  " + t.memoryUsedMb() + "/" + t.memoryMaxMb() + "MB (" + t.memoryPercent() + "%)", 0xFFD1D5DB));
        }
        if (t.inWorld() && cfg.showClock() && t.timeFormatted() != null) {
            lines.add(new HudLine("TIME " + t.timeFormatted() + " • D" + t.day(), 0xFFFDE68A));
        }
        return lines;
    }

    private static int[] computePinnedOrigin(String pos, int scaledW, int scaledH, int boxW, int boxH) {
        int margin = 8;
        return switch (pos != null ? pos : "top-left") {
            case "top-right" -> new int[]{Math.max(margin, scaledW - boxW - margin), margin};
            case "bottom-left" -> new int[]{margin, Math.max(margin, scaledH - boxH - margin)};
            case "bottom-right" -> new int[]{Math.max(margin, scaledW - boxW - margin), Math.max(margin, scaledH - boxH - margin)};
            default -> new int[]{margin, margin};
        };
    }

    private void uploadPendingFramesIfPresent(Minecraft client) {
        PreparedFrame frame = pendingFrames.poll();
        if (frame == null) {
            return;
        }

        //? if >=26.1 {
        var encoder = RenderSystem.getDevice().createCommandEncoder();
        while (frame != null) {
            if (texture == null || textureWidth != frame.width() || textureHeight != frame.height()) {
                if (!frame.fullFrame()) {
                    frame = pendingFrames.poll();
                    continue;
                }
                if (texture != null) {
                    texture.close();
                }
                NativeImage image = new NativeImage(NativeImage.Format.RGBA, frame.width(), frame.height(), false);
                texture = new DynamicTexture(() -> OVERLAY_TEXTURE_ID.toString(), image);
                client.getTextureManager().register(OVERLAY_TEXTURE_ID, texture);
                textureWidth = frame.width();
                textureHeight = frame.height();
            }

            int dx = frame.dirtyX();
            int dy = frame.dirtyY();
            int dw = frame.dirtyWidth();
            int dh = frame.dirtyHeight();
            byte[] rgba = frame.rgbaBytes();
            int requiredBytes = dw * dh * 4;

            if (dx >= 0 && dy >= 0 && dw > 0 && dh > 0
                && dx + dw <= textureWidth && dy + dh <= textureHeight
                && rgba != null && rgba.length >= requiredBytes) {
                OverlayClientConfig.GpuUploadMode mode = OverlayClientConfig.getInstance().getGpuUploadMode();
                if (mode == OverlayClientConfig.GpuUploadMode.SAFE_FULL && texture.getPixels() != null) {
                    NativeImage img = texture.getPixels();
                    int off = 0;
                    for (int y = dy; y < dy + dh; y++) {
                        for (int x = dx; x < dx + dw; x++) {
                            int r = rgba[off++] & 0xFF;
                            int g = rgba[off++] & 0xFF;
                            int b = rgba[off++] & 0xFF;
                            int a = rgba[off++] & 0xFF;
                            int abgr = (a << 24) | (b << 16) | (g << 8) | r;
                            img.setPixelABGR(x, y, abgr);
                        }
                    }
                    texture.upload();
                } else {
                    if (directUploadScratch == null || directUploadScratch.capacity() < requiredBytes) {
                        directUploadScratch = ByteBuffer.allocateDirect(requiredBytes);
                    }
                    directUploadScratch.clear();
                    directUploadScratch.put(rgba, 0, requiredBytes);
                    directUploadScratch.flip();
                    encoder.writeToTexture(texture.getTexture(), directUploadScratch, 0, 0, dx, dy, dw, dh);
                }
            }
            frame = pendingFrames.poll();
        }
        //?} else {
        /*boolean uploadedAny = false;
        while (frame != null) {
            if (texture == null || textureWidth != frame.width() || textureHeight != frame.height()) {
                if (!frame.fullFrame()) {
                    frame = pendingFrames.poll();
                    continue;
                }
                if (texture != null) {
                    texture.close();
                }
                NativeImage image = new NativeImage(NativeImage.Format.RGBA, frame.width(), frame.height(), false);
                texture = new DynamicTexture(image);
                client.getTextureManager().register(OVERLAY_TEXTURE_ID, texture);
                textureWidth = frame.width();
                textureHeight = frame.height();
            }

            NativeImage image = texture.getPixels();
            if (image != null) {
                int[] pixels = frame.packedPixels();
                int startX = frame.dirtyX();
                int startY = frame.dirtyY();
                int endX = Math.min(textureWidth, startX + frame.dirtyWidth());
                int endY = Math.min(textureHeight, startY + frame.dirtyHeight());
                int idx = 0;

                for (int y = startY; y < endY; y++) {
                    for (int x = startX; x < endX; x++) {
                        int px = pixels[idx++];
                        //? if >=1.21.2 {
                        image.setPixel(x, y, px);
                        //?} else {
                        image.setPixelRGBA(x, y, px);
                        //?}
                    }
                }
                uploadedAny = true;
            }
            frame = pendingFrames.poll();
        }

        if (uploadedAny && texture != null) {
            texture.upload();
        }*/
        //?}
    }

    public void triggerLiveAssetReload(Minecraft client, String assetType) {
        client.execute(() -> {
            if ("shader".equals(assetType) || "all".equals(assetType)) {
                boolean reloadedIris = tryReloadIrisShaders();
                if (!reloadedIris && "shader".equals(assetType)) {
                    client.reloadResourcePacks();
                }
            }
            if ("resourcepack".equals(assetType) || "all".equals(assetType)) {
                client.reloadResourcePacks();
            }
        });
    }

    private boolean tryReloadIrisShaders() {
        return GraphicsCompatDetector.tryReloadShaders();
    }
}
