package dev.loadmoder.companion.render;

import com.mojang.blaze3d.vertex.PoseStack;
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.config.OverlayClientConfig;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
//? if >=26.1 {
import net.minecraft.client.renderer.SubmitNodeCollector;
//?} else {
/*import net.minecraft.client.renderer.MultiBufferSource;*/
//?}
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;
import net.minecraft.world.phys.Vec3;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Client-side 3D world-space floating lyrics billboard supporting 4 anchor modes
 * (camera, horizon, overhead, sky).
 */
public final class FloatingLyrics3DRenderer {
    private static final int FULL_BRIGHT = 0x00F000F0;
    private static final long FADE_DURATION_MS = 220L;

    private static volatile boolean fastActive = false;

    private static Vec3 smoothedAnchor = null;
    private static String lastAnchorMode = "";
    private static long lastFrameNanos = 0L;
    private static String lastActiveLine = "";
    private static long lastLineChangedMs = 0L;

    // Render-thread cache avoids Font.split on every frame when text and fade are unchanged
    private static OverlayProtocol.MusicHudState cachedMusicRef = null;
    private static OverlayClientConfig.MusicHudConfig cachedMusicCfg = null;
    private static String cachedActiveText = null;
    private static String cachedNextText = null;
    private static int cachedFadeBucket = -1;
    private static List<WrappedRow> cachedRows = List.of();

    private FloatingLyrics3DRenderer() {}

    public static boolean isFastActive() {
        return fastActive;
    }

    public static void refreshFastActive(
        boolean overlayActive,
        OverlayClientConfig cfg,
        OverlayProtocol.MusicHudState music
    ) {
        fastActive = cfg != null && OverlayProtocol.isWorld3dLyricsFastActive(
            overlayActive,
            cfg.isWorld3dLyricsEnabled(),
            cfg.getMusicHud(),
            music
        );
    }

    private record WrappedRow(FormattedCharSequence seq, int width, int argb) {}

    private static List<WrappedRow> getOrBuildRows(
        Minecraft client,
        OverlayProtocol.MusicHudState music,
        OverlayProtocol.ResolvedLyricWindow lyricWin,
        OverlayClientConfig.MusicHudConfig cfg,
        float fadeAlpha
    ) {
        String activeText = lyricWin != null && lyricWin.activeLine() != null ? lyricWin.activeLine() : "";
        String nextText = lyricWin != null && lyricWin.nextLine() != null ? lyricWin.nextLine() : "";
        int fadeBucket = Math.round(fadeAlpha * 24.0f);
        if (music == cachedMusicRef
            && cfg.equals(cachedMusicCfg)
            && activeText.equals(cachedActiveText)
            && nextText.equals(cachedNextText)
            && fadeBucket == cachedFadeBucket) {
            return cachedRows;
        }
        List<WrappedRow> built = buildRows(client, music, lyricWin, cfg, fadeAlpha);
        cachedMusicRef = music;
        cachedMusicCfg = cfg;
        cachedActiveText = activeText;
        cachedNextText = nextText;
        cachedFadeBucket = fadeBucket;
        cachedRows = built;
        return built;
    }

    private static List<WrappedRow> buildRows(
        Minecraft client,
        OverlayProtocol.MusicHudState music,
        OverlayProtocol.ResolvedLyricWindow lyricWin,
        OverlayClientConfig.MusicHudConfig cfg,
        float fadeAlpha
    ) {
        List<WrappedRow> rows = new ArrayList<>();
        int wrapW = resolveWrapWidth(cfg.maxWidth());
        int alpha = Math.max(40, Math.min(255, Math.round(fadeAlpha * 255.0f)));

        String icon = music.playing() ? "♪ " : "❚❚ ";
        String title = music.title() != null ? music.title().trim() : "";
        String artist = music.artist() != null ? music.artist().trim() : "";
        String header = artist.isEmpty() ? (icon + title) : (icon + title + " - " + artist);
        if (!header.isBlank()) {
            int hdrColor = (Math.min(220, alpha) << 24) | (music.playing() ? 0x34D399 : 0xCBD5E1);
            for (FormattedCharSequence seq : client.font.split(Component.literal(header), wrapW)) {
                rows.add(new WrappedRow(seq, client.font.width(seq), hdrColor));
            }
        }

        if (cfg.showLyrics() && lyricWin != null) {
            String active = lyricWin.activeLine() != null ? lyricWin.activeLine().trim() : "";
            if (!active.isEmpty()) {
                int mainColor = (alpha << 24) | 0xFFFFFF;
                for (FormattedCharSequence seq : client.font.split(Component.literal(active), wrapW)) {
                    rows.add(new WrappedRow(seq, client.font.width(seq), mainColor));
                }
            }
            String next = lyricWin.nextLine() != null ? lyricWin.nextLine().trim() : "";
            if (!next.isEmpty()) {
                int nextAlpha = Math.max(30, Math.round(alpha * 0.65f));
                int nextColor = (nextAlpha << 24) | 0x94A3B8;
                List<FormattedCharSequence> nextWrapped = client.font.split(Component.literal(next), wrapW);
                if (!nextWrapped.isEmpty()) {
                    FormattedCharSequence first = nextWrapped.get(0);
                    rows.add(new WrappedRow(first, client.font.width(first), nextColor));
                }
            }
        }
        return rows;
    }

    private static int resolveWrapWidth(String maxWidth) {
        if (maxWidth == null) return 240;
        return switch (maxWidth.toLowerCase(Locale.ROOT)) {
            case "compact" -> 170;
            case "medium" -> 230;
            case "wide" -> 310;
            default -> 260;
        };
    }

    private static float resolveModeScaleMultiplier(String world3dMode) {
        String mode = OverlayClientConfig.MusicHudConfig.normalizeWorld3dMode(world3dMode);
        return switch (mode) {
            case "sky" -> 1.45f;
            case "overhead" -> 0.92f;
            default -> 1.0f;
        };
    }

    private static float updateFadeAlpha(String activeLine) {
        String safe = activeLine == null ? "" : activeLine;
        long now = System.currentTimeMillis();
        if (!safe.equals(lastActiveLine)) {
            lastActiveLine = safe;
            lastLineChangedMs = now;
        }
        long elapsed = Math.max(0L, now - lastLineChangedMs);
        if (elapsed >= FADE_DURATION_MS) return 1.0f;
        float t = elapsed / (float) FADE_DURATION_MS;
        return 0.25f + 0.75f * (t * (2.0f - t));
    }

    private static Vec3 computeSmoothedAnchor(
        Minecraft client,
        Vec3 camPos,
        float camYawDeg,
        float camPitchDeg,
        String world3dMode
    ) {
        if (client.player == null) return camPos;
        String mode = OverlayClientConfig.MusicHudConfig.normalizeWorld3dMode(world3dMode);

        double yawRad = Math.toRadians(camYawDeg);
        double pitchRad = Math.toRadians(camPitchDeg);
        double sinY = Math.sin(yawRad);
        double cosY = Math.cos(yawRad);
        double sinP = Math.sin(pitchRad);
        double cosP = Math.cos(pitchRad);

        double lookX = -sinY * cosP;
        double lookY = -sinP;
        double lookZ = cosY * cosP;
        double upX = -sinY * sinP;
        double upY = cosP;
        double upZ = cosY * sinP;

        double horizX = -sinY;
        double horizZ = cosY;

        Vec3 target;
        double smoothRate;
        switch (mode) {
            case "horizon" -> {
                target = new Vec3(
                    client.player.getX() + horizX * 3.5,
                    client.player.getEyeY() + 1.15,
                    client.player.getZ() + horizZ * 3.5
                );
                smoothRate = 7.0;
            }
            case "overhead" -> {
                target = new Vec3(
                    client.player.getX(),
                    client.player.getY() + client.player.getBbHeight() + 0.85,
                    client.player.getZ()
                );
                smoothRate = 12.0;
            }
            case "sky" -> {
                target = new Vec3(
                    client.player.getX() + horizX * 6.5,
                    client.player.getEyeY() + 3.2,
                    client.player.getZ() + horizZ * 6.5
                );
                smoothRate = 5.5;
            }
            default -> {
                target = new Vec3(
                    camPos.x + lookX * 3.6 + upX * 0.62,
                    camPos.y + lookY * 3.6 + upY * 0.62,
                    camPos.z + lookZ * 3.6 + upZ * 0.62
                );
                smoothRate = 10.0;
            }
        }

        long nowNanos = System.nanoTime();
        double dt = lastFrameNanos == 0L ? 0.016 : Math.min(0.15, Math.max(0.001, (nowNanos - lastFrameNanos) / 1_000_000_000.0));
        lastFrameNanos = nowNanos;

        if (smoothedAnchor == null || !mode.equals(lastAnchorMode) || smoothedAnchor.distanceToSqr(target) > 100.0) {
            lastAnchorMode = mode;
            smoothedAnchor = target;
            return target;
        }
        double blend = 1.0 - Math.exp(-smoothRate * dt);
        smoothedAnchor = smoothedAnchor.lerp(target, blend);
        return smoothedAnchor;
    }

    private static boolean shouldRenderWorld3D(Minecraft client) {
        if (!LoadModerCompanionMod.isCompanionOverlayActive()) {
            return false;
        }
        OverlayClientConfig rootCfg = OverlayClientConfig.getInstance();
        if (!rootCfg.isWorld3dLyricsEnabled()) {
            return false;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod == null || client == null || client.level == null || client.player == null || client.font == null) {
            return false;
        }
        if (mod.isCleanCaptureActive()) {
            return false;
        }
        //? if >=26.1 {
        if (mod.isLastHudHidden()) {
            return false;
        }
        //?} else {
        /*if (client.options != null && client.options.hideGui) {
            return false;
        }*/
        //?}
        OverlayClientConfig.MusicHudConfig cfg = rootCfg.getMusicHud();
        if (cfg == null || !"world3d".equalsIgnoreCase(cfg.style())) {
            return false;
        }
        return mod.shouldRenderPinnedMusicHud(client);
    }

    //? if >=26.1 {
    public static void submitWorld3D(PoseStack poseStack, SubmitNodeCollector collector) {
        if (!fastActive || !LoadModerCompanionMod.isCompanionOverlayActive()) return;
        Minecraft client = Minecraft.getInstance();
        if (poseStack == null || collector == null || !shouldRenderWorld3D(client)) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        OverlayProtocol.MusicHudState music = mod.getLatestMusicHudState();
        OverlayClientConfig.MusicHudConfig cfg = OverlayClientConfig.getInstance().getMusicHud();
        Camera camera = client.gameRenderer != null ? client.gameRenderer.mainCamera() : null;
        if (camera == null) return;

        OverlayProtocol.ResolvedLyricWindow lyricWin = music.resolveLinesAt(System.currentTimeMillis());
        float fadeAlpha = updateFadeAlpha(lyricWin.activeLine());
        List<WrappedRow> rows = getOrBuildRows(client, music, lyricWin, cfg, fadeAlpha);
        if (rows.isEmpty()) return;

        Vec3 camPos = camera.position();
        Vec3 anchor = computeSmoothedAnchor(client, camPos, camera.yRot(), camera.xRot(), cfg.world3dMode());
        float worldScale = 0.022f
            * OverlayClientConfig.MusicHudConfig.clampScale(cfg.scale())
            * resolveModeScaleMultiplier(cfg.world3dMode());
        int lineStep = 11;
        int totalH = rows.size() * lineStep;
        int bgAlpha = Math.max(20, Math.round(fadeAlpha * 92.0f));
        int bgColor = (bgAlpha << 24) | 0x060B08;

        poseStack.pushPose();
        poseStack.translate(anchor.x - camPos.x, anchor.y - camPos.y, anchor.z - camPos.z);
        poseStack.rotate(camera.rotation());
        poseStack.scale(worldScale, -worldScale, worldScale);

        float startY = -totalH / 2.0f;
        for (int i = 0; i < rows.size(); i++) {
            WrappedRow row = rows.get(i);
            float drawX = -row.width() / 2.0f;
            float drawY = startY + i * lineStep;
            collector.submitText(
                poseStack,
                drawX,
                drawY,
                row.seq(),
                true,
                Font.DisplayMode.SEE_THROUGH,
                FULL_BRIGHT,
                row.argb(),
                bgColor,
                0
            );
        }
        poseStack.popPose();
    }
    //?} else {
    /*public static void renderLegacyWorld3D(PoseStack poseStack, MultiBufferSource bufferSource, Camera camera) {
        if (!fastActive || !LoadModerCompanionMod.isCompanionOverlayActive()) return;
        Minecraft client = Minecraft.getInstance();
        if (poseStack == null || bufferSource == null || camera == null || !shouldRenderWorld3D(client)) {
            return;
        }
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        OverlayProtocol.MusicHudState music = mod.getLatestMusicHudState();
        OverlayClientConfig.MusicHudConfig cfg = OverlayClientConfig.getInstance().getMusicHud();

        OverlayProtocol.ResolvedLyricWindow lyricWin = music.resolveLinesAt(System.currentTimeMillis());
        float fadeAlpha = updateFadeAlpha(lyricWin.activeLine());
        List<WrappedRow> rows = getOrBuildRows(client, music, lyricWin, cfg, fadeAlpha);
        if (rows.isEmpty()) return;

        Vec3 camPos = camera.getPosition();
        Vec3 anchor = computeSmoothedAnchor(client, camPos, camera.getYRot(), camera.getXRot(), cfg.world3dMode());
        float worldScale = 0.022f
            * OverlayClientConfig.MusicHudConfig.clampScale(cfg.scale())
            * resolveModeScaleMultiplier(cfg.world3dMode());
        int lineStep = 11;
        int totalH = rows.size() * lineStep;
        int bgAlpha = Math.max(20, Math.round(fadeAlpha * 92.0f));
        int bgColor = (bgAlpha << 24) | 0x060B08;

        poseStack.pushPose();
        poseStack.translate(anchor.x - camPos.x, anchor.y - camPos.y, anchor.z - camPos.z);
        poseStack.mulPose(camera.rotation());
        //? if >=1.21 {
        poseStack.scale(worldScale, -worldScale, worldScale);
        //?} else {
        poseStack.scale(-worldScale, -worldScale, worldScale);
        //?}

        var matrix = poseStack.last().pose();
        float startY = -totalH / 2.0f;
        for (int i = 0; i < rows.size(); i++) {
            WrappedRow row = rows.get(i);
            float drawX = -row.width() / 2.0f;
            float drawY = startY + i * lineStep;
            client.font.drawInBatch(
                row.seq(),
                drawX,
                drawY,
                row.argb(),
                true,
                matrix,
                bufferSource,
                Font.DisplayMode.SEE_THROUGH,
                bgColor,
                FULL_BRIGHT
            );
        }
        poseStack.popPose();
    }*/
    //?}
}
