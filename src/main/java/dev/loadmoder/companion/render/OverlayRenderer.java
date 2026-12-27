package dev.loadmoder.companion.render;

import com.mojang.blaze3d.platform.NativeImage;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.compat.GraphicsCompatDetector;
import dev.loadmoder.companion.compat.SimpleVoiceChatBridge;
import dev.loadmoder.companion.config.CompanionI18n;
import dev.loadmoder.companion.config.OverlayClientConfig;
import net.minecraft.client.Minecraft;
//? if >=26.4 {
import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.GuiPipeline;
import net.minecraft.client.renderer.texture.ExternalTextureProvider;
import net.minecraft.client.renderer.texture.TextureResources;
import net.minecraft.resources.Identifier;
//?} elif >=26.1 {
/*import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.Identifier;*/
//?} else {
/*import com.mojang.blaze3d.platform.GlStateManager;
import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.ResourceLocation;
import org.lwjgl.opengl.GL11;
import org.lwjgl.opengl.GL21;*/
//?}
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;

/** Renders offscreen RGBA overlay frames onto Minecraft's active framebuffer. */
public final class OverlayRenderer {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");

    //? if >=26.1 {
    private static final Identifier OVERLAY_TEXTURE_ID = Identifier.fromNamespaceAndPath("loadmoder-companion", "overlay_frame");
    //?} elif >=1.21 {
    /*private static final ResourceLocation OVERLAY_TEXTURE_ID = ResourceLocation.fromNamespaceAndPath("loadmoder-companion", "overlay_frame");*/
    //?} else {
    /*private static final ResourceLocation OVERLAY_TEXTURE_ID = new ResourceLocation("loadmoder-companion", "overlay_frame");*/
    //?}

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

    private final ConcurrentLinkedQueue<PreparedFrame> pendingFrames = new ConcurrentLinkedQueue<>();
    //? if >=26.4 {
    private TextureResources textureResources;
    private NativeImage backingImage;
    //?} else {
    /*private DynamicTexture texture;*/
    //?}
    private int textureWidth = 0;
    private int textureHeight = 0;

    private record CachedLineBox(List<HudLine> lines, int boxW, int boxH, int padX, int padY, int lineH) {}
    private record CachedStreamChatBox(List<ChatRenderRow> rows, int boxW, int boxH, int padX, int padY, int lineH, int headerH) {}
    private record CachedMusicBox(List<WrappedHudLine> lines, int logicalW, int logicalH, int padX, int padY, int lineH) {}

    private OverlayProtocol.HudTelemetry cachedTelRef;
    private OverlayClientConfig.HudPinConfig cachedTelCfg;
    private OverlayClientConfig.PrivacyGuardConfig cachedTelPrivacy;
    private CachedLineBox cachedTelBox;

    private SimpleVoiceChatBridge.SvcStateSnapshot cachedVoiceRef;
    private OverlayClientConfig.VoiceHudConfig cachedVoiceCfg;
    private OverlayClientConfig.PrivacyGuardConfig cachedVoicePrivacy;
    private CachedLineBox cachedVoiceBox;

    private OverlayProtocol.ActiveWaypointTarget cachedWpRef;
    private OverlayClientConfig.WaypointHudConfig cachedWpCfg;
    private OverlayClientConfig.PrivacyGuardConfig cachedWpPrivacy;
    private int cachedWpBlockX = Integer.MIN_VALUE;
    private int cachedWpBlockZ = Integer.MIN_VALUE;
    private int cachedWpYawBucket = Integer.MIN_VALUE;
    private String cachedWpDimKey;
    private CachedLineBox cachedWpBox;

    private List<OverlayProtocol.StreamChatEntry> cachedChatEntriesRef;
    private boolean cachedChatConnected;
    private OverlayClientConfig.StreamChatHudConfig cachedChatCfg;
    private OverlayClientConfig.PrivacyGuardConfig cachedChatPrivacy;
    private int cachedChatMaxBoxW = -1;
    private CachedStreamChatBox cachedChatBox;

    private OverlayProtocol.MusicHudState cachedMusicRef;
    private OverlayClientConfig.MusicHudConfig cachedMusicCfg;
    private String cachedMusicPrev;
    private String cachedMusicActive;
    private String cachedMusicNext;
    private int cachedMusicWrapW = -1;
    private int cachedMusicFadeBucket = -1;
    private boolean cachedMusicFloating;
    private CachedMusicBox cachedMusicBox;

    public boolean hasAllocatedTexture() {
        //? if >=26.4 {
        return textureResources != null;
        //?} else {
        /*return texture != null;*/
        //?}
    }

    /** Queues RGBA bytes from the WebSocket worker thread for sub-rect GPU upload. */
    public void submitFrame(OverlayProtocol.RgbaFrame frame) {
        boolean isFull = frame.isFullFrame();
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

        int maxPending = OverlayClientConfig.getInstance().getFrameQueueLimit();
        if (isFull) {
            pendingFrames.clear();
        } else {
            while (pendingFrames.size() >= maxPending) {
                PreparedFrame head = pendingFrames.peek();
                if (head != null && head.fullFrame() && !hasAllocatedTexture()) {
                    return;
                }
                pendingFrames.poll();
            }
        }
        pendingFrames.offer(prepared);
    }

    /** Frees the GPU texture and off-heap staging memory. Must run on the render thread. */
    public void releaseTexture(Minecraft client) {
        pendingFrames.clear();
        //? if >=26.4 {
        if (textureResources != null) {
            if (client != null && client.getTextureManager() != null) {
                try {
                    client.getTextureManager().release(OVERLAY_TEXTURE_ID);
                } catch (Throwable ignored) {
                }
            }
            try {
                textureResources.close();
            } catch (Throwable ignored) {
            }
            textureResources = null;
        }
        if (backingImage != null) {
            try {
                backingImage.close();
            } catch (Throwable ignored) {
            }
            backingImage = null;
        }
        //?} else {
        /*if (texture != null) {
            if (client != null && client.getTextureManager() != null) {
                try {
                    client.getTextureManager().release(OVERLAY_TEXTURE_ID);
                } catch (Throwable ignored) {
                }
            }
            try {
                texture.close();
            } catch (Throwable ignored) {
            }
            texture = null;
        }*/
        //?}
        textureWidth = 0;
        textureHeight = 0;
        directUploadScratch = null;
    }

    public void invalidateHudLayoutCaches() {
        cachedTelBox = null;
        cachedVoiceBox = null;
        cachedWpBox = null;
        cachedChatBox = null;
        cachedMusicBox = null;
    }

    //? if >=26.1 {
    public void render(Minecraft client, GuiGraphicsExtractor graphics) {
        if (client == null || client.getWindow() == null) {
            return;
        }
        uploadPendingFramesIfPresent(client);
        if (!hasAllocatedTexture() || textureWidth <= 0 || textureHeight <= 0) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        //? if >=26.4 {
        graphics.blit(
            GuiPipeline.TEXTURED,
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
        /*graphics.blit(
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
        );*/
        //?}
        if (OverlayClientConfig.getInstance().isShowDebugHud() && client.font != null) {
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
        if (client == null || client.font == null || client.getWindow() == null || telemetry == null || cfg == null || !cfg.pinned()) {
            return;
        }
        CachedLineBox box = getOrBuildTelemetryBox(client, telemetry, cfg, OverlayClientConfig.getInstance().getPrivacyGuard());
        if (box == null || box.lines().isEmpty()) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int[] origin = computePinnedOrigin(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH());
        int x = origin[0];
        int y = origin[1];

        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), 0xFF10B981);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, 0x4434D399);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), 0x4434D399);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), 0x4434D399);

        int ty = y + box.padY();
        int tx = x + box.padX() + 2;
        for (HudLine line : box.lines()) {
            graphics.text(client.font, line.text(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
    }

    public void renderPinnedStreamChatHud(
        Minecraft client,
        GuiGraphicsExtractor graphics,
        List<OverlayProtocol.StreamChatEntry> entries,
        boolean chatConnected,
        OverlayClientConfig.StreamChatHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || cfg == null || !cfg.pinned()) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        CachedStreamChatBox box = getOrBuildStreamChatBox(
            client,
            entries,
            chatConnected,
            cfg,
            scaledW,
            OverlayClientConfig.getInstance().getPrivacyGuard()
        );
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computePinnedOriginWithOffset(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH(), sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), 0xFFA855F7);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, 0x44A855F7);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), 0x44A855F7);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), 0x44A855F7);

        String hdr = chatConnected ? "STREAM CHAT • LIVE" : "STREAM CHAT";
        graphics.text(client.font, hdr, x + box.padX() + 2, y + box.padY(), chatConnected ? 0xFFC084FC : 0xFF9CA3AF, true);

        int ty = y + box.padY() + box.headerH();
        for (ChatRenderRow row : box.rows()) {
            int cx = x + box.padX() + 2;
            if (row.badge() != null) {
                graphics.text(client.font, row.badge(), cx, ty, row.badgeColor(), true);
                cx += row.badgeWidth() + 2;
            }
            if (row.author() != null) {
                graphics.text(client.font, row.author(), cx, ty, row.authorColor(), true);
                cx += row.authorWidth() + 2;
            }
            if (row.body() != null) {
                graphics.text(client.font, row.body(), cx, ty, row.bodyColor(), true);
            }
            ty += box.lineH();
        }
    }

    public void renderPinnedVoiceHud(
        Minecraft client,
        GuiGraphicsExtractor graphics,
        SimpleVoiceChatBridge.SvcStateSnapshot svc,
        OverlayClientConfig.VoiceHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || cfg == null || !cfg.pinned() || svc == null || !svc.installed()) {
            return;
        }
        CachedLineBox box = getOrBuildVoiceBox(client, svc, cfg, OverlayClientConfig.getInstance().getPrivacyGuard());
        if (box == null || box.lines().isEmpty()) return;

        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computePinnedOriginWithOffset(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH(), sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        int accent = svc.deafened() || svc.muted() ? 0xFFEF4444 : (svc.speakingSelf() ? 0xFF34D399 : 0xFF38BDF8);
        int border = svc.deafened() || svc.muted() ? 0x55EF4444 : 0x5538BDF8;
        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), accent);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, border);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), border);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), border);

        int ty = y + box.padY();
        int tx = x + box.padX() + 2;
        for (HudLine line : box.lines()) {
            graphics.text(client.font, line.text(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
    }

    public void renderPinnedMusicHud(
        Minecraft client,
        GuiGraphicsExtractor graphics,
        OverlayProtocol.MusicHudState music,
        OverlayClientConfig.MusicHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || cfg == null || !cfg.pinned() || music == null || !music.active()) {
            return;
        }
        String style = OverlayClientConfig.MusicHudConfig.normalizeStyle(cfg.style());
        if ("world3d".equals(style)
            && OverlayClientConfig.getInstance().isWorld3dLyricsEnabled()
            && client.level != null
            && client.player != null) {
            return;
        }

        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        float hudScale = OverlayClientConfig.MusicHudConfig.clampScale(cfg.scale());
        boolean isFloating = !"card".equals(style);
        boolean isCentered = "top-center".equals(cfg.position()) || "bottom-center".equals(cfg.position());
        int wrapW = resolveMusicWrapWidth(scaledW, hudScale, cfg.maxWidth());
        OverlayProtocol.ResolvedLyricWindow lyricWin = music.resolveLinesAt(System.currentTimeMillis());
        float fadeAlpha = updateMusicFadeAlpha(lyricWin.activeLine());

        CachedMusicBox box = getOrBuildMusicBox(client, music, lyricWin, cfg, wrapW, isFloating, fadeAlpha);
        if (box == null || box.lines().isEmpty()) return;

        int effW = Math.round(box.logicalW() * hudScale);
        int effH = Math.round(box.logicalH() * hudScale);
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computeMusicHudOrigin(cfg.position(), scaledW, scaledH, effW, effH, sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        graphics.pose().pushMatrix();
        graphics.pose().translate((float) x, (float) y);
        graphics.pose().scale(hudScale, hudScale);

        if (!isFloating) {
            int accent = music.playing() ? 0xFF10B981 : 0xFF94A3B8;
            int border = music.playing() ? 0x5534D399 : 0x4494A3B8;
            graphics.fill(0, 0, box.logicalW(), box.logicalH(), 0xC4070D0A);
            graphics.fill(0, 0, 2, box.logicalH(), accent);
            graphics.fill(2, 0, box.logicalW(), 1, border);
            graphics.fill(2, box.logicalH() - 1, box.logicalW(), box.logicalH(), border);
            graphics.fill(box.logicalW() - 1, 0, box.logicalW(), box.logicalH(), border);
        }

        int ty = box.padY();
        int pillColor = isFloating ? ((Math.max(16, Math.round(fadeAlpha * 76.0f)) << 24) | 0x050907) : 0;
        for (WrappedHudLine line : box.lines()) {
            int tx = isCentered
                ? (box.logicalW() - line.width()) / 2
                : (isFloating ? box.padX() : box.padX() + 2);
            if (isFloating) {
                graphics.fill(tx - 3, ty - 1, tx + line.width() + 3, ty + box.lineH() - 1, pillColor);
            }
            graphics.text(client.font, line.seq(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
        graphics.pose().popMatrix();
    }

    public void renderPinnedWaypointHud(
        Minecraft client,
        GuiGraphicsExtractor graphics,
        OverlayProtocol.ActiveWaypointTarget target,
        OverlayClientConfig.WaypointHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || client.player == null || client.level == null
            || cfg == null || !cfg.pinned() || target == null || !target.active()) {
            return;
        }
        CachedLineBox box = getOrBuildWaypointBox(client, target, cfg, OverlayClientConfig.getInstance().getPrivacyGuard());
        if (box == null || box.lines().isEmpty()) return;

        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computePinnedOriginWithOffset(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH(), sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        int accent = target.colorArgb();
        int border = (accent & 0x00FFFFFF) | 0x55000000;
        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), accent);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, border);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), border);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), border);

        int ty = y + box.padY();
        int tx = x + box.padX() + 2;
        for (HudLine line : box.lines()) {
            graphics.text(client.font, line.text(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
    }

    public void renderRadialWheel(
        Minecraft client,
        GuiGraphicsExtractor graphics,
        double mouseGuiX,
        double mouseGuiY,
        List<String> slots
    ) {
        if (client == null || client.font == null || client.getWindow() == null || slots == null || slots.isEmpty()) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int count = Math.min(8, slots.size());
        int[][] rects = OverlayProtocol.computeRadialSlotRects(scaledW, scaledH, count);
        int hovered = OverlayProtocol.hitTestRadialSlot(scaledW, scaledH, mouseGuiX, mouseGuiY, count);
        var mod = dev.loadmoder.companion.LoadModerCompanionMod.getInstance();
        boolean flashbackActive = mod != null && mod.isFlashbackInstalled();

        for (int i = 0; i < count; i++) {
            int[] r = rects[i];
            boolean isHovered = (i == hovered);
            int bg = isHovered ? 0xE80A2E20 : 0xD8090F0C;
            int border = isHovered ? 0xFF10B981 : 0x6634D399;
            int textColor = isHovered ? 0xFFFFFFFF : 0xFFD1D5DB;

            graphics.fill(r[0], r[1], r[0] + r[2], r[1] + r[3], bg);
            graphics.fill(r[0], r[1], r[0] + r[2], r[1] + 1, border);
            graphics.fill(r[0], r[1] + r[3] - 1, r[0] + r[2], r[1] + r[3], border);
            graphics.fill(r[0], r[1], r[0] + (isHovered ? 2 : 1), r[1] + r[3], isHovered ? 0xFF34D399 : border);
            graphics.fill(r[0] + r[2] - 1, r[1], r[0] + r[2], r[1] + r[3], border);

            String label = OverlayProtocol.formatRadialActionLabel(slots.get(i), flashbackActive);
            int lw = client.font.width(label);
            int lx = r[0] + Math.max(3, (r[2] - lw) / 2);
            int ly = r[1] + (r[3] - 8) / 2;
            graphics.text(client.font, label, lx, ly, textColor, true);
        }

        int cx = scaledW / 2;
        int cy = scaledH / 2;
        int hubW = 104;
        int hubH = 28;
        int hx = cx - hubW / 2;
        int hy = cy - hubH / 2;
        int hubBorder = hovered >= 0 ? 0xFF10B981 : 0x8834D399;
        graphics.fill(hx, hy, hx + hubW, hy + hubH, 0xE0070C0A);
        graphics.fill(hx, hy, hx + hubW, hy + 1, hubBorder);
        graphics.fill(hx, hy + hubH - 1, hx + hubW, hy + hubH, hubBorder);
        graphics.fill(hx, hy, hx + 1, hy + hubH, hubBorder);
        graphics.fill(hx + hubW - 1, hy, hx + hubW, hy + hubH, hubBorder);

        String title = hovered >= 0 ? OverlayProtocol.formatRadialActionLabel(slots.get(hovered), flashbackActive) : "Quick Wheel";
        String sub = hovered >= 0 ? "Click to run" : "Release = Cancel";
        int titleW = client.font.width(title);
        int subW = client.font.width(sub);
        graphics.text(client.font, title, cx - titleW / 2, hy + 5, hovered >= 0 ? 0xFF34D399 : 0xFFE5E7EB, true);
        graphics.text(client.font, sub, cx - subW / 2, hy + 16, 0xFF9CA3AF, true);
    }
    //?} else {
    /*public void render(Minecraft client, GuiGraphics graphics) {
        if (client == null || client.getWindow() == null) {
            return;
        }
        uploadPendingFramesIfPresent(client);
        if (texture == null || textureWidth <= 0 || textureHeight <= 0) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        RenderSystem.enableBlend();
        RenderSystem.defaultBlendFunc();
        RenderSystem.setShaderColor(1.0f, 1.0f, 1.0f, 1.0f);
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
        if (OverlayClientConfig.getInstance().isShowDebugHud() && client.font != null) {
            String dbg = "LoadModer HUD • " + textureWidth + "x" + textureHeight
                + " • " + OverlayClientConfig.getInstance().getGpuUploadMode().name();
            graphics.drawString(client.font, dbg, 6, scaledH - 12, 0xFF34D399, false);
        }
    }

    public void renderPinnedHud(
        Minecraft client,
        GuiGraphics graphics,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig cfg
    ) {
        if (client == null || client.font == null || client.getWindow() == null || telemetry == null || cfg == null || !cfg.pinned()) {
            return;
        }
        CachedLineBox box = getOrBuildTelemetryBox(client, telemetry, cfg, OverlayClientConfig.getInstance().getPrivacyGuard());
        if (box == null || box.lines().isEmpty()) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int[] origin = computePinnedOrigin(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH());
        int x = origin[0];
        int y = origin[1];

        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), 0xFF10B981);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, 0x4434D399);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), 0x4434D399);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), 0x4434D399);

        int ty = y + box.padY();
        int tx = x + box.padX() + 2;
        for (HudLine line : box.lines()) {
            graphics.drawString(client.font, line.text(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
    }

    public void renderPinnedStreamChatHud(
        Minecraft client,
        GuiGraphics graphics,
        List<OverlayProtocol.StreamChatEntry> entries,
        boolean chatConnected,
        OverlayClientConfig.StreamChatHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || cfg == null || !cfg.pinned()) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        CachedStreamChatBox box = getOrBuildStreamChatBox(
            client,
            entries,
            chatConnected,
            cfg,
            scaledW,
            OverlayClientConfig.getInstance().getPrivacyGuard()
        );
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computePinnedOriginWithOffset(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH(), sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), 0xFFA855F7);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, 0x44A855F7);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), 0x44A855F7);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), 0x44A855F7);

        String hdr = chatConnected ? "STREAM CHAT • LIVE" : "STREAM CHAT";
        graphics.drawString(client.font, hdr, x + box.padX() + 2, y + box.padY(), chatConnected ? 0xFFC084FC : 0xFF9CA3AF, true);

        int ty = y + box.padY() + box.headerH();
        for (ChatRenderRow row : box.rows()) {
            int cx = x + box.padX() + 2;
            if (row.badge() != null) {
                graphics.drawString(client.font, row.badge(), cx, ty, row.badgeColor(), true);
                cx += row.badgeWidth() + 2;
            }
            if (row.author() != null) {
                graphics.drawString(client.font, row.author(), cx, ty, row.authorColor(), true);
                cx += row.authorWidth() + 2;
            }
            if (row.body() != null) {
                graphics.drawString(client.font, row.body(), cx, ty, row.bodyColor(), true);
            }
            ty += box.lineH();
        }
    }

    public void renderPinnedVoiceHud(
        Minecraft client,
        GuiGraphics graphics,
        SimpleVoiceChatBridge.SvcStateSnapshot svc,
        OverlayClientConfig.VoiceHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || cfg == null || !cfg.pinned() || svc == null || !svc.installed()) {
            return;
        }
        CachedLineBox box = getOrBuildVoiceBox(client, svc, cfg, OverlayClientConfig.getInstance().getPrivacyGuard());
        if (box == null || box.lines().isEmpty()) return;

        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computePinnedOriginWithOffset(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH(), sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        int accent = svc.deafened() || svc.muted() ? 0xFFEF4444 : (svc.speakingSelf() ? 0xFF34D399 : 0xFF38BDF8);
        int border = svc.deafened() || svc.muted() ? 0x55EF4444 : 0x5538BDF8;
        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), accent);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, border);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), border);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), border);

        int ty = y + box.padY();
        int tx = x + box.padX() + 2;
        for (HudLine line : box.lines()) {
            graphics.drawString(client.font, line.text(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
    }

    public void renderPinnedMusicHud(
        Minecraft client,
        GuiGraphics graphics,
        OverlayProtocol.MusicHudState music,
        OverlayClientConfig.MusicHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || cfg == null || !cfg.pinned() || music == null || !music.active()) {
            return;
        }
        String style = OverlayClientConfig.MusicHudConfig.normalizeStyle(cfg.style());
        if ("world3d".equals(style)
            && OverlayClientConfig.getInstance().isWorld3dLyricsEnabled()
            && client.level != null
            && client.player != null) {
            return;
        }

        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        float hudScale = OverlayClientConfig.MusicHudConfig.clampScale(cfg.scale());
        boolean isFloating = !"card".equals(style);
        boolean isCentered = "top-center".equals(cfg.position()) || "bottom-center".equals(cfg.position());
        int wrapW = resolveMusicWrapWidth(scaledW, hudScale, cfg.maxWidth());
        OverlayProtocol.ResolvedLyricWindow lyricWin = music.resolveLinesAt(System.currentTimeMillis());
        float fadeAlpha = updateMusicFadeAlpha(lyricWin.activeLine());

        CachedMusicBox box = getOrBuildMusicBox(client, music, lyricWin, cfg, wrapW, isFloating, fadeAlpha);
        if (box == null || box.lines().isEmpty()) return;

        int effW = Math.round(box.logicalW() * hudScale);
        int effH = Math.round(box.logicalH() * hudScale);
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computeMusicHudOrigin(cfg.position(), scaledW, scaledH, effW, effH, sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        graphics.pose().pushPose();
        graphics.pose().translate((float) x, (float) y, 0.0f);
        graphics.pose().scale(hudScale, hudScale, 1.0f);

        if (!isFloating) {
            int accent = music.playing() ? 0xFF10B981 : 0xFF94A3B8;
            int border = music.playing() ? 0x5534D399 : 0x4494A3B8;
            graphics.fill(0, 0, box.logicalW(), box.logicalH(), 0xC4070D0A);
            graphics.fill(0, 0, 2, box.logicalH(), accent);
            graphics.fill(2, 0, box.logicalW(), 1, border);
            graphics.fill(2, box.logicalH() - 1, box.logicalW(), box.logicalH(), border);
            graphics.fill(box.logicalW() - 1, 0, box.logicalW(), box.logicalH(), border);
        }

        int ty = box.padY();
        int pillColor = isFloating ? ((Math.max(16, Math.round(fadeAlpha * 76.0f)) << 24) | 0x050907) : 0;
        for (WrappedHudLine line : box.lines()) {
            int tx = isCentered
                ? (box.logicalW() - line.width()) / 2
                : (isFloating ? box.padX() : box.padX() + 2);
            if (isFloating) {
                graphics.fill(tx - 3, ty - 1, tx + line.width() + 3, ty + box.lineH() - 1, pillColor);
            }
            graphics.drawString(client.font, line.seq(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
        graphics.pose().popPose();
    }

    public void renderPinnedWaypointHud(
        Minecraft client,
        GuiGraphics graphics,
        OverlayProtocol.ActiveWaypointTarget target,
        OverlayClientConfig.WaypointHudConfig cfg,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible
    ) {
        if (client == null || client.font == null || client.getWindow() == null || client.player == null || client.level == null
            || cfg == null || !cfg.pinned() || target == null || !target.active()) {
            return;
        }
        CachedLineBox box = getOrBuildWaypointBox(client, target, cfg, OverlayClientConfig.getInstance().getPrivacyGuard());
        if (box == null || box.lines().isEmpty()) return;

        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int sameCornerOffset = resolveSameCornerTelemetryOffset(telemetry, telemetryCfg, telemetryHudVisible, cfg.position());
        int[] origin = computePinnedOriginWithOffset(cfg.position(), scaledW, scaledH, box.boxW(), box.boxH(), sameCornerOffset);
        int x = origin[0];
        int y = origin[1];

        int accent = target.colorArgb();
        int border = (accent & 0x00FFFFFF) | 0x55000000;
        graphics.fill(x, y, x + box.boxW(), y + box.boxH(), 0xB8090F0C);
        graphics.fill(x, y, x + 2, y + box.boxH(), accent);
        graphics.fill(x + 2, y, x + box.boxW(), y + 1, border);
        graphics.fill(x + 2, y + box.boxH() - 1, x + box.boxW(), y + box.boxH(), border);
        graphics.fill(x + box.boxW() - 1, y, x + box.boxW(), y + box.boxH(), border);

        int ty = y + box.padY();
        int tx = x + box.padX() + 2;
        for (HudLine line : box.lines()) {
            graphics.drawString(client.font, line.text(), tx, ty, line.color(), true);
            ty += box.lineH();
        }
    }

    public void renderRadialWheel(
        Minecraft client,
        GuiGraphics graphics,
        double mouseGuiX,
        double mouseGuiY,
        List<String> slots
    ) {
        if (client == null || client.font == null || client.getWindow() == null || slots == null || slots.isEmpty()) {
            return;
        }
        int scaledW = client.getWindow().getGuiScaledWidth();
        int scaledH = client.getWindow().getGuiScaledHeight();
        int count = Math.min(8, slots.size());
        int[][] rects = OverlayProtocol.computeRadialSlotRects(scaledW, scaledH, count);
        int hovered = OverlayProtocol.hitTestRadialSlot(scaledW, scaledH, mouseGuiX, mouseGuiY, count);
        var mod = dev.loadmoder.companion.LoadModerCompanionMod.getInstance();
        boolean flashbackActive = mod != null && mod.isFlashbackInstalled();

        for (int i = 0; i < count; i++) {
            int[] r = rects[i];
            boolean isHovered = (i == hovered);
            int bg = isHovered ? 0xE80A2E20 : 0xD8090F0C;
            int border = isHovered ? 0xFF10B981 : 0x6634D399;
            int textColor = isHovered ? 0xFFFFFFFF : 0xFFD1D5DB;

            graphics.fill(r[0], r[1], r[0] + r[2], r[1] + r[3], bg);
            graphics.fill(r[0], r[1], r[0] + r[2], r[1] + 1, border);
            graphics.fill(r[0], r[1] + r[3] - 1, r[0] + r[2], r[1] + r[3], border);
            graphics.fill(r[0], r[1], r[0] + (isHovered ? 2 : 1), r[1] + r[3], isHovered ? 0xFF34D399 : border);
            graphics.fill(r[0] + r[2] - 1, r[1], r[0] + r[2], r[1] + r[3], border);

            String label = OverlayProtocol.formatRadialActionLabel(slots.get(i), flashbackActive);
            int lw = client.font.width(label);
            int lx = r[0] + Math.max(3, (r[2] - lw) / 2);
            int ly = r[1] + (r[3] - 8) / 2;
            graphics.drawString(client.font, label, lx, ly, textColor, true);
        }

        int cx = scaledW / 2;
        int cy = scaledH / 2;
        int hubW = 104;
        int hubH = 28;
        int hx = cx - hubW / 2;
        int hy = cy - hubH / 2;
        int hubBorder = hovered >= 0 ? 0xFF10B981 : 0x8834D399;
        graphics.fill(hx, hy, hx + hubW, hy + hubH, 0xE0070C0A);
        graphics.fill(hx, hy, hx + hubW, hy + 1, hubBorder);
        graphics.fill(hx, hy + hubH - 1, hx + hubW, hy + hubH, hubBorder);
        graphics.fill(hx, hy, hx + 1, hy + hubH, hubBorder);
        graphics.fill(hx + hubW - 1, hy, hx + hubW, hy + hubH, hubBorder);

        String title = hovered >= 0 ? OverlayProtocol.formatRadialActionLabel(slots.get(hovered), flashbackActive) : "Quick Wheel";
        String sub = hovered >= 0 ? "Click to run" : "Release = Cancel";
        int titleW = client.font.width(title);
        int subW = client.font.width(sub);
        graphics.drawString(client.font, title, cx - titleW / 2, hy + 5, hovered >= 0 ? 0xFF34D399 : 0xFFE5E7EB, true);
        graphics.drawString(client.font, sub, cx - subW / 2, hy + 16, 0xFF9CA3AF, true);
    }*/
    //?}

    private static List<HudLine> buildVoiceHudLines(
        SimpleVoiceChatBridge.SvcStateSnapshot svc,
        OverlayClientConfig.VoiceHudConfig cfg,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        List<HudLine> lines = new ArrayList<>();
        boolean censorNames = privacy != null && privacy.enabled() && privacy.censorChatAndPlayers();
        String statusText;
        int statusColor;
        if (!svc.connected()) {
            statusText = "VOICE • STANDBY";
            statusColor = 0xFF9CA3AF;
        } else if (svc.deafened()) {
            statusText = "VOICE • DEAFENED";
            statusColor = 0xFFF87171;
        } else if (svc.muted()) {
            statusText = "VOICE • MUTED";
            statusColor = 0xFFF87171;
        } else if (svc.speakingSelf()) {
            statusText = "VOICE • TALKING";
            statusColor = 0xFF34D399;
        } else {
            statusText = "VOICE • MIC ON";
            statusColor = 0xFF38BDF8;
        }
        lines.add(new HudLine(statusText, statusColor));

        if (cfg.showGroup() && svc.group() != null) {
            String grpName = censorNames ? "[HIDDEN]" : svc.group().name();
            lines.add(new HudLine("Grp: " + grpName, 0xFFCBD5E1));
        }

        if (cfg.showSpeakers() && svc.speakers() != null && !svc.speakers().isEmpty()) {
            int maxShow = cfg.compact() ? 3 : 5;
            for (int i = 0; i < Math.min(maxShow, svc.speakers().size()); i++) {
                String sp = censorNames ? "[HIDDEN]" : svc.speakers().get(i);
                lines.add(new HudLine("• " + sp, 0xFF6EE7B7));
            }
        }
        return lines;
    }

    private static List<HudLine> buildWaypointHudLines(
        Minecraft client,
        OverlayProtocol.ActiveWaypointTarget target,
        OverlayClientConfig.WaypointHudConfig cfg,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        List<HudLine> lines = new ArrayList<>();
        if (client == null || client.player == null || client.level == null || target == null || !target.active()) {
            return lines;
        }
        boolean hideCoords = privacy != null && privacy.enabled() && privacy.censorCoords();
        String playerDim = "overworld";
        try {
            //? if >=26.1 {
            String p = client.level.dimension().identifier().getPath();
            //?} else {
            /*String p = client.level.dimension().location().getPath();*/
            //?}
            if (p != null && !p.isBlank()) playerDim = p.toLowerCase(java.util.Locale.ROOT);
        } catch (Throwable ignored) {}

        String targetDim = target.dimension() == null ? "overworld" : target.dimension().toLowerCase(java.util.Locale.ROOT);
        if (targetDim.contains(":")) {
            targetDim = targetDim.substring(targetDim.indexOf(':') + 1);
        }
        String label = (target.name() == null || target.name().isBlank()) ? "Waypoint" : target.name().trim();
        if (label.length() > 22) label = label.substring(0, 21) + "..";

        boolean sameDim = playerDim.equals(targetDim);
        if (sameDim) {
            double dist = Math.hypot((target.x() + 0.5) - client.player.getX(), (target.z() + 0.5) - client.player.getZ());
            int distInt = (int) Math.round(dist);
            String arrow = OverlayProtocol.computeWaypointArrow(
                client.player.getX(),
                client.player.getZ(),
                client.player.getYRot(),
                target.x(),
                target.z()
            );
            lines.add(new HudLine(arrow + " " + label + " • " + distInt + "m", 0xFFF3F4F6));
        } else {
            lines.add(new HudLine("◆ " + label + " (" + OverlayProtocol.formatRegistryName(targetDim) + ")", 0xFFFBBF24));
        }

        if (!cfg.compact()) {
            if (hideCoords) {
                lines.add(new HudLine("XYZ  [HIDDEN]", 0xFF9CA3AF));
            } else {
                lines.add(new HudLine("XYZ  " + target.x() + ", " + target.y() + ", " + target.z(), 0xFFCBD5E1));
            }
        }
        return lines;
    }

    private String lastHudActiveLyric = "";
    private long lastHudLyricChangeMs = 0L;

    private record WrappedHudLine(FormattedCharSequence seq, int width, int color) {}

    private float updateMusicFadeAlpha(String activeLine) {
        String safe = activeLine == null ? "" : activeLine;
        long now = System.currentTimeMillis();
        if (!safe.equals(lastHudActiveLyric)) {
            lastHudActiveLyric = safe;
            lastHudLyricChangeMs = now;
        }
        long elapsed = Math.max(0L, now - lastHudLyricChangeMs);
        if (elapsed >= 220L) return 1.0f;
        float t = elapsed / 220.0f;
        return 0.28f + 0.72f * (t * (2.0f - t));
    }

    private static int resolveMusicWrapWidth(int scaledW, float scale, String maxWidth) {
        int maxAllowed = Math.max(120, Math.round((scaledW * 0.62f) / Math.max(0.75f, scale)));
        String mode = OverlayClientConfig.MusicHudConfig.normalizeMaxWidth(maxWidth);
        return switch (mode) {
            case "compact" -> Math.min(180, maxAllowed);
            case "medium" -> Math.min(240, maxAllowed);
            case "wide" -> Math.min(340, maxAllowed);
            default -> maxAllowed;
        };
    }

    private static int applyAlphaToRgb(int rgb, float alphaRatio) {
        int a = Math.max(24, Math.min(255, Math.round(alphaRatio * 255.0f)));
        return (a << 24) | (rgb & 0x00FFFFFF);
    }

    private static List<WrappedHudLine> buildWrappedMusicHudLines(
        Minecraft client,
        OverlayProtocol.MusicHudState music,
        OverlayProtocol.ResolvedLyricWindow lyricWin,
        OverlayClientConfig.MusicHudConfig cfg,
        int wrapW,
        float fadeAlpha
    ) {
        List<WrappedHudLine> lines = new ArrayList<>();
        String icon = music.playing() ? "♪ " : "❚❚ ";
        String titlePart = music.title() != null ? music.title().trim() : "";
        String artistPart = music.artist() != null ? music.artist().trim() : "";
        String header = artistPart.isEmpty() ? (icon + titlePart) : (icon + titlePart + " - " + artistPart);
        int headerColor = applyAlphaToRgb(music.playing() ? 0x34D399 : 0xCBD5E1, Math.max(0.78f, fadeAlpha));
        for (FormattedCharSequence seq : client.font.split(Component.literal(header), wrapW)) {
            lines.add(new WrappedHudLine(seq, client.font.width(seq), headerColor));
        }

        if (cfg.showLyrics() && lyricWin != null) {
            if (lyricWin.prevLine() != null && !lyricWin.prevLine().isBlank() && !"floating".equalsIgnoreCase(cfg.style())) {
                int prevColor = applyAlphaToRgb(0x64748B, fadeAlpha * 0.85f);
                for (FormattedCharSequence seq : client.font.split(Component.literal(lyricWin.prevLine().trim()), wrapW)) {
                    lines.add(new WrappedHudLine(seq, client.font.width(seq), prevColor));
                }
            }
            if (lyricWin.activeLine() != null && !lyricWin.activeLine().isBlank()) {
                int activeColor = applyAlphaToRgb(0xFFFFFF, fadeAlpha);
                for (FormattedCharSequence seq : client.font.split(Component.literal(lyricWin.activeLine().trim()), wrapW)) {
                    lines.add(new WrappedHudLine(seq, client.font.width(seq), activeColor));
                }
            }
            if (lyricWin.nextLine() != null && !lyricWin.nextLine().isBlank()) {
                int nextColor = applyAlphaToRgb(0x94A3B8, fadeAlpha * 0.72f);
                for (FormattedCharSequence seq : client.font.split(Component.literal(lyricWin.nextLine().trim()), wrapW)) {
                    lines.add(new WrappedHudLine(seq, client.font.width(seq), nextColor));
                }
            }
        }
        return lines;
    }

    private static int[] computeMusicHudOrigin(
        String pos,
        int scaledW,
        int scaledH,
        int effW,
        int effH,
        int verticalOffset
    ) {
        int margin = 8;
        String norm = OverlayClientConfig.MusicHudConfig.normalizePosition(pos);
        if ("top-center".equals(norm)) {
            return new int[]{Math.max(margin, (scaledW - effW) / 2), margin + Math.max(0, verticalOffset)};
        }
        if ("bottom-center".equals(norm)) {
            // Sit cleanly above the hotbar + health/XP bar
            int hotbarClearance = 52;
            return new int[]{Math.max(margin, (scaledW - effW) / 2), Math.max(margin, scaledH - effH - hotbarClearance)};
        }
        return computePinnedOriginWithOffset(norm, scaledW, scaledH, effW, effH, verticalOffset);
    }

    public static int hitTestRadialSlot(int scaledW, int scaledH, double mouseGuiX, double mouseGuiY, int count) {
        return OverlayProtocol.hitTestRadialSlot(scaledW, scaledH, mouseGuiX, mouseGuiY, count);
    }

    private record HudLine(String text, int color) {}

    private record ChatRenderRow(
        String badge,
        int badgeColor,
        int badgeWidth,
        String author,
        int authorColor,
        int authorWidth,
        FormattedCharSequence body,
        int bodyColor,
        int width
    ) {}

    private CachedLineBox getOrBuildTelemetryBox(
        Minecraft client,
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig cfg,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        if (cachedTelBox != null
            && telemetry == cachedTelRef
            && cfg.equals(cachedTelCfg)
            && java.util.Objects.equals(privacy, cachedTelPrivacy)) {
            return cachedTelBox;
        }
        List<HudLine> lines = buildPinnedHudLines(telemetry, cfg, privacy);
        if (lines.isEmpty()) {
            cachedTelRef = telemetry;
            cachedTelCfg = cfg;
            cachedTelPrivacy = privacy;
            cachedTelBox = null;
            return null;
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
        cachedTelRef = telemetry;
        cachedTelCfg = cfg;
        cachedTelPrivacy = privacy;
        cachedTelBox = new CachedLineBox(lines, boxW, boxH, padX, padY, lineH);
        return cachedTelBox;
    }

    private int resolveSameCornerTelemetryOffset(
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig telemetryCfg,
        boolean telemetryHudVisible,
        String targetPos
    ) {
        if (!telemetryHudVisible || telemetryCfg == null || !telemetryCfg.pinned()
            || !telemetryCfg.position().equals(targetPos) || telemetry == null) {
            return 0;
        }
        if (cachedTelBox != null && telemetry == cachedTelRef && telemetryCfg.equals(cachedTelCfg)) {
            return cachedTelBox.boxH() + 6;
        }
        return measurePinnedHudBoxHeight(telemetry, telemetryCfg) + 6;
    }

    private CachedLineBox getOrBuildVoiceBox(
        Minecraft client,
        SimpleVoiceChatBridge.SvcStateSnapshot svc,
        OverlayClientConfig.VoiceHudConfig cfg,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        if (cachedVoiceBox != null
            && svc == cachedVoiceRef
            && cfg.equals(cachedVoiceCfg)
            && java.util.Objects.equals(privacy, cachedVoicePrivacy)) {
            return cachedVoiceBox;
        }
        List<HudLine> lines = buildVoiceHudLines(svc, cfg, privacy);
        if (lines.isEmpty()) {
            cachedVoiceRef = svc;
            cachedVoiceCfg = cfg;
            cachedVoicePrivacy = privacy;
            cachedVoiceBox = null;
            return null;
        }
        int padX = cfg.compact() ? 5 : 6;
        int padY = cfg.compact() ? 4 : 5;
        int lineH = cfg.compact() ? 10 : 11;
        int maxW = 0;
        for (HudLine line : lines) {
            int w = client.font.width(line.text());
            if (w > maxW) maxW = w;
        }
        int boxW = Math.max(96, maxW + padX * 2 + 4);
        int boxH = lines.size() * lineH + padY * 2 - 2;
        cachedVoiceRef = svc;
        cachedVoiceCfg = cfg;
        cachedVoicePrivacy = privacy;
        cachedVoiceBox = new CachedLineBox(lines, boxW, boxH, padX, padY, lineH);
        return cachedVoiceBox;
    }

    private CachedLineBox getOrBuildWaypointBox(
        Minecraft client,
        OverlayProtocol.ActiveWaypointTarget target,
        OverlayClientConfig.WaypointHudConfig cfg,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        int bx = client.player.getBlockX();
        int bz = client.player.getBlockZ();
        int yawBucket = Math.floorMod(Math.round(client.player.getYRot() / 5.0f), 72);
        String dimKey = "overworld";
        try {
            //? if >=26.1 {
            String p = client.level.dimension().identifier().getPath();
            //?} else {
            /*String p = client.level.dimension().location().getPath();*/
            //?}
            if (p != null && !p.isBlank()) dimKey = p;
        } catch (Throwable ignored) {}

        if (cachedWpBox != null
            && target == cachedWpRef
            && cfg.equals(cachedWpCfg)
            && java.util.Objects.equals(privacy, cachedWpPrivacy)
            && bx == cachedWpBlockX
            && bz == cachedWpBlockZ
            && yawBucket == cachedWpYawBucket
            && dimKey.equals(cachedWpDimKey)) {
            return cachedWpBox;
        }
        List<HudLine> lines = buildWaypointHudLines(client, target, cfg, privacy);
        if (lines.isEmpty()) {
            cachedWpRef = target;
            cachedWpCfg = cfg;
            cachedWpPrivacy = privacy;
            cachedWpBox = null;
            return null;
        }
        int padX = cfg.compact() ? 5 : 6;
        int padY = cfg.compact() ? 4 : 5;
        int lineH = cfg.compact() ? 10 : 11;
        int maxW = 0;
        for (HudLine line : lines) {
            int w = client.font.width(line.text());
            if (w > maxW) maxW = w;
        }
        int boxW = Math.max(96, maxW + padX * 2 + 4);
        int boxH = lines.size() * lineH + padY * 2 - 2;
        cachedWpRef = target;
        cachedWpCfg = cfg;
        cachedWpPrivacy = privacy;
        cachedWpBlockX = bx;
        cachedWpBlockZ = bz;
        cachedWpYawBucket = yawBucket;
        cachedWpDimKey = dimKey;
        cachedWpBox = new CachedLineBox(lines, boxW, boxH, padX, padY, lineH);
        return cachedWpBox;
    }

    private CachedStreamChatBox getOrBuildStreamChatBox(
        Minecraft client,
        List<OverlayProtocol.StreamChatEntry> entries,
        boolean chatConnected,
        OverlayClientConfig.StreamChatHudConfig cfg,
        int scaledW,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        int padX = cfg.compact() ? 5 : 6;
        int padY = cfg.compact() ? 4 : 5;
        int lineH = cfg.compact() ? 9 : 10;
        int maxBoxW = Math.max(150, Math.min(cfg.compact() ? 204 : 244, (scaledW * 2) / 5));
        if (cachedChatBox != null
            && entries == cachedChatEntriesRef
            && chatConnected == cachedChatConnected
            && cfg.equals(cachedChatCfg)
            && java.util.Objects.equals(privacy, cachedChatPrivacy)
            && maxBoxW == cachedChatMaxBoxW) {
            return cachedChatBox;
        }
        int maxTextW = maxBoxW - padX * 2 - 4;
        List<ChatRenderRow> rows = buildStreamChatRows(client, entries, chatConnected, cfg, maxTextW, privacy);
        int contentW = client.font.width(chatConnected ? "STREAM CHAT • LIVE" : "STREAM CHAT");
        for (ChatRenderRow row : rows) {
            if (row.width() > contentW) contentW = row.width();
        }
        int boxW = Math.min(maxBoxW, Math.max(126, contentW + padX * 2 + 4));
        int headerH = 11;
        int boxH = padY * 2 + headerH + Math.max(1, rows.size()) * lineH;
        cachedChatEntriesRef = entries;
        cachedChatConnected = chatConnected;
        cachedChatCfg = cfg;
        cachedChatPrivacy = privacy;
        cachedChatMaxBoxW = maxBoxW;
        cachedChatBox = new CachedStreamChatBox(rows, boxW, boxH, padX, padY, lineH, headerH);
        return cachedChatBox;
    }

    private CachedMusicBox getOrBuildMusicBox(
        Minecraft client,
        OverlayProtocol.MusicHudState music,
        OverlayProtocol.ResolvedLyricWindow lyricWin,
        OverlayClientConfig.MusicHudConfig cfg,
        int wrapW,
        boolean isFloating,
        float fadeAlpha
    ) {
        String prevStr = lyricWin != null && lyricWin.prevLine() != null ? lyricWin.prevLine() : "";
        String activeStr = lyricWin != null && lyricWin.activeLine() != null ? lyricWin.activeLine() : "";
        String nextStr = lyricWin != null && lyricWin.nextLine() != null ? lyricWin.nextLine() : "";
        int fadeBucket = isFloating ? Math.round(fadeAlpha * 24.0f) : 24;
        if (cachedMusicBox != null
            && music == cachedMusicRef
            && cfg.equals(cachedMusicCfg)
            && wrapW == cachedMusicWrapW
            && isFloating == cachedMusicFloating
            && fadeBucket == cachedMusicFadeBucket
            && prevStr.equals(cachedMusicPrev)
            && activeStr.equals(cachedMusicActive)
            && nextStr.equals(cachedMusicNext)) {
            return cachedMusicBox;
        }
        int padX = isFloating ? 4 : (cfg.compact() ? 5 : 6);
        int padY = isFloating ? 3 : (cfg.compact() ? 4 : 5);
        int lineH = cfg.compact() ? 10 : 11;
        List<WrappedHudLine> lines = buildWrappedMusicHudLines(client, music, lyricWin, cfg, wrapW, isFloating ? fadeAlpha : 1.0f);
        if (lines.isEmpty()) {
            cachedMusicRef = music;
            cachedMusicCfg = cfg;
            cachedMusicWrapW = wrapW;
            cachedMusicFloating = isFloating;
            cachedMusicFadeBucket = fadeBucket;
            cachedMusicPrev = prevStr;
            cachedMusicActive = activeStr;
            cachedMusicNext = nextStr;
            cachedMusicBox = null;
            return null;
        }
        int maxLineW = 0;
        for (WrappedHudLine line : lines) {
            if (line.width() > maxLineW) maxLineW = line.width();
        }
        int logicalW = Math.max(84, maxLineW + padX * 2 + (isFloating ? 0 : 4));
        int logicalH = lines.size() * lineH + padY * 2 - 1;
        cachedMusicRef = music;
        cachedMusicCfg = cfg;
        cachedMusicWrapW = wrapW;
        cachedMusicFloating = isFloating;
        cachedMusicFadeBucket = fadeBucket;
        cachedMusicPrev = prevStr;
        cachedMusicActive = activeStr;
        cachedMusicNext = nextStr;
        cachedMusicBox = new CachedMusicBox(lines, logicalW, logicalH, padX, padY, lineH);
        return cachedMusicBox;
    }

    private static int measurePinnedHudBoxHeight(
        OverlayProtocol.HudTelemetry telemetry,
        OverlayClientConfig.HudPinConfig cfg
    ) {
        List<HudLine> lines = buildPinnedHudLines(telemetry, cfg, OverlayClientConfig.getInstance().getPrivacyGuard());
        if (lines.isEmpty()) return 0;
        int padY = cfg.compact() ? 4 : 5;
        int lineH = cfg.compact() ? 10 : 11;
        return lines.size() * lineH + padY * 2 - 2;
    }

    private static List<ChatRenderRow> buildStreamChatRows(
        Minecraft client,
        List<OverlayProtocol.StreamChatEntry> entries,
        boolean chatConnected,
        OverlayClientConfig.StreamChatHudConfig cfg,
        int maxTextW,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        List<ChatRenderRow> rows = new ArrayList<>();
        if (entries == null || entries.isEmpty()) {
            String placeholder = chatConnected
                ? CompanionI18n.tr("Waiting for viewer messages...", "Menunggu pesan viewer...")
                : CompanionI18n.tr("Connect Twitch / YouTube in Overlay", "Hubungkan Twitch / YouTube di Overlay");
            FormattedCharSequence seq = Component.literal(placeholder).getVisualOrderText();
            rows.add(new ChatRenderRow(null, 0, 0, null, 0, 0, seq, 0xFF9CA3AF, client.font.width(seq)));
            return rows;
        }

        boolean censor = privacy != null && privacy.enabled() && privacy.censorChatAndPlayers();
        int maxMsgs = OverlayClientConfig.StreamChatHudConfig.clampMaxMessages(cfg.maxMessages());
        int start = Math.max(0, entries.size() - maxMsgs);

        for (int i = start; i < entries.size(); i++) {
            OverlayProtocol.StreamChatEntry m = entries.get(i);
            boolean isYt = "youtube".equalsIgnoreCase(m.platform());
            String badge = isYt ? "[YT]" : "[TW]";
            int badgeCol = isYt ? 0xFFF87171 : 0xFFC084FC;
            String rawAuthor = censor ? "Viewer" : (m.author() != null ? m.author() : "Viewer");
            if (rawAuthor.length() > 16) rawAuthor = rawAuthor.substring(0, 15) + "..";
            String authorLabel = rawAuthor + ":";
            int authorCol = censor ? 0xFFD1D5DB : m.colorArgb();
            String msgText = censor ? "••••••" : (m.text() != null ? m.text() : "");

            int badgeW = client.font.width(badge);
            int authorW = client.font.width(authorLabel);
            int prefixW = badgeW + 2 + authorW + 2;
            int firstLineAvail = Math.max(48, maxTextW - prefixW);
            List<FormattedCharSequence> wrappedFirst = client.font.split(Component.literal(msgText), firstLineAvail);
            if (wrappedFirst.isEmpty()) {
                rows.add(new ChatRenderRow(badge, badgeCol, badgeW, authorLabel, authorCol, authorW, null, 0xFFF3F4F6, prefixW));
            } else {
                FormattedCharSequence firstSeq = wrappedFirst.get(0);
                rows.add(new ChatRenderRow(
                    badge, badgeCol, badgeW, authorLabel, authorCol, authorW, firstSeq, 0xFFF3F4F6,
                    prefixW + client.font.width(firstSeq)
                ));
                if (!cfg.compact() && wrappedFirst.size() > 1) {
                    FormattedCharSequence secondSeq = wrappedFirst.get(1);
                    rows.add(new ChatRenderRow(
                        null, 0, 0, null, 0, 0, secondSeq, 0xFFE5E7EB,
                        client.font.width(secondSeq)
                    ));
                }
            }
        }
        return rows;
    }

    private static int resolveFpsColor(int fps) {
        if (fps >= 60) return 0xFF34D399;
        if (fps >= 30) return 0xFFFBBF24;
        return 0xFFF87171;
    }

    private static List<HudLine> buildPinnedHudLines(
        OverlayProtocol.HudTelemetry t,
        OverlayClientConfig.HudPinConfig cfg,
        OverlayClientConfig.PrivacyGuardConfig privacy
    ) {
        boolean hideCoords = privacy != null && privacy.enabled() && privacy.censorCoords();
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
                    if (hideCoords) {
                        worldParts.add("[HIDDEN]");
                    } else {
                        String dir = t.facing() != null ? " (" + t.facing() + ")" : "";
                        worldParts.add(t.x() + ", " + t.y() + ", " + t.z() + dir);
                    }
                }
                if (cfg.showBiome() && t.biome() != null && !t.biome().isBlank()) {
                    worldParts.add(hideCoords ? "[HIDDEN]" : t.biome());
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
            if (hideCoords) {
                lines.add(new HudLine("XYZ  [HIDDEN]", 0xFFE5E7EB));
            } else {
                String dir = t.facing() != null ? " (" + t.facing() + ")" : "";
                lines.add(new HudLine("XYZ  " + t.x() + " / " + t.y() + " / " + t.z() + dir, 0xFFE5E7EB));
            }
        }
        if (t.inWorld() && cfg.showBiome() && t.biome() != null) {
            if (hideCoords) {
                lines.add(new HudLine("BIO  [HIDDEN]", 0xFF93C5FD));
            } else {
                String dim = t.dimension() != null ? " • " + t.dimension() : "";
                lines.add(new HudLine("BIO  " + t.biome() + dim, 0xFF93C5FD));
            }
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
        return computePinnedOriginWithOffset(pos, scaledW, scaledH, boxW, boxH, 0);
    }

    private static int[] computePinnedOriginWithOffset(
        String pos,
        int scaledW,
        int scaledH,
        int boxW,
        int boxH,
        int verticalOffset
    ) {
        int margin = 8;
        int offset = Math.max(0, verticalOffset);
        return switch (pos != null ? pos : "top-left") {
            case "top-right" -> new int[]{Math.max(margin, scaledW - boxW - margin), margin + offset};
            case "bottom-left" -> new int[]{margin, Math.max(margin, scaledH - boxH - margin - offset)};
            case "bottom-right" -> new int[]{Math.max(margin, scaledW - boxW - margin), Math.max(margin, scaledH - boxH - margin - offset)};
            default -> new int[]{margin, margin + offset};
        };
    }

    private void uploadPendingFramesIfPresent(Minecraft client) {
        PreparedFrame frame = pendingFrames.poll();
        if (frame == null) {
            return;
        }

        //? if >=26.4 {
        var encoder = RenderSystem.getDevice().createCommandEncoder();
        while (frame != null) {
            if (textureResources == null || textureWidth != frame.width() || textureHeight != frame.height()) {
                if (!frame.fullFrame()) {
                    frame = pendingFrames.poll();
                    continue;
                }
                if (textureResources != null) {
                    try {
                        client.getTextureManager().release(OVERLAY_TEXTURE_ID);
                    } catch (Throwable ignored) {
                    }
                    try {
                        textureResources.close();
                    } catch (Throwable ignored) {
                    }
                    textureResources = null;
                }
                if (backingImage != null) {
                    try {
                        backingImage.close();
                    } catch (Throwable ignored) {
                    }
                    backingImage = null;
                }
                backingImage = new NativeImage(NativeImage.Format.RGBA, frame.width(), frame.height(), false);
                textureResources = TextureResources.from2dImage(() -> OVERLAY_TEXTURE_ID.toString(), backingImage);
                client.getTextureManager().registerProvider(
                    OVERLAY_TEXTURE_ID,
                    new ExternalTextureProvider(textureResources)
                );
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
                if (mode == OverlayClientConfig.GpuUploadMode.SAFE_FULL && backingImage != null) {
                    int off = 0;
                    for (int y = dy; y < dy + dh; y++) {
                        for (int x = dx; x < dx + dw; x++) {
                            int r = rgba[off++] & 0xFF;
                            int g = rgba[off++] & 0xFF;
                            int b = rgba[off++] & 0xFF;
                            int a = rgba[off++] & 0xFF;
                            int abgr = (a << 24) | (b << 16) | (g << 8) | r;
                            backingImage.setPixelABGR(x, y, abgr);
                        }
                    }
                    backingImage.writeToGpuTexture(encoder, textureResources.texture());
                } else {
                    if (directUploadScratch == null || directUploadScratch.capacity() < requiredBytes) {
                        directUploadScratch = ByteBuffer.allocateDirect(requiredBytes);
                    }
                    directUploadScratch.clear();
                    directUploadScratch.put(rgba, 0, requiredBytes);
                    directUploadScratch.flip();
                    encoder.writeToTexture(textureResources.texture(), directUploadScratch, 0, 0, dx, dy, dw, dh);
                }
            }
            frame = pendingFrames.poll();
        }
        //?} elif >=26.1 {
        /*var encoder = RenderSystem.getDevice().createCommandEncoder();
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
        }*/
        //?} else {
        /*boolean uploadedFullFallback = false;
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
                boolean usedDirectSubRect = false;
                if (mode == OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT) {
                    try {
                        if (directUploadScratch == null || directUploadScratch.capacity() < requiredBytes) {
                            directUploadScratch = ByteBuffer.allocateDirect(requiredBytes);
                        }
                        directUploadScratch.clear();
                        directUploadScratch.put(rgba, 0, requiredBytes);
                        directUploadScratch.flip();

                        int prevPbo = GL11.glGetInteger(GL21.GL_PIXEL_UNPACK_BUFFER_BINDING);
                        if (prevPbo != 0) {
                            GL21.glBindBuffer(GL21.GL_PIXEL_UNPACK_BUFFER, 0);
                        }
                        try {
                            GlStateManager._bindTexture(texture.getId());
                            GlStateManager._pixelStore(GL11.GL_UNPACK_ROW_LENGTH, 0);
                            GlStateManager._pixelStore(GL11.GL_UNPACK_SKIP_ROWS, 0);
                            GlStateManager._pixelStore(GL11.GL_UNPACK_SKIP_PIXELS, 0);
                            GlStateManager._pixelStore(GL11.GL_UNPACK_ALIGNMENT, 4);
                            GL11.glTexSubImage2D(
                                GL11.GL_TEXTURE_2D,
                                0,
                                dx,
                                dy,
                                dw,
                                dh,
                                GL11.GL_RGBA,
                                GL11.GL_UNSIGNED_BYTE,
                                directUploadScratch
                            );
                        } finally {
                            if (prevPbo != 0) {
                                GL21.glBindBuffer(GL21.GL_PIXEL_UNPACK_BUFFER, prevPbo);
                            }
                        }
                        usedDirectSubRect = true;
                    } catch (Throwable ex) {
                        LOGGER.warn("Direct OpenGL sub-rect upload failed, falling back to full upload: {}", ex.getMessage());
                    }
                }

                if (!usedDirectSubRect) {
                    NativeImage image = texture.getPixels();
                    if (image != null) {
                        int off = 0;
                        int endX = dx + dw;
                        int endY = dy + dh;
                        for (int y = dy; y < endY; y++) {
                            for (int x = dx; x < endX; x++) {
                                int r = rgba[off++] & 0xFF;
                                int g = rgba[off++] & 0xFF;
                                int b = rgba[off++] & 0xFF;
                                int a = rgba[off++] & 0xFF;
                                //? if >=1.21.2 {
                                int argb = (a << 24) | (r << 16) | (g << 8) | b;
                                image.setPixel(x, y, argb);
                                //?} else {
                                int abgr = (a << 24) | (b << 16) | (g << 8) | r;
                                image.setPixelRGBA(x, y, abgr);
                                //?}
                            }
                        }
                        uploadedFullFallback = true;
                    }
                }
            }
            frame = pendingFrames.poll();
        }

        if (uploadedFullFallback && texture != null) {
            texture.upload();
        }*/
        //?}
    }

    public void triggerLiveAssetReload(Minecraft client, String assetType) {
        client.execute(() -> {
            invalidateHudLayoutCaches();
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
