package dev.loadmoder.companion.gui;

import com.mojang.blaze3d.platform.InputConstants;
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.compat.GraphicsCompatDetector;
import dev.loadmoder.companion.config.CompanionI18n;
import dev.loadmoder.companion.config.OverlayClientConfig;
import dev.loadmoder.companion.hotswap.HotSwapAgent;
import dev.loadmoder.companion.platform.PlatformBridge;
import net.minecraft.client.Minecraft;
//? if >=26.4 {
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.GuiPipeline;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.resources.Identifier;
//?} elif >=26.1 {
/*import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.resources.Identifier;*/
//?} else {
/*import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.resources.ResourceLocation;*/
//?}
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Pure vanilla 5-tab responsive in-game settings screen (zero external GUI library dependencies)
 * across MC 1.20.1 - 26.4.1.
 */
public final class LoadModerConfigScreen extends Screen {
    private static final int TAB_OVERLAY = 0;
    private static final int TAB_HUD = 1;
    private static final int TAB_PERF = 2;
    private static final int TAB_INFO = 3;
    private static final int TAB_ABOUT = 4;

    private static final String MOD_VERSION = "2.0.1";
    private static final String GITHUB_REPO_URL = "https://github.com/2Hafast8/LoadModer";
    private static final String GITHUB_ISSUES_URL = "https://github.com/2Hafast8/LoadModer/issues";

    private static final int COL_BACKDROP = 0xD4070B09;
    private static final int COL_PANEL_BG = 0xF0101714;
    private static final int COL_CARD_BG = 0xE8151D19;
    private static final int COL_BORDER = 0xFF23302A;
    private static final int COL_EMERALD = 0xFF10B981;
    private static final int COL_EMERALD_LIGHT = 0xFF34D399;
    private static final int COL_EMERALD_SOFT = 0xFF6EE7B7;
    private static final int COL_EMERALD_BORDER = 0x6610B981;
    private static final int COL_TEXT = 0xFFF3F4F6;
    private static final int COL_MUTED = 0xFF8EA197;
    private static final int COL_AMBER = 0xFFFBBF24;

    //? if >=26.1 {
    private static final Identifier LOGO_TEXTURE = Identifier.fromNamespaceAndPath("loadmoder_companion", "icon.png");
    //?} elif >=1.21 {
    /*private static final ResourceLocation LOGO_TEXTURE = ResourceLocation.fromNamespaceAndPath("loadmoder_companion", "icon.png");*/
    //?} else {
    /*private static final ResourceLocation LOGO_TEXTURE = new ResourceLocation("loadmoder_companion", "icon.png");*/
    //?}

    private final Screen parent;
    private final OverlayClientConfig config = OverlayClientConfig.getInstance();
    private final GraphicsCompatDetector.DetectedGraphicsStack graphicsStack = GraphicsCompatDetector.getCached();

    private static final int CAPTURE_NONE = 0;
    private static final int CAPTURE_OVERLAY = 1;
    private static final int CAPTURE_RADIAL = 2;

    private int activeTab = TAB_OVERLAY;
    private int captureTarget = CAPTURE_NONE;
    private String statusBanner = null;
    private int scrollOffset = 0;
    private int contentHeight = 0;

    private int panelLeft;
    private int panelRight;
    private int panelWidth;
    private int contentTop;
    private int contentBottom;

    private record WrappedGuideSection(String heading, List<List<FormattedCharSequence>> bullets) {}
    private List<WrappedGuideSection> cachedInfoSections = List.of();

    public LoadModerConfigScreen(Screen parent) {
        super(Component.literal("LoadModer Companion"));
        this.parent = parent;
    }

    @Override
    protected void init() {
        super.init();

        this.panelWidth = Math.max(256, Math.min(this.width - 20, 444));
        this.panelLeft = (this.width - this.panelWidth) / 2;
        this.panelRight = this.panelLeft + this.panelWidth;
        int tabY = 50;
        this.contentTop = 76;
        this.contentBottom = Math.max(this.contentTop + 72, this.height - 46);

        int tabGap = 4;
        int tabCount = 5;
        int tabW = (this.panelWidth - (tabGap * (tabCount - 1))) / tabCount;
        String[] tabLabels = {
            activeTab == TAB_OVERLAY ? "> Overlay" : "Overlay",
            activeTab == TAB_HUD ? "> HUD" : "HUD",
            activeTab == TAB_PERF ? tr("> Performance", "> Performa") : tr("Performance", "Performa"),
            activeTab == TAB_INFO ? "> Info" : "Info",
            activeTab == TAB_ABOUT ? tr("> About", "> Tentang") : tr("About", "Tentang")
        };
        for (int i = 0; i < tabCount; i++) {
            final int tabIdx = i;
            int tx = this.panelLeft + i * (tabW + tabGap);
            int w = (i == tabCount - 1) ? (this.panelRight - tx) : tabW;
            addRenderableWidget(
                Button.builder(Component.literal(tabLabels[i]), b -> switchTab(tabIdx))
                    .bounds(tx, tabY, w, 20)
                    .build()
            );
        }

        if (activeTab == TAB_INFO) {
            rebuildInfoTabCache();
        }
        this.contentHeight = computeContentHeight();
        int maxScroll = getMaxScroll();
        if (this.scrollOffset > maxScroll) this.scrollOffset = maxScroll;
        if (this.scrollOffset < 0) this.scrollOffset = 0;

        int innerX = this.panelLeft + 10;
        int innerW = this.panelWidth - 20 - (maxScroll > 0 ? 8 : 0);
        int baseY = this.contentTop + 8 - this.scrollOffset;

        if (activeTab == TAB_OVERLAY) {
            buildOverlayTabWidgets(innerX, innerW, baseY);
        } else if (activeTab == TAB_HUD) {
            buildHudTabWidgets(innerX, innerW, baseY);
        } else if (activeTab == TAB_PERF) {
            buildPerfTabWidgets(innerX, innerW, baseY);
        } else if (activeTab == TAB_ABOUT) {
            buildAboutTabWidgets(innerX, innerW, baseY);
        }

        int footerY = this.height - 28;
        int doneW = Math.min(180, this.panelWidth - 16);
        addRenderableWidget(
            Button.builder(Component.literal(tr("Done & Save", "Selesai & Simpan")), b -> onClose())
                .bounds((this.width - doneW) / 2, footerY, doneW, 20)
                .build()
        );
    }

    private static String tr(String en, String id) {
        return CompanionI18n.tr(en, id);
    }

    private void buildOverlayTabWidgets(int x, int w, int y) {
        int gap = 6;
        int halfW = (w - gap) / 2;

        int row1 = y + 16;
        int resetW = Math.min(92, w / 3);
        int bindW = w - resetW - gap;

        String keyLabel = captureTarget == CAPTURE_OVERLAY
            ? tr("Press a key... (ESC cancels)", "Tekan tombol... (ESC batal)")
            : tr("Overlay Keybind: ", "Keybind Overlay: ") + config.getKeybind().displayLabel();
        addScrollableButton(keyLabel, x, row1, bindW, 20, b -> {
            captureTarget = (captureTarget == CAPTURE_OVERLAY) ? CAPTURE_NONE : CAPTURE_OVERLAY;
            statusBanner = captureTarget == CAPTURE_OVERLAY
                ? tr("Press a new key combo (e.g. Shift+Tab, RightShift, F8)...", "Tekan kombinasi tombol baru (contoh: Shift+Tab, RightShift, F8)...")
                : null;
            rebuild();
        });
        addScrollableButton(tr("Reset Default", "Reset Default"), x + bindW + gap, row1, resetW, 20, b -> {
            captureTarget = CAPTURE_NONE;
            config.setKeybind(OverlayClientConfig.OverlayKeybind.defaultBind());
            saveAndSync();
            statusBanner = tr("Overlay keybind reset to Shift+Tab.", "Keybind Overlay dikembalikan ke Shift+Tab.");
            rebuild();
        });

        int row2 = row1 + 24;
        String radialLabel = captureTarget == CAPTURE_RADIAL
            ? tr("Press a key... (ESC cancels)", "Tekan tombol... (ESC batal)")
            : "Radial Wheel: " + config.getRadialKeybind().displayLabel();
        addScrollableButton(radialLabel, x, row2, bindW, 20, b -> {
            captureTarget = (captureTarget == CAPTURE_RADIAL) ? CAPTURE_NONE : CAPTURE_RADIAL;
            statusBanner = captureTarget == CAPTURE_RADIAL
                ? tr("Press a new Radial Wheel key combo (e.g. Alt+Q, Grave)...", "Tekan kombinasi tombol Radial Wheel baru (contoh: Alt+Q, Grave)...")
                : null;
            rebuild();
        });
        addScrollableButton(tr("Reset Default", "Reset Default"), x + bindW + gap, row2, resetW, 20, b -> {
            captureTarget = CAPTURE_NONE;
            config.setRadialKeybind(OverlayClientConfig.OverlayKeybind.defaultRadialBind());
            saveAndSync();
            statusBanner = tr("Radial Wheel keybind reset to Alt+Q.", "Keybind Radial Wheel dikembalikan ke Alt+Q.");
            rebuild();
        });

        int row3 = row2 + 24;
        addScrollableButton(
            "Overlay: " + (config.isOverlayEnabled() ? tr("ON", "AKTIF") : tr("OFF (KILL)", "MATI TOTAL")),
            x, row3, halfW, 20,
            b -> {
                boolean nextEnabled = !config.isOverlayEnabled();
                LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
                if (mod != null) {
                    mod.setMasterOverlayEnabled(nextEnabled, true);
                } else {
                    config.setOverlayEnabled(nextEnabled);
                    config.save();
                }
                statusBanner = nextEnabled
                    ? tr("Master Overlay enabled — bridge reconnecting automatically.", "Master Overlay diaktifkan — bridge menyambung ulang otomatis.")
                    : tr("Master Overlay disabled completely (~0% MC & Desktop overhead).", "Master Overlay dimatikan total (~0% beban MC & Desktop).");
                rebuild();
            }
        );
        addScrollableButton(
            "Auto-Pause SP: " + (config.isPauseOnOpen() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x + halfW + gap, row3, w - halfW - gap, 20,
            b -> {
                config.setPauseOnOpen(!config.isPauseOnOpen());
                saveAndSync();
                rebuild();
            }
        );

        int row4 = row3 + 24;
        addScrollableButton(tr("Reconnect Desktop", "Hubungkan Ulang Desktop"), x, row4, halfW, 20, b -> {
            if (!config.isOverlayEnabled()) {
                statusBanner = tr("Overlay is completely OFF. Enable Overlay first.", "Overlay sedang MATI TOTAL. Aktifkan Overlay terlebih dahulu.");
                return;
            }
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            if (mod != null && mod.getBridgeClient() != null) {
                mod.getBridgeClient().triggerReconnectNow();
                statusBanner = tr("Reconnecting to LoadModer Desktop...", "Mencoba menyambungkan ulang ke LoadModer Desktop...");
            } else {
                statusBanner = tr("Bridge client is not ready yet.", "Bridge client belum siap.");
            }
        });
        addScrollableButton(tr("Reset All Settings", "Reset Semua Setelan"), x + halfW + gap, row4, w - halfW - gap, 20, b -> {
            captureTarget = CAPTURE_NONE;
            config.setKeybind(OverlayClientConfig.OverlayKeybind.defaultBind());
            config.setRadialKeybind(OverlayClientConfig.OverlayKeybind.defaultRadialBind());
            config.setRadialSlots(OverlayClientConfig.DEFAULT_RADIAL_SLOTS);
            config.setOverlayEnabled(true);
            config.setPauseOnOpen(true);
            config.setPrivacyGuard(OverlayClientConfig.PrivacyGuardConfig.defaultConfig());
            config.setHudConfig(OverlayClientConfig.HudPinConfig.defaultConfig());
            config.setStreamChatHud(OverlayClientConfig.StreamChatHudConfig.defaultConfig());
            config.setVoiceHud(OverlayClientConfig.VoiceHudConfig.defaultConfig());
            config.setMusicHud(OverlayClientConfig.MusicHudConfig.defaultConfig());
            config.setAutoMuteGameMusic(true);
            config.setWorld3dLyricsEnabled(false);
            config.setWaypointHud(OverlayClientConfig.WaypointHudConfig.defaultConfig());
            config.setChatHistory(OverlayClientConfig.ChatHistoryConfig.defaultConfig());
            config.setGpuUploadMode(OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT);
            config.setShaderCompatMode(OverlayClientConfig.ShaderCompatMode.AUTO);
            config.setFrameQueueLimit(4);
            config.setShowDebugHud(false);
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            if (mod != null) {
                mod.syncConfigFromExternalScreen();
            } else {
                config.save();
            }
            statusBanner = tr("All settings restored to defaults.", "Semua pengaturan dikembalikan ke setelan awal.");
            rebuild();
        });

        OverlayClientConfig.PrivacyGuardConfig pg = config.getPrivacyGuard();
        int privRow1 = y + 136;
        addScrollableButton(
            "Privacy Guard: " + (pg.enabled() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, privRow1, halfW, 20,
            b -> updatePrivacy(new OverlayClientConfig.PrivacyGuardConfig(
                !pg.enabled(), pg.censorCoords(), pg.censorServerIp(),
                pg.censorWorldName(), pg.censorChatAndPlayers()
            ))
        );
        addScrollableButton(
            tr("Hide XYZ/Biome: ", "Sensor XYZ/Bioma: ") + onOff(pg.censorCoords()),
            x + halfW + gap, privRow1, w - halfW - gap, 20,
            b -> updatePrivacy(new OverlayClientConfig.PrivacyGuardConfig(
                pg.enabled(), !pg.censorCoords(), pg.censorServerIp(),
                pg.censorWorldName(), pg.censorChatAndPlayers()
            ))
        );

        OverlayClientConfig.WaypointHudConfig wh = config.getWaypointHud();
        OverlayClientConfig.ChatHistoryConfig ch = config.getChatHistory();
        int gpRow1 = privRow1 + 24;
        addScrollableButton(
            "Auto Death Pin: " + (wh.autoDeathPin() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, gpRow1, halfW, 20,
            b -> updateWaypointHud(new OverlayClientConfig.WaypointHudConfig(
                wh.pinned(), wh.position(), wh.compact(), !wh.autoDeathPin(), wh.activeWaypointId()
            ))
        );
        addScrollableButton(
            tr("Chat Mention Alert: ", "Mention Alert Chat: ") + (ch.mentionAlertEnabled() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x + halfW + gap, gpRow1, w - halfW - gap, 20,
            b -> updateChatHistory(new OverlayClientConfig.ChatHistoryConfig(
                !ch.mentionAlertEnabled(), ch.mentionKeywords()
            ))
        );

        int gpRow2 = gpRow1 + 24;
        addScrollableButton(
            tr("Auto-Mute Game/Melody Music: ", "Auto-Mute Musik Game/Melody: ") + (config.isAutoMuteGameMusic() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, gpRow2, w, 20,
            b -> {
                config.setAutoMuteGameMusic(!config.isAutoMuteGameMusic());
                saveAndSync();
                statusBanner = tr("Game & Melody auto-mute updated and synced to Desktop.", "Auto-Mute Musik Game & Melody diperbarui & disinkronkan ke Desktop.");
                rebuild();
            }
        );
    }

    private void buildHudTabWidgets(int x, int w, int y) {
        int gap = 6;
        int halfW = (w - gap) / 2;

        OverlayClientConfig.HudPinConfig hud = config.getHudConfig();
        int row1 = y + 16;
        addScrollableButton(
            "Telemetry HUD: " + (hud.pinned() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, row1, halfW, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                !hud.pinned(), hud.position(), hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );
        addScrollableButton(
            tr("Position: ", "Posisi: ") + formatCornerLabel(hud.position()),
            x + halfW + gap, row1, w - halfW - gap, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), nextCornerPosition(hud.position()), hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );

        int row2 = row1 + 24;
        addScrollableButton(
            tr("Telemetry Layout: ", "Tampilan Telemetry: ") + (hud.compact() ? tr("Compact", "Ringkas (Compact)") : tr("Detailed", "Detail Lengkap")),
            x, row2, w, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), !hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );

        OverlayClientConfig.WaypointHudConfig wh = config.getWaypointHud();
        int row3 = row2 + 24;
        addScrollableButton(
            "Waypoint HUD: " + (wh.pinned() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, row3, halfW, 20,
            b -> updateWaypointHud(new OverlayClientConfig.WaypointHudConfig(
                !wh.pinned(), wh.position(), wh.compact(), wh.autoDeathPin(), wh.activeWaypointId()
            ))
        );
        addScrollableButton(
            tr("Position: ", "Posisi: ") + formatCornerLabel(wh.position()),
            x + halfW + gap, row3, w - halfW - gap, 20,
            b -> updateWaypointHud(new OverlayClientConfig.WaypointHudConfig(
                wh.pinned(), nextCornerPosition(wh.position()), wh.compact(), wh.autoDeathPin(), wh.activeWaypointId()
            ))
        );

        OverlayClientConfig.VoiceHudConfig vh = config.getVoiceHud();
        int row4 = row3 + 24;
        addScrollableButton(
            "Voice HUD: " + (vh.pinned() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, row4, halfW, 20,
            b -> updateVoiceHud(new OverlayClientConfig.VoiceHudConfig(
                !vh.pinned(), vh.position(), vh.compact(), vh.showGroup(), vh.showSpeakers()
            ))
        );
        addScrollableButton(
            tr("Position: ", "Posisi: ") + formatCornerLabel(vh.position()),
            x + halfW + gap, row4, w - halfW - gap, 20,
            b -> updateVoiceHud(new OverlayClientConfig.VoiceHudConfig(
                vh.pinned(), nextCornerPosition(vh.position()), vh.compact(), vh.showGroup(), vh.showSpeakers()
            ))
        );

        OverlayClientConfig.MusicHudConfig mh = config.getMusicHud();
        int row5 = row4 + 24;
        addScrollableButton(
            tr("Music & Lyrics: ", "Musik & Lirik: ") + (mh.pinned() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, row5, halfW, 20,
            b -> updateMusicHud(new OverlayClientConfig.MusicHudConfig(
                !mh.pinned(), mh.position(), mh.compact(), mh.showLyrics(), mh.style(), mh.world3dMode(), mh.scale(), mh.maxWidth()
            ))
        );
        addScrollableButton(
            tr("Style: ", "Gaya: ") + formatMusicStyleLabel(mh.style()),
            x + halfW + gap, row5, w - halfW - gap, 20,
            b -> updateMusicHud(new OverlayClientConfig.MusicHudConfig(
                mh.pinned(), mh.position(), mh.compact(), mh.showLyrics(), nextMusicStyle(mh.style()), mh.world3dMode(), mh.scale(), mh.maxWidth()
            ))
        );

        int row6 = row5 + 24;
        addScrollableButton(
            tr("World 3D Lyrics: ", "Lirik 3D Dunia: ") + (config.isWorld3dLyricsEnabled() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, row6, halfW, 20,
            b -> {
                config.setWorld3dLyricsEnabled(!config.isWorld3dLyricsEnabled());
                saveAndSync();
                rebuild();
            }
        );
        addScrollableButton(
            tr("3D Anchor: ", "Arah 3D: ") + formatWorld3dModeLabel(mh.world3dMode()),
            x + halfW + gap, row6, w - halfW - gap, 20,
            b -> updateMusicHud(new OverlayClientConfig.MusicHudConfig(
                mh.pinned(), mh.position(), mh.compact(), mh.showLyrics(), mh.style(), nextWorld3dMode(mh.world3dMode()), mh.scale(), mh.maxWidth()
            ))
        );

        OverlayClientConfig.StreamChatHudConfig sc = config.getStreamChatHud();
        int row7 = row6 + 24;
        addScrollableButton(
            "Stream Chat HUD: " + (sc.pinned() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")),
            x, row7, halfW, 20,
            b -> updateStreamChatHud(new OverlayClientConfig.StreamChatHudConfig(
                !sc.pinned(), sc.position(), sc.compact(), sc.maxMessages()
            ))
        );
        addScrollableButton(
            tr("Position: ", "Posisi: ") + formatCornerLabel(sc.position()),
            x + halfW + gap, row7, w - halfW - gap, 20,
            b -> updateStreamChatHud(new OverlayClientConfig.StreamChatHudConfig(
                sc.pinned(), nextCornerPosition(sc.position()), sc.compact(), sc.maxMessages()
            ))
        );
    }

    private void buildPerfTabWidgets(int x, int w, int y) {
        int gap = 6;
        int halfW = (w - gap) / 2;

        int row0 = y + 82;
        addScrollableButton(
            tr("Power Profile: ", "Profil Daya: ") + config.getPowerProfile().label(),
            x, row0, halfW, 20,
            b -> {
                OverlayClientConfig.PowerProfilePref[] vals = OverlayClientConfig.PowerProfilePref.values();
                OverlayClientConfig.PowerProfilePref cur = config.getPowerProfile();
                OverlayClientConfig.PowerProfilePref next = vals[(cur.ordinal() + 1) % vals.length];
                config.setPowerProfile(next);
                saveAndSync();
                statusBanner = tr("Power Profile set to ", "Profil Daya diubah ke ") + next.label() + tr(" (synced to Desktop).", " (sinkron ke Desktop).");
                rebuild();
            }
        );
        addScrollableButton(
            "Render: " + config.getOverlayRenderMode().label(),
            x + halfW + gap, row0, w - halfW - gap, 20,
            b -> {
                OverlayClientConfig.RenderModePref[] vals = OverlayClientConfig.RenderModePref.values();
                OverlayClientConfig.RenderModePref cur = config.getOverlayRenderMode();
                OverlayClientConfig.RenderModePref next = vals[(cur.ordinal() + 1) % vals.length];
                config.setOverlayRenderMode(next);
                saveAndSync();
                statusBanner = tr("Overlay Render Mode set to ", "Mode Render Overlay diubah ke ") + next.label() + ".";
                rebuild();
            }
        );

        int row0b = row0 + 24;
        addScrollableButton(
            tr("Visual Blur: ", "Efek Visual Blur: ") + config.getBlurMode().label(),
            x, row0b, w, 20,
            b -> {
                OverlayClientConfig.BlurModePref[] vals = OverlayClientConfig.BlurModePref.values();
                OverlayClientConfig.BlurModePref cur = config.getBlurMode();
                OverlayClientConfig.BlurModePref next = vals[(cur.ordinal() + 1) % vals.length];
                config.setBlurMode(next);
                saveAndSync();
                statusBanner = tr("Blur Mode set to ", "Mode Blur diubah ke ") + next.label() + tr(" (synced to Desktop).", " (sinkron ke Desktop).");
                rebuild();
            }
        );

        int row1 = row0b + 24;
        addScrollableButton(
            tr("GPU Upload Mode: ", "Mode Upload GPU: ") + config.getGpuUploadMode().label(),
            x, row1, w, 20,
            b -> {
                OverlayClientConfig.GpuUploadMode next =
                    config.getGpuUploadMode() == OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT
                        ? OverlayClientConfig.GpuUploadMode.SAFE_FULL
                        : OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT;
                config.setGpuUploadMode(next);
                config.save();
                statusBanner = tr("GPU Mode set to ", "Mode GPU diubah ke ") + next.label() + ".";
                rebuild();
            }
        );

        int row2 = row1 + 24;
        addScrollableButton(
            tr("Shader/Sodium Compat: ", "Kompatibilitas Shader/Sodium: ") + config.getShaderCompatMode().label(),
            x, row2, w, 20,
            b -> {
                OverlayClientConfig.ShaderCompatMode next =
                    config.getShaderCompatMode() == OverlayClientConfig.ShaderCompatMode.AUTO
                        ? OverlayClientConfig.ShaderCompatMode.SAFE_POST_HUD
                        : OverlayClientConfig.ShaderCompatMode.AUTO;
                config.setShaderCompatMode(next);
                config.save();
                statusBanner = tr("Compat mode set to ", "Mode kompatibilitas diubah ke ") + next.label() + ".";
                rebuild();
            }
        );

        int row3 = row2 + 24;
        addScrollableButton(
            tr("Frame Queue: ", "Antrean Frame: ") + config.getFrameQueueLimit() + " frames",
            x, row3, halfW, 20,
            b -> {
                int cur = config.getFrameQueueLimit();
                int next = cur <= 2 ? 4 : (cur <= 4 ? 6 : (cur <= 6 ? 8 : 2));
                config.setFrameQueueLimit(next);
                config.save();
                rebuild();
            }
        );
        addScrollableButton(
            "Debug HUD: " + (config.isShowDebugHud() ? tr("YES", "YA") : tr("NO", "TIDAK")),
            x + halfW + gap, row3, w - halfW - gap, 20,
            b -> {
                config.setShowDebugHud(!config.isShowDebugHud());
                config.save();
                rebuild();
            }
        );

        int row4 = row3 + 42;
        addScrollableButton(tr("Reload Shaders (Iris/Oculus)", "Reload Shader (Iris/Oculus)"), x, row4, halfW, 20, b -> {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            Minecraft mc = this.minecraft;
            if (mod != null && mc != null) {
                mod.getRenderer().triggerLiveAssetReload(mc, "shader");
                statusBanner = graphicsStack.hasShaderMod()
                    ? tr("Reloading shader pipeline live...", "Memuat ulang pipeline shader secara langsung...")
                    : tr("No shader mod (Iris/Oculus) detected in this session.", "Mod shader (Iris/Oculus) tidak terdeteksi di sesi ini.");
            }
        });
        addScrollableButton(tr("Reload Resource Packs", "Reload Resource Pack"), x + halfW + gap, row4, w - halfW - gap, 20, b -> {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            Minecraft mc = this.minecraft;
            if (mod != null && mc != null) {
                mod.getRenderer().triggerLiveAssetReload(mc, "resourcepack");
                statusBanner = tr("Reloading resource packs live...", "Memuat ulang Resource Pack secara langsung...");
            }
        });
    }

    private void buildAboutTabWidgets(int x, int w, int y) {
        int gap = 6;
        int halfW = (w - gap) / 2;
        int btnY = y + 174;

        addScrollableButton(tr("Open GitHub Repository", "Buka GitHub Repository"), x, btnY, halfW, 20, b -> {
            boolean ok = openExternalUrl(GITHUB_REPO_URL);
            statusBanner = ok
                ? tr("Opening LoadModer GitHub repository in browser...", "Membuka repositori GitHub LoadModer di peramban...")
                : "URL: " + GITHUB_REPO_URL;
        });
        addScrollableButton(tr("Report Bug (Issues)", "Laporkan Bug (Issues)"), x + halfW + gap, btnY, w - halfW - gap, 20, b -> {
            boolean ok = openExternalUrl(GITHUB_ISSUES_URL);
            statusBanner = ok
                ? tr("Opening GitHub Issues page in browser...", "Membuka halaman GitHub Issues di peramban...")
                : "URL: " + GITHUB_ISSUES_URL;
        });
    }

    private void addScrollableButton(String label, int x, int y, int w, int h, Button.OnPress onPress) {
        if (y < this.contentTop || y + h > this.contentBottom) {
            return;
        }
        Button btn = Button.builder(Component.literal(label), onPress).bounds(x, y, w, h).build();
        addRenderableWidget(btn);
    }

    private void rebuildInfoTabCache() {
        int wrapW = Math.max(160, this.panelWidth - 44);
        List<WrappedGuideSection> sections = new ArrayList<>();
        for (GuideEntry entry : getGuideEntries()) {
            List<List<FormattedCharSequence>> wrappedBullets = new ArrayList<>(entry.bullets().length);
            for (String bullet : entry.bullets()) {
                wrappedBullets.add(this.font.split(Component.literal("- " + bullet), wrapW));
            }
            sections.add(new WrappedGuideSection(entry.heading(), wrappedBullets));
        }
        this.cachedInfoSections = sections;
    }

    private int computeContentHeight() {
        if (activeTab == TAB_OVERLAY) {
            return 216;
        }
        if (activeTab == TAB_HUD) {
            return 212;
        }
        if (activeTab == TAB_PERF) {
            return 266;
        }
        if (activeTab == TAB_ABOUT) {
            return 208;
        }
        int total = 100;
        for (WrappedGuideSection section : this.cachedInfoSections) {
            total += 13;
            for (List<FormattedCharSequence> lines : section.bullets()) {
                total += lines.size() * 11 + 2;
            }
            total += 6;
        }
        return total;
    }

    private int getMaxScroll() {
        int viewH = Math.max(1, this.contentBottom - this.contentTop);
        return Math.max(0, this.contentHeight - viewH + 10);
    }

    private void updateHud(OverlayClientConfig.HudPinConfig next) {
        config.setHudConfig(next);
        saveAndSync();
        statusBanner = tr("Pinned HUD settings updated and synced to Desktop.", "Setelan Pinned HUD diperbarui & disinkronkan ke Desktop.");
        rebuild();
    }

    private void updateStreamChatHud(OverlayClientConfig.StreamChatHudConfig next) {
        config.setStreamChatHud(next);
        saveAndSync();
        statusBanner = tr("Stream Chat HUD pin updated and synced to Desktop.", "Setelan Pin Stream Chat HUD diperbarui & disinkronkan ke Desktop.");
        rebuild();
    }

    private void updateVoiceHud(OverlayClientConfig.VoiceHudConfig next) {
        config.setVoiceHud(next);
        saveAndSync();
        statusBanner = tr("Voice HUD pin updated and synced to Desktop.", "Setelan Pin Voice HUD diperbarui & disinkronkan ke Desktop.");
        rebuild();
    }

    private void updateMusicHud(OverlayClientConfig.MusicHudConfig next) {
        config.setMusicHud(next);
        saveAndSync();
        statusBanner = tr("Music & Lyrics HUD pin updated and synced to Desktop.", "Setelan Pin Musik & Lirik HUD diperbarui & disinkronkan ke Desktop.");
        rebuild();
    }

    private void updateWaypointHud(OverlayClientConfig.WaypointHudConfig next) {
        config.setWaypointHud(next);
        saveAndSync();
        statusBanner = tr("Waypoint HUD & Auto Death Pin updated and synced.", "Setelan Waypoint HUD & Auto Death Pin diperbarui & disinkronkan.");
        rebuild();
    }

    private void updateChatHistory(OverlayClientConfig.ChatHistoryConfig next) {
        config.setChatHistory(next);
        saveAndSync();
        statusBanner = tr("Chat Mention Alert updated and synced to Desktop.", "Setelan Mention Alert Chat diperbarui & disinkronkan ke Desktop.");
        rebuild();
    }

    private void updatePrivacy(OverlayClientConfig.PrivacyGuardConfig next) {
        config.setPrivacyGuard(next);
        saveAndSync();
        statusBanner = tr("Privacy Guard settings updated and synced to Desktop.", "Setelan Privacy Guard diperbarui & disinkronkan ke Desktop.");
        rebuild();
    }

    private static String onOff(boolean v) {
        return v ? "ON" : "OFF";
    }

    private static String nextCornerPosition(String current) {
        String norm = OverlayClientConfig.HudPinConfig.normalizePosition(current);
        return switch (norm) {
            case "top-left" -> "top-right";
            case "top-right" -> "bottom-left";
            case "bottom-left" -> "bottom-right";
            default -> "top-left";
        };
    }

    private static String nextMusicStyle(String current) {
        String norm = OverlayClientConfig.MusicHudConfig.normalizeStyle(current);
        return switch (norm) {
            case "floating" -> "world3d";
            case "world3d" -> "card";
            default -> "floating";
        };
    }

    private static String formatMusicStyleLabel(String style) {
        String norm = OverlayClientConfig.MusicHudConfig.normalizeStyle(style);
        return switch (norm) {
            case "world3d" -> "World 3D";
            case "card" -> tr("Card", "Kartu");
            default -> "Floating";
        };
    }

    private static String nextWorld3dMode(String current) {
        String norm = OverlayClientConfig.MusicHudConfig.normalizeWorld3dMode(current);
        return switch (norm) {
            case "camera" -> "horizon";
            case "horizon" -> "overhead";
            case "overhead" -> "sky";
            default -> "camera";
        };
    }

    private static String formatWorld3dModeLabel(String mode) {
        String norm = OverlayClientConfig.MusicHudConfig.normalizeWorld3dMode(mode);
        return switch (norm) {
            case "horizon" -> tr("Front Horizon", "Depan Horizon");
            case "overhead" -> tr("Overhead (F5)", "Atas Kepala (F5)");
            case "sky" -> tr("In Sky", "Di Langit");
            default -> tr("Follow Camera", "Ikuti Kamera");
        };
    }

    private static String formatCornerLabel(String pos) {
        String norm = OverlayClientConfig.HudPinConfig.normalizePosition(pos);
        return switch (norm) {
            case "top-right" -> tr("Top Right", "Kanan Atas");
            case "bottom-left" -> tr("Bottom Left", "Kiri Bawah");
            case "bottom-right" -> tr("Bottom Right", "Kanan Bawah");
            default -> tr("Top Left", "Kiri Atas");
        };
    }

    private void switchTab(int nextTab) {
        captureTarget = CAPTURE_NONE;
        activeTab = nextTab;
        scrollOffset = 0;
        rebuild();
    }

    private void rebuild() {
        clearWidgets();
        init();
    }

    private void saveAndSync() {
        config.save();
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod != null) {
            mod.applyAndSyncConfigFromClient();
        }
    }

    private static boolean openExternalUrl(String url) {
        try {
            String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            if (os.contains("win")) {
                new ProcessBuilder("cmd", "/c", "start", "", url).start();
                return true;
            }
            if (os.contains("mac")) {
                new ProcessBuilder("open", url).start();
                return true;
            }
            new ProcessBuilder("xdg-open", url).start();
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private record GuideEntry(String heading, String[] bullets) {}

    private List<GuideEntry> getGuideEntries() {
        String bind = config.getKeybind().displayLabel();
        String radialBind = config.getRadialKeybind().displayLabel();
        List<GuideEntry> list = new ArrayList<>();
        list.add(new GuideEntry(
            tr("1. iGPU-Safe Native Overlay & Hybrid Navigation (Phase 0+1)", "1. Native Overlay Hemat iGPU & Navigasi Hybrid (Fase 0+1)"),
            new String[]{
                tr(
                    "Borderless/Windowed uses Native Overlay (0% OSR/OpenGL); OSR runs only in Exclusive Fullscreen.",
                    "Borderless/Windowed memakai Native Overlay (0% OSR/OpenGL); OSR hanya aktif saat Exclusive Fullscreen."
                ),
                tr(
                    "Press " + bind + " anytime in Minecraft to open/close the Overlay.",
                    "Tekan " + bind + " kapan saja di Minecraft untuk membuka/menutup Overlay."
                ),
                tr(
                    "Desktop Auto-Hibernate and Eco/Balanced/High-End profiles cut idle RAM & CPU automatically.",
                    "Auto-Hibernate Desktop & profil daya Eco/Balanced/High-End memangkas RAM & CPU idle secara otomatis."
                )
            }
        ));
        list.add(new GuideEntry(
            tr("2. Radial Quick Wheel & Combo Keybinds in Controls", "2. Radial Quick Wheel & Combo Keybind di Controls"),
            new String[]{
                tr(
                    "Hold " + radialBind + " to open the native in-game Radial Wheel without opening the Overlay.",
                    "Tahan " + radialBind + " untuk membuka Radial Wheel native di game tanpa membuka Overlay."
                ),
                tr(
                    "Left-click a slot to execute; release without clicking to cancel safely.",
                    "Klik kiri slot untuk eksekusi aksi; lepas tombol tanpa klik untuk batal aman."
                ),
                tr(
                    "Configure Combo Keybinds (2+ keys or single key) in Options -> Controls -> LoadModer.",
                    "Atur Combo Keybind (2+ tombol atau 1 tombol) di Options -> Controls -> LoadModer."
                )
            }
        ));
        list.add(new GuideEntry(
            tr("3. Video Recorder, Quick Clip, Clean Capture & Screenshots", "3. Video Recorder, Quick Clip, Clean Capture & Screenshot"),
            new String[]{
                tr(
                    "Record manually or capture a Quick Clip (15-120s auto-stop) via Media Hub / Radial Wheel.",
                    "Rekam manual atau Quick Clip (15-120d auto-stop) lewat Media Hub / Radial Wheel."
                ),
                tr(
                    "When Flashback is installed, the recorder & Quick Wheel automatically switch to Flashback mode (replay recording & markers).",
                    "Jika mod Flashback terpasang, perekam & Quick Wheel otomatis beralih ke mode Flashback (rekam replay & Add Marker)."
                ),
                tr(
                    "Clean Capture hides the Overlay in recordings; recording auto-stops when MC exits.",
                    "Clean Capture menyembunyikan Overlay di video; rekaman otomatis stop jika MC keluar."
                ),
                tr(
                    "Press F2 for screenshots with instant preview toast, gallery, & clipboard copy.",
                    "Tekan F2 untuk screenshot dengan toast preview, galeri, & salin ke clipboard."
                )
            }
        ));
        list.add(new GuideEntry(
            tr("4. Privacy Guard, Pinned HUD, Stream Chat & Hot-Swap", "4. Privacy Guard, Pinned HUD, Stream Chat HUD & Hot-Swap"),
            new String[]{
                tr(
                    "Enable Privacy Guard in Tab 1 to censor XYZ, biome, server IP, world name, & chat.",
                    "Aktifkan Privacy Guard di Tab 1 untuk menyensor XYZ, bioma, IP server, world, & chat."
                ),
                tr(
                    "Pinned HUDs & Stream Chat (Twitch/YouTube) render natively on the Minecraft screen.",
                    "Pinned HUD & Pin Stream Chat (Twitch/YouTube) tampil langsung native di layar Minecraft."
                ),
                tr(
                    "Shaders (Iris/Oculus/OptiFine) & Resource Packs reload LIVE without restarting Minecraft.",
                    "Shader (Iris/Oculus/OptiFine) & Resource Pack bisa di-reload LIVE tanpa restart Minecraft."
                ),
                tr(
                    "New mods on the Homescreen use Hot-Swap (3B) or 1-Click Relaunch (3A).",
                    "Mod baru di Homescreen memakai Hot-Swap (3B) atau Relaunch 1-Klik (3A)."
                )
            }
        ));
        list.add(new GuideEntry(
            tr("5. Game & Visual Hub + World & Build Hub", "5. Game & Visual Hub + World & Build Hub"),
            new String[]{
                tr(
                    "Game & Visual: Mod Menu + Live Config Editor, Shader Settings (Iris/Oculus/OptiFine), Resource Packs Live, & Keybind Conflicts.",
                    "Game & Visual: Mod Menu + Live Config Editor, Shader Settings (Iris/Oculus/OptiFine), Resource Packs Live, & Keybind Conflicts."
                ),
                tr(
                    "World & Build: Waypoints + Auto Death Pin + Xaero's Compat (isolated per world/server), Litematica Viewer (2D/3D/Material), Server Info, & Chat History.",
                    "World & Build: Waypoints + Auto Death Pin + Xaero's Compat (terisolasi per world/server/server-world), Litematica Viewer (2D/3D/Material), Info Server, & Chat History per world/server."
                )
            }
        ));
        list.add(new GuideEntry(
            tr("6. Audio & Voice Hub + Capture & Stream Hub", "6. Audio & Voice Hub + Capture & Stream Hub"),
            new String[]{
                tr(
                    "Audio & Voice: Local/SMTC Music Player + App Volume Mixer + 3-style In-Game Lyrics (Floating / World 3D / Card) + Simple Voice Chat.",
                    "Audio & Voice: Music Player lokal/SMTC + Volume App Mixer + Lirik In-Game 3 gaya (Floating / World 3D 4 arah / Kartu) + Simple Voice Chat."
                ),
                tr(
                    "Capture & Stream: Video Recorder, Quick Clip, Clean Capture, F2 Screenshot Gallery, & Stream Chat (Twitch/YouTube).",
                    "Capture & Stream: Video Recorder, Quick Clip, Clean Capture, Screenshot Gallery F2, & Stream Chat (Twitch/YouTube)."
                )
            }
        ));
        list.add(new GuideEntry(
            tr("7. Performance, Auto-Compat & True Kill Switch", "7. Perf, Auto-Compat & True Kill Switch"),
            new String[]{
                tr(
                    "Detected Compatible Mods: " + GraphicsCompatDetector.getCached().ecosystemSummaryLabel() + ".",
                    "Mod Kompatibel Terdeteksi: " + GraphicsCompatDetector.getCached().ecosystemSummaryLabel() + "."
                ),
                tr(
                    "Turning Overlay OFF in Tab 1 or Desktop Settings disconnects the bridge & all Mixins (~0% overhead); re-enable anytime without restart.",
                    "Matikan Total Overlay di Tab 1 atau Desktop Settings memutus bridge & semua Mixin (~0% beban MC), bisa dinyalakan lagi tanpa restart."
                ),
                tr(
                    "Perf & Privacy: On-demand Lag Finder (Entity/Block-Entity + Spark), Power Profiles (Ultra-Light/Balanced/Full/Custom), & 3D Lyrics (default OFF).",
                    "Perf & Privacy: Lag Finder on-demand (Entity/Block-Entity + Spark), Power Profile (Ultra-Light/Balanced/Full/Custom), & Lirik 3D (default OFF)."
                )
            }
        ));
        return list;
    }

    //? if >=1.21 {
    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double scrollX, double scrollY) {
        if (handleMouseScroll(scrollY)) {
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, scrollX, scrollY);
    }
    //?} else {
    /*@Override
    public boolean mouseScrolled(double mouseX, double mouseY, double delta) {
        if (handleMouseScroll(delta)) {
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, delta);
    }*/
    //?}

    private boolean handleMouseScroll(double delta) {
        int maxScroll = getMaxScroll();
        if (maxScroll <= 0) return false;
        int next = Math.max(0, Math.min(maxScroll, this.scrollOffset - (int) Math.round(delta * 18.0)));
        if (next != this.scrollOffset) {
            this.scrollOffset = next;
            rebuild();
            return true;
        }
        return false;
    }

    //? if >=26.1 {
    @Override
    public boolean keyPressed(KeyEvent keyEvent) {
        if (captureTarget != CAPTURE_NONE) {
            return handleCaptureKey(keyEvent.key(), keyEvent.hasShiftDown(), keyEvent.hasControlDown(), keyEvent.hasAltDown());
        }
        return super.keyPressed(keyEvent);
    }

    //? if >=26.4 {
    @Override
    public void extractRenderState(GuiGraphicsExtractor g) {
        g.fill(0, 0, this.width, this.height, COL_BACKDROP);
        drawChrome26(g);

        g.enableScissor(this.panelLeft + 1, this.contentTop, this.panelRight - 1, this.contentBottom);
        drawTabDecorations26(g);
        g.disableScissor();

        super.extractRenderState(g);
        drawOverlayFooterAndScrollbar26(g);
    }
    //?} else {
    /*@Override
    public void extractRenderState(GuiGraphicsExtractor g, int mouseX, int mouseY, float partialTick) {
        g.fill(0, 0, this.width, this.height, COL_BACKDROP);
        drawChrome26(g);

        g.enableScissor(this.panelLeft + 1, this.contentTop, this.panelRight - 1, this.contentBottom);
        drawTabDecorations26(g);
        g.disableScissor();

        super.extractRenderState(g, mouseX, mouseY, partialTick);
        drawOverlayFooterAndScrollbar26(g);
    }*/
    //?}

    private void drawChrome26(GuiGraphicsExtractor g) {
        int hTop = 8;
        int hBot = 44;
        drawBox26(g, this.panelLeft, hTop, this.panelRight, hBot, COL_PANEL_BG, COL_EMERALD_BORDER);
        g.fill(this.panelLeft, hTop, this.panelLeft + 3, hBot, COL_EMERALD);

        int logoX = this.panelLeft + 10;
        int logoY = hTop + 6;
        g.fill(logoX - 1, logoY - 1, logoX + 25, logoY + 25, 0xFF0A1410);
        //? if >=26.4 {
        g.blit(GuiPipeline.TEXTURED, LOGO_TEXTURE, logoX, logoY, 0.0f, 0.0f, 24, 24, 24, 24);
        //?} else {
        /*g.blit(RenderPipelines.GUI_TEXTURED, LOGO_TEXTURE, logoX, logoY, 0.0f, 0.0f, 24, 24, 24, 24);*/
        //?}

        int textX = logoX + 32;
        g.text(this.font, "LoadModer Companion", textX, hTop + 8, COL_EMERALD_LIGHT);
        String meta = "v" + MOD_VERSION + "  |  MC " + PlatformBridge.getMinecraftVersion()
            + " (" + PlatformBridge.getLoaderName() + ")";
        g.text(this.font, meta, textX, hTop + 20, COL_MUTED);

        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        boolean connected = mod != null && mod.isBridgeConnected();
        String badge = connected ? tr("CONNECTED", "TERHUBUNG") : tr("WAITING", "MENUNGGU");
        int badgeW = this.font.width(badge) + 12;
        int badgeX = this.panelRight - badgeW - 8;
        if (badgeX > textX + 120) {
            int badgeBg = connected ? 0x3310B981 : 0x33FBBF24;
            int badgeBorder = connected ? 0x8810B981 : 0x88FBBF24;
            int badgeCol = connected ? COL_EMERALD_LIGHT : COL_AMBER;
            drawBox26(g, badgeX, hTop + 10, badgeX + badgeW, hTop + 26, badgeBg, badgeBorder);
            g.text(this.font, badge, badgeX + 6, hTop + 14, badgeCol);
        }

        drawBox26(g, this.panelLeft, this.contentTop, this.panelRight, this.contentBottom, COL_PANEL_BG, COL_BORDER);
    }

    private void drawTabDecorations26(GuiGraphicsExtractor g) {
        int innerX = this.panelLeft + 10;
        int maxScroll = getMaxScroll();
        int innerW = this.panelWidth - 20 - (maxScroll > 0 ? 8 : 0);
        int baseY = this.contentTop + 8 - this.scrollOffset;

        if (activeTab == TAB_OVERLAY) {
            g.text(this.font, tr("OVERLAY, RADIAL & CONNECTION CONTROLS", "KONTROL OVERLAY, RADIAL & KONEKSI"), innerX, baseY + 3, COL_EMERALD_LIGHT);
            int privHeaderY = baseY + 120;
            g.fill(innerX, privHeaderY - 4, innerX + innerW, privHeaderY - 3, COL_BORDER);
            g.text(this.font, tr("PRIVACY & GAMEPLAY MODS (2-WAY SYNC)", "PRIVASI & GAMEPLAY MOD (SINKRON 2-ARAH)"), innerX, privHeaderY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_HUD) {
            g.text(this.font, tr("PINNED NATIVE IN-GAME HUD (2-WAY SYNC)", "PINNED NATIVE HUD IN-GAME (SINKRON 2-ARAH)"), innerX, baseY + 3, COL_EMERALD_LIGHT);
            g.text(
                this.font,
                tr(
                    "HUD element details, lyric scale & filters are in Overlay (" + config.getKeybind().displayLabel() + ").",
                    "Detail elemen HUD, skala lirik, & filter tersedia di Overlay (" + config.getKeybind().displayLabel() + ")."
                ),
                innerX, baseY + 188, COL_MUTED
            );
        } else if (activeTab == TAB_PERF) {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            boolean cleanCap = mod != null && mod.isCleanCaptureActive();
            boolean nativeMode = mod != null && mod.isNativeOverlayActive();
            String powerProf = mod != null ? mod.getDesktopPowerProfile().toUpperCase(Locale.ROOT) : "BALANCED";
            drawBox26(g, innerX, baseY, innerX + innerW, baseY + 74, COL_CARD_BG, COL_EMERALD_BORDER);
            g.text(this.font, "Renderer: " + graphicsStack.summaryLabel(), innerX + 8, baseY + 7, COL_EMERALD_LIGHT);
            g.text(
                this.font,
                tr("Overlay Mode: ", "Mode Overlay: ") + (nativeMode ? "Native (0% OSR)" : "OSR In-Game") + tr(" | Profile: ", " | Profil: ") + powerProf,
                innerX + 8, baseY + 20, COL_EMERALD_SOFT
            );
            boolean jbr = HotSwapAgent.isEnhancedRedefinitionActive();
            g.text(
                this.font,
                "Hot-Swap: " + (jbr ? "JBR DCEVM (0 Relaunch)" : tr("Standard Java", "Java Standar")) + " | RAM: " + formatJvmMemory(),
                innerX + 8, baseY + 33, jbr ? COL_EMERALD_SOFT : COL_MUTED
            );
            g.text(
                this.font,
                "Clean Capture: " + (cleanCap ? tr("ON", "AKTIF") : tr("Standby", "Siaga")) + tr(" | Idle Telemetry: 3s Low CPU", " | Idle Telemetry: 3d Hemat CPU"),
                innerX + 8, baseY + 46, COL_MUTED
            );
            g.text(
                this.font,
                tr("Ecosystem Phase 2-4: ", "Ekosistem Fase 2-4: ") + graphicsStack.ecosystemSummaryLabel(),
                innerX + 8, baseY + 59, COL_MUTED
            );

            int reloadHdrY = baseY + 206;
            g.fill(innerX, reloadHdrY - 4, innerX + innerW, reloadHdrY - 3, COL_BORDER);
            g.text(this.font, tr("LIVE ASSET RELOAD (NO RESTART)", "LIVE ASSET RELOAD (TANPA RESTART)"), innerX, reloadHdrY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_INFO) {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            boolean connected = mod != null && mod.isBridgeConnected();
            OverlayProtocol.HudTelemetry tel = mod != null ? mod.getLatestTelemetry() : null;
            boolean inWorld = this.minecraft != null && this.minecraft.level != null;

            boolean nativeMode = mod != null && mod.isNativeOverlayActive();
            drawBox26(g, innerX, baseY, innerX + innerW, baseY + 90, COL_CARD_BG, COL_EMERALD_BORDER);
            g.text(this.font, tr("SYSTEM STATUS & TELEMETRY (PHASE 0-4)", "STATUS SISTEM & TELEMETRI (FASE 0-4)"), innerX + 8, baseY + 6, COL_EMERALD_LIGHT);
            int col2X = innerX + (innerW / 2) + 4;
            g.text(this.font, "Mode: " + (nativeMode ? "Native (0% OSR)" : "OSR Fullscreen"), innerX + 8, baseY + 20, COL_EMERALD_SOFT);
            g.text(this.font, "Bridge: " + (connected ? tr("Connected", "Terhubung") : tr("Waiting", "Menunggu")), col2X, baseY + 20, connected ? COL_EMERALD_LIGHT : COL_AMBER);
            String scopeLabel = (mod != null && mod.getCurrentWorldScope() != null && mod.getCurrentWorldScope().isPresent())
                ? mod.getCurrentWorldScope().worldLabel()
                : (inWorld ? "World" : "Menu");
            if (scopeLabel.length() > 22) scopeLabel = scopeLabel.substring(0, 21) + "..";
            g.text(this.font, "Game: MC " + PlatformBridge.getMinecraftVersion(), innerX + 8, baseY + 33, COL_MUTED);
            g.text(this.font, "Scope: " + scopeLabel, col2X, baseY + 33, COL_MUTED);
            g.text(this.font, "FPS: " + (tel != null ? tel.fps() : 0) + " FPS", innerX + 8, baseY + 46, COL_MUTED);
            g.text(this.font, "RAM: " + formatJvmMemory(), col2X, baseY + 46, COL_MUTED);
            g.text(this.font, "Privacy: " + (config.getPrivacyGuard().enabled() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")), innerX + 8, baseY + 59, config.getPrivacyGuard().enabled() ? COL_AMBER : COL_MUTED);
            g.text(this.font, "Radial: " + config.getRadialKeybind().displayLabel(), col2X, baseY + 59, COL_EMERALD_SOFT);
            g.text(this.font, tr("Graphics: ", "Grafis: ") + graphicsStack.summaryLabel(), innerX + 8, baseY + 72, COL_MUTED);

            int curY = baseY + 100;
            for (WrappedGuideSection section : this.cachedInfoSections) {
                g.text(this.font, section.heading(), innerX, curY, COL_EMERALD_LIGHT);
                curY += 13;
                for (List<FormattedCharSequence> wrapped : section.bullets()) {
                    for (FormattedCharSequence line : wrapped) {
                        g.text(this.font, line, innerX + 4, curY, COL_TEXT);
                        curY += 11;
                    }
                    curY += 2;
                }
                curY += 6;
            }
        } else if (activeTab == TAB_ABOUT) {
            drawBox26(g, innerX, baseY, innerX + innerW, baseY + 58, COL_CARD_BG, COL_EMERALD_BORDER);
            int lx = innerX + 10;
            int ly = baseY + 9;
            g.fill(lx - 1, ly - 1, lx + 41, ly + 41, 0xFF0A1410);
            //? if >=26.4 {
            g.blit(GuiPipeline.TEXTURED, LOGO_TEXTURE, lx, ly, 0.0f, 0.0f, 40, 40, 40, 40);
            //?} else {
            /*g.blit(RenderPipelines.GUI_TEXTURED, LOGO_TEXTURE, lx, ly, 0.0f, 0.0f, 40, 40, 40, 40);*/
            //?}
            int tx = lx + 50;
            g.text(this.font, "LoadModer Companion", tx, baseY + 11, COL_EMERALD_LIGHT);
            g.text(this.font, tr("In-Game Overlay, Game/Social/World Hub & Diagnostics (Phase 0-4)", "In-Game Overlay, Game/Social/World Hub & Diagnostik (Fase 0-4)"), tx, baseY + 24, COL_TEXT);
            g.text(this.font, tr("Version ", "Versi ") + MOD_VERSION + "  |  GPL-3.0+ (Open Source)", tx, baseY + 37, COL_MUTED);

            int cy = baseY + 66;
            drawBox26(g, innerX, cy, innerX + innerW, cy + 98, COL_CARD_BG, COL_BORDER);
            g.text(this.font, tr("CREDITS & DEVELOPER INFO", "KREDIT & INFORMASI PENGEMBANG"), innerX + 8, cy + 7, COL_EMERALD_LIGHT);
            g.text(this.font, tr("Lead Developer   : Hafast2008 (Hafiz Noval Rianto)", "Pengembang Utama : Hafast2008 (Hafiz Noval Rianto)"), innerX + 8, cy + 22, COL_TEXT);
            g.text(this.font, tr("Contributors     : LoadModer Community Contributors", "Kontributor      : LoadModer Community Contributors"), innerX + 8, cy + 35, COL_TEXT);
            g.text(this.font, tr("License          : GNU GPL v3.0+ (Open Source Copyleft)", "Lisensi          : GNU GPL v3.0+ (Open Source Copyleft)"), innerX + 8, cy + 48, COL_MUTED);
            g.text(this.font, tr("Loader Support   : Fabric, Quilt, NeoForge, Forge", "Dukungan Loader  : Fabric, Quilt, NeoForge, Forge"), innerX + 8, cy + 61, COL_MUTED);
            g.text(this.font, tr("MC Targets       : 1.20.1, 1.21.1, 1.21.4, 26.3, 26.4/26.4.1", "Target Versi MC  : 1.20.1, 1.21.1, 1.21.4, 26.3, 26.4/26.4.1"), innerX + 8, cy + 74, COL_MUTED);
            g.text(this.font, tr("Repository       : github.com/2Hafast8/LoadModer", "Repositori       : github.com/2Hafast8/LoadModer"), innerX + 8, cy + 86, COL_EMERALD_SOFT);
        }
    }

    private void drawOverlayFooterAndScrollbar26(GuiGraphicsExtractor g) {
        int maxScroll = getMaxScroll();
        if (maxScroll > 0) {
            int trackX = this.panelRight - 6;
            int trackTop = this.contentTop + 4;
            int trackBot = this.contentBottom - 4;
            int trackH = Math.max(16, trackBot - trackTop);
            g.fill(trackX, trackTop, trackX + 3, trackBot, 0xFF1A241F);
            int thumbH = Math.max(18, (int) ((double) trackH * (this.contentBottom - this.contentTop) / Math.max(1, this.contentHeight)));
            int thumbY = trackTop + (int) ((double) (trackH - thumbH) * this.scrollOffset / maxScroll);
            g.fill(trackX, thumbY, trackX + 3, thumbY + thumbH, COL_EMERALD);
        }

        if (statusBanner != null) {
            g.centeredText(this.font, statusBanner, this.width / 2, this.height - 41, COL_EMERALD_SOFT);
        } else if (maxScroll > 0) {
            g.centeredText(this.font, tr("Scroll mouse wheel for more settings", "Scroll roda mouse untuk melihat pengaturan lainnya"), this.width / 2, this.height - 41, COL_MUTED);
        }
    }

    private static void drawBox26(GuiGraphicsExtractor g, int x1, int y1, int x2, int y2, int bg, int border) {
        g.fill(x1, y1, x2, y2, bg);
        g.fill(x1, y1, x2, y1 + 1, border);
        g.fill(x1, y2 - 1, x2, y2, border);
        g.fill(x1, y1, x1 + 1, y2, border);
        g.fill(x2 - 1, y1, x2, y2, border);
    }
    //?} else {
    /*@Override
    public boolean keyPressed(int keyCode, int scanCode, int modifiers) {
        if (captureTarget != CAPTURE_NONE) {
            boolean shift = (modifiers & 1) != 0;
            boolean ctrl = (modifiers & 2) != 0;
            boolean alt = (modifiers & 4) != 0;
            return handleCaptureKey(keyCode, shift, ctrl, alt);
        }
        return super.keyPressed(keyCode, scanCode, modifiers);
    }

    //? if >=1.21 {
    @Override
    public void renderBackground(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
    }
    //?}

    @Override
    public void render(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        g.fill(0, 0, this.width, this.height, COL_BACKDROP);
        drawChromeLegacy(g);

        g.enableScissor(this.panelLeft + 1, this.contentTop, this.panelRight - 1, this.contentBottom);
        drawTabDecorationsLegacy(g);
        g.disableScissor();

        super.render(g, mouseX, mouseY, partialTick);
        drawOverlayFooterAndScrollbarLegacy(g);
    }

    private void drawLogoLegacy(GuiGraphics g, int x, int y, int size) {
        //? if >=1.21.2 {
        g.blit(net.minecraft.client.renderer.RenderType::guiTextured, LOGO_TEXTURE, x, y, 0.0f, 0.0f, size, size, size, size);
        //?} else {
        g.blit(LOGO_TEXTURE, x, y, 0.0f, 0.0f, size, size, size, size);
        //?}
    }

    private void drawChromeLegacy(GuiGraphics g) {
        int hTop = 8;
        int hBot = 44;
        drawBoxLegacy(g, this.panelLeft, hTop, this.panelRight, hBot, COL_PANEL_BG, COL_EMERALD_BORDER);
        g.fill(this.panelLeft, hTop, this.panelLeft + 3, hBot, COL_EMERALD);

        int logoX = this.panelLeft + 10;
        int logoY = hTop + 6;
        g.fill(logoX - 1, logoY - 1, logoX + 25, logoY + 25, 0xFF0A1410);
        drawLogoLegacy(g, logoX, logoY, 24);

        int textX = logoX + 32;
        g.drawString(this.font, "LoadModer Companion", textX, hTop + 8, COL_EMERALD_LIGHT);
        String meta = "v" + MOD_VERSION + "  |  MC " + PlatformBridge.getMinecraftVersion()
            + " (" + PlatformBridge.getLoaderName() + ")";
        g.drawString(this.font, meta, textX, hTop + 20, COL_MUTED);

        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        boolean connected = mod != null && mod.isBridgeConnected();
        String badge = connected ? tr("CONNECTED", "TERHUBUNG") : tr("WAITING", "MENUNGGU");
        int badgeW = this.font.width(badge) + 12;
        int badgeX = this.panelRight - badgeW - 8;
        if (badgeX > textX + 120) {
            int badgeBg = connected ? 0x3310B981 : 0x33FBBF24;
            int badgeBorder = connected ? 0x8810B981 : 0x88FBBF24;
            int badgeCol = connected ? COL_EMERALD_LIGHT : COL_AMBER;
            drawBoxLegacy(g, badgeX, hTop + 10, badgeX + badgeW, hTop + 26, badgeBg, badgeBorder);
            g.drawString(this.font, badge, badgeX + 6, hTop + 14, badgeCol);
        }

        drawBoxLegacy(g, this.panelLeft, this.contentTop, this.panelRight, this.contentBottom, COL_PANEL_BG, COL_BORDER);
    }

    private void drawTabDecorationsLegacy(GuiGraphics g) {
        int innerX = this.panelLeft + 10;
        int maxScroll = getMaxScroll();
        int innerW = this.panelWidth - 20 - (maxScroll > 0 ? 8 : 0);
        int baseY = this.contentTop + 8 - this.scrollOffset;

        if (activeTab == TAB_OVERLAY) {
            g.drawString(this.font, tr("OVERLAY, RADIAL & CONNECTION CONTROLS", "KONTROL OVERLAY, RADIAL & KONEKSI"), innerX, baseY + 3, COL_EMERALD_LIGHT);
            int privHeaderY = baseY + 120;
            g.fill(innerX, privHeaderY - 4, innerX + innerW, privHeaderY - 3, COL_BORDER);
            g.drawString(this.font, tr("PRIVACY & GAMEPLAY MODS (2-WAY SYNC)", "PRIVASI & GAMEPLAY MOD (SINKRON 2-ARAH)"), innerX, privHeaderY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_HUD) {
            g.drawString(this.font, tr("PINNED NATIVE IN-GAME HUD (2-WAY SYNC)", "PINNED NATIVE HUD IN-GAME (SINKRON 2-ARAH)"), innerX, baseY + 3, COL_EMERALD_LIGHT);
            g.drawString(
                this.font,
                tr(
                    "HUD element details, lyric scale & filters are in Overlay (" + config.getKeybind().displayLabel() + ").",
                    "Detail elemen HUD, skala lirik, & filter tersedia di Overlay (" + config.getKeybind().displayLabel() + ")."
                ),
                innerX, baseY + 188, COL_MUTED
            );
        } else if (activeTab == TAB_PERF) {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            boolean cleanCap = mod != null && mod.isCleanCaptureActive();
            boolean nativeMode = mod != null && mod.isNativeOverlayActive();
            String powerProf = mod != null ? mod.getDesktopPowerProfile().toUpperCase(Locale.ROOT) : "BALANCED";
            drawBoxLegacy(g, innerX, baseY, innerX + innerW, baseY + 74, COL_CARD_BG, COL_EMERALD_BORDER);
            g.drawString(this.font, "Renderer: " + graphicsStack.summaryLabel(), innerX + 8, baseY + 7, COL_EMERALD_LIGHT);
            g.drawString(
                this.font,
                tr("Overlay Mode: ", "Mode Overlay: ") + (nativeMode ? "Native (0% OSR)" : "OSR In-Game") + tr(" | Profile: ", " | Profil: ") + powerProf,
                innerX + 8, baseY + 20, COL_EMERALD_SOFT
            );
            boolean jbr = HotSwapAgent.isEnhancedRedefinitionActive();
            g.drawString(
                this.font,
                "Hot-Swap: " + (jbr ? "JBR DCEVM (0 Relaunch)" : tr("Standard Java", "Java Standar")) + " | RAM: " + formatJvmMemory(),
                innerX + 8, baseY + 33, jbr ? COL_EMERALD_SOFT : COL_MUTED
            );
            g.drawString(
                this.font,
                "Clean Capture: " + (cleanCap ? tr("ON", "AKTIF") : tr("Standby", "Siaga")) + tr(" | Sub-Rect GL: Active", " | Sub-Rect GL: Aktif"),
                innerX + 8, baseY + 46, COL_MUTED
            );
            g.drawString(
                this.font,
                tr("Ecosystem Phase 2-4: ", "Ekosistem Fase 2-4: ") + graphicsStack.ecosystemSummaryLabel(),
                innerX + 8, baseY + 59, COL_MUTED
            );

            int reloadHdrY = baseY + 206;
            g.fill(innerX, reloadHdrY - 4, innerX + innerW, reloadHdrY - 3, COL_BORDER);
            g.drawString(this.font, tr("LIVE ASSET RELOAD (NO RESTART)", "LIVE ASSET RELOAD (TANPA RESTART)"), innerX, reloadHdrY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_INFO) {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            boolean connected = mod != null && mod.isBridgeConnected();
            OverlayProtocol.HudTelemetry tel = mod != null ? mod.getLatestTelemetry() : null;
            boolean inWorld = this.minecraft != null && this.minecraft.level != null;

            boolean nativeMode = mod != null && mod.isNativeOverlayActive();
            drawBoxLegacy(g, innerX, baseY, innerX + innerW, baseY + 90, COL_CARD_BG, COL_EMERALD_BORDER);
            g.drawString(this.font, tr("SYSTEM STATUS & TELEMETRY (PHASE 0-4)", "STATUS SISTEM & TELEMETRI (FASE 0-4)"), innerX + 8, baseY + 6, COL_EMERALD_LIGHT);
            int col2X = innerX + (innerW / 2) + 4;
            g.drawString(this.font, "Mode: " + (nativeMode ? "Native (0% OSR)" : "OSR Fullscreen"), innerX + 8, baseY + 20, COL_EMERALD_SOFT);
            g.drawString(this.font, "Bridge: " + (connected ? tr("Connected", "Terhubung") : tr("Waiting", "Menunggu")), col2X, baseY + 20, connected ? COL_EMERALD_LIGHT : COL_AMBER);
            String scopeLabel = (mod != null && mod.getCurrentWorldScope() != null && mod.getCurrentWorldScope().isPresent())
                ? mod.getCurrentWorldScope().worldLabel()
                : (inWorld ? "World" : "Menu");
            if (scopeLabel.length() > 22) scopeLabel = scopeLabel.substring(0, 21) + "..";
            g.drawString(this.font, "Game: MC " + PlatformBridge.getMinecraftVersion(), innerX + 8, baseY + 33, COL_MUTED);
            g.drawString(this.font, "Scope: " + scopeLabel, col2X, baseY + 33, COL_MUTED);
            g.drawString(this.font, "FPS: " + (tel != null ? tel.fps() : 0) + " FPS", innerX + 8, baseY + 46, COL_MUTED);
            g.drawString(this.font, "RAM: " + formatJvmMemory(), col2X, baseY + 46, COL_MUTED);
            g.drawString(this.font, "Privacy: " + (config.getPrivacyGuard().enabled() ? tr("ON", "AKTIF") : tr("OFF", "NONAKTIF")), innerX + 8, baseY + 59, config.getPrivacyGuard().enabled() ? COL_AMBER : COL_MUTED);
            g.drawString(this.font, "Radial: " + config.getRadialKeybind().displayLabel(), col2X, baseY + 59, COL_EMERALD_SOFT);
            g.drawString(this.font, tr("Graphics: ", "Grafis: ") + graphicsStack.summaryLabel(), innerX + 8, baseY + 72, COL_MUTED);

            int curY = baseY + 100;
            for (WrappedGuideSection section : this.cachedInfoSections) {
                g.drawString(this.font, section.heading(), innerX, curY, COL_EMERALD_LIGHT);
                curY += 13;
                for (List<FormattedCharSequence> wrapped : section.bullets()) {
                    for (FormattedCharSequence line : wrapped) {
                        g.drawString(this.font, line, innerX + 4, curY, COL_TEXT);
                        curY += 11;
                    }
                    curY += 2;
                }
                curY += 6;
            }
        } else if (activeTab == TAB_ABOUT) {
            drawBoxLegacy(g, innerX, baseY, innerX + innerW, baseY + 58, COL_CARD_BG, COL_EMERALD_BORDER);
            int lx = innerX + 10;
            int ly = baseY + 9;
            g.fill(lx - 1, ly - 1, lx + 41, ly + 41, 0xFF0A1410);
            drawLogoLegacy(g, lx, ly, 40);
            int tx = lx + 50;
            g.drawString(this.font, "LoadModer Companion", tx, baseY + 11, COL_EMERALD_LIGHT);
            g.drawString(this.font, tr("In-Game Overlay, Game/Social/World Hub & Diagnostics (Phase 0-4)", "In-Game Overlay, Game/Social/World Hub & Diagnostik (Fase 0-4)"), tx, baseY + 24, COL_TEXT);
            g.drawString(this.font, tr("Version ", "Versi ") + MOD_VERSION + "  |  GPL-3.0+ (Open Source)", tx, baseY + 37, COL_MUTED);

            int cy = baseY + 66;
            drawBoxLegacy(g, innerX, cy, innerX + innerW, cy + 98, COL_CARD_BG, COL_BORDER);
            g.drawString(this.font, tr("CREDITS & DEVELOPER INFO", "KREDIT & INFORMASI PENGEMBANG"), innerX + 8, cy + 7, COL_EMERALD_LIGHT);
            g.drawString(this.font, tr("Lead Developer   : Hafast2008 (Hafiz Noval Rianto)", "Pengembang Utama : Hafast2008 (Hafiz Noval Rianto)"), innerX + 8, cy + 22, COL_TEXT);
            g.drawString(this.font, tr("Contributors     : LoadModer Community Contributors", "Kontributor      : LoadModer Community Contributors"), innerX + 8, cy + 35, COL_TEXT);
            g.drawString(this.font, tr("License          : GNU GPL v3.0+ (Open Source Copyleft)", "Lisensi          : GNU GPL v3.0+ (Open Source Copyleft)"), innerX + 8, cy + 48, COL_MUTED);
            g.drawString(this.font, tr("Loader Support   : Fabric, Quilt, NeoForge, Forge", "Dukungan Loader  : Fabric, Quilt, NeoForge, Forge"), innerX + 8, cy + 61, COL_MUTED);
            g.drawString(this.font, tr("MC Targets       : 1.20.1, 1.21.1, 1.21.4, 26.3, 26.4/26.4.1", "Target Versi MC  : 1.20.1, 1.21.1, 1.21.4, 26.3, 26.4/26.4.1"), innerX + 8, cy + 74, COL_MUTED);
            g.drawString(this.font, tr("Repository       : github.com/2Hafast8/LoadModer", "Repositori       : github.com/2Hafast8/LoadModer"), innerX + 8, cy + 86, COL_EMERALD_SOFT);
        }
    }

    private void drawOverlayFooterAndScrollbarLegacy(GuiGraphics g) {
        int maxScroll = getMaxScroll();
        if (maxScroll > 0) {
            int trackX = this.panelRight - 6;
            int trackTop = this.contentTop + 4;
            int trackBot = this.contentBottom - 4;
            int trackH = Math.max(16, trackBot - trackTop);
            g.fill(trackX, trackTop, trackX + 3, trackBot, 0xFF1A241F);
            int thumbH = Math.max(18, (int) ((double) trackH * (this.contentBottom - this.contentTop) / Math.max(1, this.contentHeight)));
            int thumbY = trackTop + (int) ((double) (trackH - thumbH) * this.scrollOffset / maxScroll);
            g.fill(trackX, thumbY, trackX + 3, thumbY + thumbH, COL_EMERALD);
        }

        if (statusBanner != null) {
            g.drawCenteredString(this.font, statusBanner, this.width / 2, this.height - 41, COL_EMERALD_SOFT);
        } else if (maxScroll > 0) {
            g.drawCenteredString(this.font, tr("Scroll mouse wheel for more settings", "Scroll roda mouse untuk melihat pengaturan lainnya"), this.width / 2, this.height - 41, COL_MUTED);
        }
    }

    private static void drawBoxLegacy(GuiGraphics g, int x1, int y1, int x2, int y2, int bg, int border) {
        g.fill(x1, y1, x2, y2, bg);
        g.fill(x1, y1, x2, y1 + 1, border);
        g.fill(x1, y2 - 1, x2, y2, border);
        g.fill(x1, y1, x1 + 1, y2, border);
        g.fill(x2 - 1, y1, x2, y2, border);
    }*/
    //?}

    private static String formatJvmMemory() {
        Runtime rt = Runtime.getRuntime();
        long maxMb = Math.max(1L, rt.maxMemory() / (1024L * 1024L));
        long usedMb = Math.max(0L, (rt.totalMemory() - rt.freeMemory()) / (1024L * 1024L));
        int pct = (int) Math.min(100L, Math.round((usedMb * 100.0) / maxMb));
        return usedMb + " / " + maxMb + " MB (" + pct + "%)";
    }

    private boolean handleCaptureKey(int inputKey, boolean shift, boolean ctrl, boolean alt) {
        if (inputKey == InputConstants.KEY_ESCAPE) {
            captureTarget = CAPTURE_NONE;
            statusBanner = tr("Keybind recording canceled.", "Perekaman keybind dibatalkan.");
            rebuild();
            return true;
        }
        String canonical = OverlayClientConfig.resolveCanonicalKeyName(inputKey);
        if (canonical == null) {
            statusBanner = tr("Key not supported. Try Tab, F1-F12, letters, Grave, or RightShift.", "Tombol tidak didukung. Coba Tab, F1-F12, huruf, Grave, atau RightShift.");
            return true;
        }
        boolean isBareModifier = "LeftShift".equals(canonical) || "RightShift".equals(canonical)
            || "LeftCtrl".equals(canonical) || "RightCtrl".equals(canonical)
            || "LeftAlt".equals(canonical) || "RightAlt".equals(canonical);

        OverlayClientConfig.OverlayKeybind nextBind = isBareModifier
            ? new OverlayClientConfig.OverlayKeybind(canonical, false, false, false)
            : new OverlayClientConfig.OverlayKeybind(canonical, shift, ctrl, alt);

        if (captureTarget == CAPTURE_RADIAL) {
            config.setRadialKeybind(nextBind);
            statusBanner = tr("Radial Wheel keybind updated to: ", "Keybind Radial Wheel diperbarui ke: ") + nextBind.displayLabel();
        } else {
            config.setKeybind(nextBind);
            statusBanner = tr("Overlay keybind updated to: ", "Keybind Overlay diperbarui ke: ") + nextBind.displayLabel();
        }
        captureTarget = CAPTURE_NONE;
        saveAndSync();
        rebuild();
        return true;
    }

    @Override
    public void onClose() {
        config.save();
        Minecraft mc = this.minecraft;
        if (mc != null) {
            //? if >=26.1 {
            mc.gui.setScreen(parent);
            //?} else {
            /*mc.setScreen(parent);*/
            //?}
        }
    }
}
