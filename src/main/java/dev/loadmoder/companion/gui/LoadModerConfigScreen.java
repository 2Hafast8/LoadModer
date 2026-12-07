package dev.loadmoder.companion.gui;

import com.mojang.blaze3d.platform.InputConstants;
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.bridge.OverlayProtocol;
import dev.loadmoder.companion.compat.GraphicsCompatDetector;
import dev.loadmoder.companion.config.OverlayClientConfig;
import dev.loadmoder.companion.hotswap.HotSwapAgent;
import dev.loadmoder.companion.platform.PlatformBridge;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.resources.Identifier;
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
 * Pure vanilla 4-tab responsive in-game settings screen (zero external GUI library dependencies).
 * Features the official LoadModer logo, Pinned HUD controls, graphics/performance tuning,
 * live system telemetry & guide, and developer credits across MC 1.20.1 - 26.3.
 */
public final class LoadModerConfigScreen extends Screen {
    private static final int TAB_OVERLAY = 0;
    private static final int TAB_PERF = 1;
    private static final int TAB_INFO = 2;
    private static final int TAB_ABOUT = 3;

    private static final String MOD_VERSION = "0.1.0";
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
    private final GraphicsCompatDetector.DetectedGraphicsStack graphicsStack = GraphicsCompatDetector.detect();

    private int activeTab = TAB_OVERLAY;
    private boolean capturingKeybind = false;
    private String statusBanner = null;
    private int scrollOffset = 0;
    private int contentHeight = 0;

    // Cached layout bounds computed in init()
    private int panelLeft;
    private int panelRight;
    private int panelWidth;
    private int contentTop;
    private int contentBottom;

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

        // 4 Responsive Tabs evenly distributed across panelWidth
        int tabGap = 4;
        int tabW = (this.panelWidth - (tabGap * 3)) / 4;
        String[] tabLabels = {
            activeTab == TAB_OVERLAY ? "> Overlay" : "Overlay",
            activeTab == TAB_PERF ? "> Performa" : "Performa",
            activeTab == TAB_INFO ? "> Info" : "Info",
            activeTab == TAB_ABOUT ? "> Tentang" : "Tentang"
        };
        for (int i = 0; i < 4; i++) {
            final int tabIdx = i;
            int tx = this.panelLeft + i * (tabW + tabGap);
            int w = (i == 3) ? (this.panelRight - tx) : tabW;
            addRenderableWidget(
                Button.builder(Component.literal(tabLabels[i]), b -> switchTab(tabIdx))
                    .bounds(tx, tabY, w, 20)
                    .build()
            );
        }

        // Compute content height first, clamp scrollOffset, then place scrollable widgets
        this.contentHeight = computeContentHeight();
        int maxScroll = getMaxScroll();
        if (this.scrollOffset > maxScroll) this.scrollOffset = maxScroll;
        if (this.scrollOffset < 0) this.scrollOffset = 0;

        int innerX = this.panelLeft + 10;
        int innerW = this.panelWidth - 20 - (maxScroll > 0 ? 8 : 0);
        int baseY = this.contentTop + 8 - this.scrollOffset;

        if (activeTab == TAB_OVERLAY) {
            buildOverlayTabWidgets(innerX, innerW, baseY);
        } else if (activeTab == TAB_PERF) {
            buildPerfTabWidgets(innerX, innerW, baseY);
        } else if (activeTab == TAB_ABOUT) {
            buildAboutTabWidgets(innerX, innerW, baseY);
        }

        // Fixed Footer Action Buttons
        int footerY = this.height - 28;
        int doneW = Math.min(180, this.panelWidth - 16);
        addRenderableWidget(
            Button.builder(Component.literal("Selesai & Simpan"), b -> onClose())
                .bounds((this.width - doneW) / 2, footerY, doneW, 20)
                .build()
        );
    }

    private void buildOverlayTabWidgets(int x, int w, int y) {
        int gap = 6;
        int halfW = (w - gap) / 2;
        int thirdW = (w - gap * 2) / 3;

        // Section 1 header sits at y..y+14
        int row1 = y + 16;
        int resetW = Math.min(92, w / 3);
        int bindW = w - resetW - gap;

        String keyLabel = capturingKeybind
            ? "Tekan tombol... (ESC batal)"
            : "Keybind Overlay: " + config.getKeybind().displayLabel();
        addScrollableButton(keyLabel, x, row1, bindW, 20, b -> {
            capturingKeybind = !capturingKeybind;
            statusBanner = capturingKeybind
                ? "Tekan kombinasi tombol baru (contoh: Shift+Tab, Alt+O, F9)..."
                : null;
            rebuild();
        });
        addScrollableButton("Reset Default", x + bindW + gap, row1, resetW, 20, b -> {
            capturingKeybind = false;
            config.setKeybind(OverlayClientConfig.OverlayKeybind.defaultBind());
            saveAndSync();
            statusBanner = "Keybind dikembalikan ke Shift+Tab.";
            rebuild();
        });

        int row2 = row1 + 24;
        addScrollableButton(
            "Overlay: " + (config.isOverlayEnabled() ? "AKTIF" : "NONAKTIF"),
            x, row2, halfW, 20,
            b -> {
                config.setOverlayEnabled(!config.isOverlayEnabled());
                config.save();
                LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
                if (mod != null && !config.isOverlayEnabled() && mod.isOverlayVisible()) {
                    mod.setOverlayVisible(false);
                }
                rebuild();
            }
        );
        addScrollableButton(
            "Auto-Pause SP: " + (config.isPauseOnOpen() ? "AKTIF" : "NONAKTIF"),
            x + halfW + gap, row2, w - halfW - gap, 20,
            b -> {
                config.setPauseOnOpen(!config.isPauseOnOpen());
                saveAndSync();
                rebuild();
            }
        );

        int row3 = row2 + 24;
        addScrollableButton("Hubungkan Ulang Desktop", x, row3, halfW, 20, b -> {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            if (mod != null && mod.getBridgeClient() != null) {
                mod.getBridgeClient().triggerReconnectNow();
                statusBanner = "Mencoba menyambungkan ulang ke LoadModer Desktop...";
            } else {
                statusBanner = "Bridge client belum siap.";
            }
        });
        addScrollableButton("Reset Semua Setelan", x + halfW + gap, row3, w - halfW - gap, 20, b -> {
            capturingKeybind = false;
            config.setKeybind(OverlayClientConfig.OverlayKeybind.defaultBind());
            config.setOverlayEnabled(true);
            config.setPauseOnOpen(true);
            config.setHudConfig(OverlayClientConfig.HudPinConfig.defaultConfig());
            config.setGpuUploadMode(OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT);
            config.setShaderCompatMode(OverlayClientConfig.ShaderCompatMode.AUTO);
            config.setFrameQueueLimit(4);
            config.setShowDebugHud(false);
            saveAndSync();
            statusBanner = "Semua pengaturan dikembalikan ke setelan awal.";
            rebuild();
        });

        // Section 2: Pinned In-Game HUD (y + 102 header, controls at y + 118)
        OverlayClientConfig.HudPinConfig hud = config.getHudConfig();
        int hudRow1 = row3 + 42;
        addScrollableButton(
            "Pin HUD: " + (hud.pinned() ? "AKTIF" : "NONAKTIF"),
            x, hudRow1, halfW, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                !hud.pinned(), hud.position(), hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );
        addScrollableButton(
            "Posisi: " + formatCornerLabel(hud.position()),
            x + halfW + gap, hudRow1, w - halfW - gap, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), nextCornerPosition(hud.position()), hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );

        int hudRow2 = hudRow1 + 24;
        addScrollableButton(
            "Ukuran HUD: " + (hud.compact() ? "Ringkas (Compact)" : "Detail Lengkap"),
            x, hudRow2, w, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), !hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );

        int hudRow3 = hudRow2 + 24;
        addScrollableButton(
            "FPS: " + onOff(hud.showFps()),
            x, hudRow3, thirdW, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), hud.compact(),
                !hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );
        addScrollableButton(
            "Koordinat: " + onOff(hud.showCoords()),
            x + thirdW + gap, hudRow3, thirdW, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), hud.compact(),
                hud.showFps(), !hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );
        addScrollableButton(
            "Bioma: " + onOff(hud.showBiome()),
            x + (thirdW + gap) * 2, hudRow3, w - (thirdW + gap) * 2, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), hud.compact(),
                hud.showFps(), hud.showCoords(), !hud.showBiome(),
                hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );

        int hudRow4 = hudRow3 + 24;
        addScrollableButton(
            "RAM: " + onOff(hud.showMemory()),
            x, hudRow4, thirdW, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                !hud.showMemory(), hud.showClock(), hud.showPing()
            ))
        );
        addScrollableButton(
            "Jam/Hari: " + onOff(hud.showClock()),
            x + thirdW + gap, hudRow4, thirdW, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), !hud.showClock(), hud.showPing()
            ))
        );
        addScrollableButton(
            "Ping: " + onOff(hud.showPing()),
            x + (thirdW + gap) * 2, hudRow4, w - (thirdW + gap) * 2, 20,
            b -> updateHud(new OverlayClientConfig.HudPinConfig(
                hud.pinned(), hud.position(), hud.compact(),
                hud.showFps(), hud.showCoords(), hud.showBiome(),
                hud.showMemory(), hud.showClock(), !hud.showPing()
            ))
        );
    }

    private void buildPerfTabWidgets(int x, int w, int y) {
        int gap = 6;
        int halfW = (w - gap) / 2;

        // Top info card occupies y..y+48
        int row1 = y + 58;
        addScrollableButton(
            "Mode Upload GPU: " + config.getGpuUploadMode().label(),
            x, row1, w, 20,
            b -> {
                OverlayClientConfig.GpuUploadMode next =
                    config.getGpuUploadMode() == OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT
                        ? OverlayClientConfig.GpuUploadMode.SAFE_FULL
                        : OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT;
                config.setGpuUploadMode(next);
                config.save();
                statusBanner = "Mode GPU diubah ke " + next.label() + ".";
                rebuild();
            }
        );

        int row2 = row1 + 24;
        addScrollableButton(
            "Kompatibilitas Shader/Sodium: " + config.getShaderCompatMode().label(),
            x, row2, w, 20,
            b -> {
                OverlayClientConfig.ShaderCompatMode next =
                    config.getShaderCompatMode() == OverlayClientConfig.ShaderCompatMode.AUTO
                        ? OverlayClientConfig.ShaderCompatMode.SAFE_POST_HUD
                        : OverlayClientConfig.ShaderCompatMode.AUTO;
                config.setShaderCompatMode(next);
                config.save();
                statusBanner = "Mode kompatibilitas diubah ke " + next.label() + ".";
                rebuild();
            }
        );

        int row3 = row2 + 24;
        addScrollableButton(
            "Antrean Frame: " + config.getFrameQueueLimit() + " frame",
            x, row3, halfW, 20,
            b -> {
                int cur = config.getFrameQueueLimit();
                int next = cur <= 2 ? 4 : (cur <= 4 ? 8 : 2);
                config.setFrameQueueLimit(next);
                config.save();
                rebuild();
            }
        );
        addScrollableButton(
            "Debug HUD: " + (config.isShowDebugHud() ? "YA" : "TIDAK"),
            x + halfW + gap, row3, w - halfW - gap, 20,
            b -> {
                config.setShowDebugHud(!config.isShowDebugHud());
                config.save();
                rebuild();
            }
        );

        // Quick Asset Live Reload section
        int row4 = row3 + 42;
        addScrollableButton("Reload Shader (Iris/Oculus)", x, row4, halfW, 20, b -> {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            Minecraft mc = this.minecraft;
            if (mod != null && mc != null) {
                mod.getRenderer().triggerLiveAssetReload(mc, "shader");
                statusBanner = graphicsStack.hasShaderMod()
                    ? "Memuat ulang pipeline shader secara langsung..."
                    : "Mod shader (Iris/Oculus) tidak terdeteksi di sesi ini.";
            }
        });
        addScrollableButton("Reload Resource Pack", x + halfW + gap, row4, w - halfW - gap, 20, b -> {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            Minecraft mc = this.minecraft;
            if (mod != null && mc != null) {
                mod.getRenderer().triggerLiveAssetReload(mc, "resourcepack");
                statusBanner = "Memuat ulang Resource Pack secara langsung...";
            }
        });
    }

    private void buildAboutTabWidgets(int x, int w, int y) {
        int gap = 6;
        int halfW = (w - gap) / 2;
        int btnY = y + 174;

        addScrollableButton("Buka GitHub Repository", x, btnY, halfW, 20, b -> {
            boolean ok = openExternalUrl(GITHUB_REPO_URL);
            statusBanner = ok
                ? "Membuka repositori GitHub LoadModer di peramban..."
                : "URL: " + GITHUB_REPO_URL;
        });
        addScrollableButton("Laporkan Bug (Issues)", x + halfW + gap, btnY, w - halfW - gap, 20, b -> {
            boolean ok = openExternalUrl(GITHUB_ISSUES_URL);
            statusBanner = ok
                ? "Membuka halaman GitHub Issues di peramban..."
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

    private int computeContentHeight() {
        if (activeTab == TAB_OVERLAY) {
            return 226;
        }
        if (activeTab == TAB_PERF) {
            return 192;
        }
        if (activeTab == TAB_ABOUT) {
            return 208;
        }
        // TAB_INFO: compute dynamically based on wrapped guide lines
        int wrapW = Math.max(180, this.panelWidth - 36);
        int total = 96; // System info card + spacing
        for (GuideEntry entry : getGuideEntries()) {
            total += 16;
            for (String bullet : entry.bullets) {
                total += this.font.split(Component.literal("- " + bullet), wrapW).size() * 11 + 2;
            }
            total += 8;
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
        statusBanner = "Setelan Pinned HUD diperbarui & disinkronkan ke Desktop.";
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

    private static String formatCornerLabel(String pos) {
        String norm = OverlayClientConfig.HudPinConfig.normalizePosition(pos);
        return switch (norm) {
            case "top-right" -> "Kanan Atas";
            case "bottom-left" -> "Kiri Bawah";
            case "bottom-right" -> "Kanan Bawah";
            default -> "Kiri Atas";
        };
    }

    private void switchTab(int nextTab) {
        capturingKeybind = false;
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
        List<GuideEntry> list = new ArrayList<>();
        list.add(new GuideEntry(
            "1. Membuka & Menata In-Game Overlay",
            new String[]{
                "Pastikan LoadModer Desktop berjalan (aman diminimalkan ke System Tray Windows).",
                "Tekan " + bind + " kapan saja di Minecraft untuk membuka atau menutup Overlay.",
                "Gunakan tombol Snap Layouts di bar atas Overlay untuk menata 1-4 panel cepat."
            }
        ));
        list.add(new GuideEntry(
            "2. Live Reload, Hot-Swap (3B) & Relaunch (3A)",
            new String[]{
                "Shader (Iris/Oculus) & Resource Pack dapat dimuat ulang LIVE tanpa restart.",
                "Mod baru di Homescreen dicoba Hot-Swap (3B) atau Relaunch 1-Klik (3A).",
                "Saat di dalam World, perubahan mod masuk antrean aman agar save world tetap utuh."
            }
        ));
        list.add(new GuideEntry(
            "3. Pinned HUD & Tips Kompatibilitas",
            new String[]{
                "Aktifkan Pin HUD di Tab 1 agar FPS, RAM, koordinat & bioma tampil saat bermain.",
                "Jika terjadi artefak grafis dengan shader, pilih Safe Full Upload di Tab 2."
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
        if (capturingKeybind) {
            return handleCaptureKey(keyEvent.key(), keyEvent.hasShiftDown(), keyEvent.hasControlDown(), keyEvent.hasAltDown());
        }
        return super.keyPressed(keyEvent);
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor g, int mouseX, int mouseY, float partialTick) {
        g.fill(0, 0, this.width, this.height, COL_BACKDROP);
        drawChrome26(g);

        g.enableScissor(this.panelLeft + 1, this.contentTop, this.panelRight - 1, this.contentBottom);
        drawTabDecorations26(g);
        g.disableScissor();

        super.extractRenderState(g, mouseX, mouseY, partialTick);
        drawOverlayFooterAndScrollbar26(g);
    }

    private void drawChrome26(GuiGraphicsExtractor g) {
        // Header Card
        int hTop = 8;
        int hBot = 44;
        drawBox26(g, this.panelLeft, hTop, this.panelRight, hBot, COL_PANEL_BG, COL_EMERALD_BORDER);
        g.fill(this.panelLeft, hTop, this.panelLeft + 3, hBot, COL_EMERALD);

        // Official LoadModer Logo
        int logoX = this.panelLeft + 10;
        int logoY = hTop + 6;
        g.fill(logoX - 1, logoY - 1, logoX + 25, logoY + 25, 0xFF0A1410);
        g.blit(RenderPipelines.GUI_TEXTURED, LOGO_TEXTURE, logoX, logoY, 0.0f, 0.0f, 24, 24, 24, 24);

        // Title & Version Subtitle
        int textX = logoX + 32;
        g.text(this.font, "LoadModer Companion", textX, hTop + 8, COL_EMERALD_LIGHT);
        String meta = "v" + MOD_VERSION + "  |  MC " + PlatformBridge.getMinecraftVersion()
            + " (" + PlatformBridge.getLoaderName() + ")";
        g.text(this.font, meta, textX, hTop + 20, COL_MUTED);

        // Live Connection Badge (right-aligned)
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        boolean connected = mod != null && mod.isBridgeConnected();
        String badge = connected ? "TERHUBUNG" : "MENUNGGU";
        int badgeW = this.font.width(badge) + 12;
        int badgeX = this.panelRight - badgeW - 8;
        if (badgeX > textX + 120) {
            int badgeBg = connected ? 0x3310B981 : 0x33FBBF24;
            int badgeBorder = connected ? 0x8810B981 : 0x88FBBF24;
            int badgeCol = connected ? COL_EMERALD_LIGHT : COL_AMBER;
            drawBox26(g, badgeX, hTop + 10, badgeX + badgeW, hTop + 26, badgeBg, badgeBorder);
            g.text(this.font, badge, badgeX + 6, hTop + 14, badgeCol);
        }

        // Scrollable Content Panel Container
        drawBox26(g, this.panelLeft, this.contentTop, this.panelRight, this.contentBottom, COL_PANEL_BG, COL_BORDER);
    }

    private void drawTabDecorations26(GuiGraphicsExtractor g) {
        int innerX = this.panelLeft + 10;
        int maxScroll = getMaxScroll();
        int innerW = this.panelWidth - 20 - (maxScroll > 0 ? 8 : 0);
        int baseY = this.contentTop + 8 - this.scrollOffset;

        if (activeTab == TAB_OVERLAY) {
            g.text(this.font, "KONTROL OVERLAY & KONEKSI", innerX, baseY + 3, COL_EMERALD_LIGHT);
            int hudHeaderY = baseY + 94;
            g.fill(innerX, hudHeaderY - 4, innerX + innerW, hudHeaderY - 3, COL_BORDER);
            g.text(this.font, "PINNED IN-GAME HUD (SINKRON 2-ARAH)", innerX, hudHeaderY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_PERF) {
            drawBox26(g, innerX, baseY, innerX + innerW, baseY + 48, COL_CARD_BG, COL_EMERALD_BORDER);
            g.text(this.font, "Renderer: " + graphicsStack.summaryLabel(), innerX + 8, baseY + 7, COL_EMERALD_LIGHT);
            boolean jbr = HotSwapAgent.isEnhancedRedefinitionActive();
            g.text(
                this.font,
                "Hot-Swap Engine: " + (jbr ? "JBR DCEVM Aktif (0 Relaunch)" : "Java Standar (" + HotSwapAgent.getJvmVendorLabel() + ")"),
                innerX + 8, baseY + 20, jbr ? COL_EMERALD_SOFT : COL_MUTED
            );
            g.text(this.font, "Memori JVM: " + formatJvmMemory(), innerX + 8, baseY + 33, COL_MUTED);

            int reloadHdrY = baseY + 134;
            g.fill(innerX, reloadHdrY - 4, innerX + innerW, reloadHdrY - 3, COL_BORDER);
            g.text(this.font, "LIVE ASSET RELOAD (TANPA RESTART)", innerX, reloadHdrY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_INFO) {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            boolean connected = mod != null && mod.isBridgeConnected();
            OverlayProtocol.HudTelemetry tel = mod != null ? mod.getLatestTelemetry() : null;
            boolean inWorld = this.minecraft != null && this.minecraft.level != null;

            drawBox26(g, innerX, baseY, innerX + innerW, baseY + 76, COL_CARD_BG, COL_EMERALD_BORDER);
            g.text(this.font, "STATUS SISTEM & TELEMETRI", innerX + 8, baseY + 6, COL_EMERALD_LIGHT);
            int col2X = innerX + (innerW / 2) + 4;
            g.text(this.font, "Versi Mod: v" + MOD_VERSION, innerX + 8, baseY + 20, COL_TEXT);
            g.text(this.font, "Bridge: " + (connected ? "Terhubung" : "Menunggu"), col2X, baseY + 20, connected ? COL_EMERALD_LIGHT : COL_AMBER);
            g.text(this.font, "Game: MC " + PlatformBridge.getMinecraftVersion(), innerX + 8, baseY + 33, COL_MUTED);
            g.text(this.font, "Konteks: " + (inWorld ? "In-World" : "Homescreen"), col2X, baseY + 33, COL_MUTED);
            g.text(this.font, "FPS: " + (tel != null ? tel.fps() : 0) + " FPS", innerX + 8, baseY + 46, COL_MUTED);
            g.text(this.font, "RAM: " + formatJvmMemory(), col2X, baseY + 46, COL_MUTED);
            g.text(this.font, "Grafis: " + graphicsStack.summaryLabel(), innerX + 8, baseY + 59, COL_MUTED);

            int curY = baseY + 86;
            int wrapW = Math.max(160, innerW - 16);
            for (GuideEntry entry : getGuideEntries()) {
                g.text(this.font, entry.heading(), innerX, curY, COL_EMERALD_LIGHT);
                curY += 13;
                for (String bullet : entry.bullets()) {
                    List<FormattedCharSequence> wrapped = this.font.split(Component.literal("- " + bullet), wrapW);
                    for (FormattedCharSequence line : wrapped) {
                        g.text(this.font, line, innerX + 4, curY, COL_TEXT);
                        curY += 11;
                    }
                    curY += 2;
                }
                curY += 6;
            }
        } else if (activeTab == TAB_ABOUT) {
            // Hero Logo + Identity Card
            drawBox26(g, innerX, baseY, innerX + innerW, baseY + 58, COL_CARD_BG, COL_EMERALD_BORDER);
            int lx = innerX + 10;
            int ly = baseY + 9;
            g.fill(lx - 1, ly - 1, lx + 41, ly + 41, 0xFF0A1410);
            g.blit(RenderPipelines.GUI_TEXTURED, LOGO_TEXTURE, lx, ly, 0.0f, 0.0f, 40, 40, 40, 40);
            int tx = lx + 50;
            g.text(this.font, "LoadModer Companion", tx, baseY + 11, COL_EMERALD_LIGHT);
            g.text(this.font, "In-Game Overlay & Mod Manager Bridge", tx, baseY + 24, COL_TEXT);
            g.text(this.font, "Versi " + MOD_VERSION + "  |  GPL-3.0+ (Open Source)", tx, baseY + 37, COL_MUTED);

            // Credits Card
            int cy = baseY + 66;
            drawBox26(g, innerX, cy, innerX + innerW, cy + 98, COL_CARD_BG, COL_BORDER);
            g.text(this.font, "KREDIT & INFORMASI PENGEMBANG", innerX + 8, cy + 7, COL_EMERALD_LIGHT);
            g.text(this.font, "Pengembang Utama : Hafast2008 (Hafiz Noval Rianto)", innerX + 8, cy + 22, COL_TEXT);
            g.text(this.font, "Kontributor      : LoadModer Community Contributors", innerX + 8, cy + 35, COL_TEXT);
            g.text(this.font, "Lisensi          : GNU GPL v3.0+ (Open Source Copyleft)", innerX + 8, cy + 48, COL_MUTED);
            g.text(this.font, "Dukungan Loader  : Fabric, Quilt, NeoForge, Forge", innerX + 8, cy + 61, COL_MUTED);
            g.text(this.font, "Target Versi MC  : 1.20.1, 1.21.1, 1.21.4, 26.3", innerX + 8, cy + 74, COL_MUTED);
            g.text(this.font, "Repositori       : github.com/2Hafast8/LoadModer", innerX + 8, cy + 86, COL_EMERALD_SOFT);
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
            g.centeredText(this.font, "Scroll roda mouse untuk melihat pengaturan lainnya", this.width / 2, this.height - 41, COL_MUTED);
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
        if (capturingKeybind) {
            boolean shift = (modifiers & 1) != 0;
            boolean ctrl = (modifiers & 2) != 0;
            boolean alt = (modifiers & 4) != 0;
            return handleCaptureKey(keyCode, shift, ctrl, alt);
        }
        return super.keyPressed(keyCode, scanCode, modifiers);
    }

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
        String badge = connected ? "TERHUBUNG" : "MENUNGGU";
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
            g.drawString(this.font, "KONTROL OVERLAY & KONEKSI", innerX, baseY + 3, COL_EMERALD_LIGHT);
            int hudHeaderY = baseY + 94;
            g.fill(innerX, hudHeaderY - 4, innerX + innerW, hudHeaderY - 3, COL_BORDER);
            g.drawString(this.font, "PINNED IN-GAME HUD (SINKRON 2-ARAH)", innerX, hudHeaderY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_PERF) {
            drawBoxLegacy(g, innerX, baseY, innerX + innerW, baseY + 48, COL_CARD_BG, COL_EMERALD_BORDER);
            g.drawString(this.font, "Renderer: " + graphicsStack.summaryLabel(), innerX + 8, baseY + 7, COL_EMERALD_LIGHT);
            boolean jbr = HotSwapAgent.isEnhancedRedefinitionActive();
            g.drawString(
                this.font,
                "Hot-Swap Engine: " + (jbr ? "JBR DCEVM Aktif (0 Relaunch)" : "Java Standar (" + HotSwapAgent.getJvmVendorLabel() + ")"),
                innerX + 8, baseY + 20, jbr ? COL_EMERALD_SOFT : COL_MUTED
            );
            g.drawString(this.font, "Memori JVM: " + formatJvmMemory(), innerX + 8, baseY + 33, COL_MUTED);

            int reloadHdrY = baseY + 134;
            g.fill(innerX, reloadHdrY - 4, innerX + innerW, reloadHdrY - 3, COL_BORDER);
            g.drawString(this.font, "LIVE ASSET RELOAD (TANPA RESTART)", innerX, reloadHdrY + 1, COL_EMERALD_LIGHT);
        } else if (activeTab == TAB_INFO) {
            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            boolean connected = mod != null && mod.isBridgeConnected();
            OverlayProtocol.HudTelemetry tel = mod != null ? mod.getLatestTelemetry() : null;
            boolean inWorld = this.minecraft != null && this.minecraft.level != null;

            drawBoxLegacy(g, innerX, baseY, innerX + innerW, baseY + 76, COL_CARD_BG, COL_EMERALD_BORDER);
            g.drawString(this.font, "STATUS SISTEM & TELEMETRI", innerX + 8, baseY + 6, COL_EMERALD_LIGHT);
            int col2X = innerX + (innerW / 2) + 4;
            g.drawString(this.font, "Versi Mod: v" + MOD_VERSION, innerX + 8, baseY + 20, COL_TEXT);
            g.drawString(this.font, "Bridge: " + (connected ? "Terhubung" : "Menunggu"), col2X, baseY + 20, connected ? COL_EMERALD_LIGHT : COL_AMBER);
            g.drawString(this.font, "Game: MC " + PlatformBridge.getMinecraftVersion(), innerX + 8, baseY + 33, COL_MUTED);
            g.drawString(this.font, "Konteks: " + (inWorld ? "In-World" : "Homescreen"), col2X, baseY + 33, COL_MUTED);
            g.drawString(this.font, "FPS: " + (tel != null ? tel.fps() : 0) + " FPS", innerX + 8, baseY + 46, COL_MUTED);
            g.drawString(this.font, "RAM: " + formatJvmMemory(), col2X, baseY + 46, COL_MUTED);
            g.drawString(this.font, "Grafis: " + graphicsStack.summaryLabel(), innerX + 8, baseY + 59, COL_MUTED);

            int curY = baseY + 86;
            int wrapW = Math.max(160, innerW - 16);
            for (GuideEntry entry : getGuideEntries()) {
                g.drawString(this.font, entry.heading(), innerX, curY, COL_EMERALD_LIGHT);
                curY += 13;
                for (String bullet : entry.bullets()) {
                    List<FormattedCharSequence> wrapped = this.font.split(Component.literal("- " + bullet), wrapW);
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
            g.drawString(this.font, "In-Game Overlay & Mod Manager Bridge", tx, baseY + 24, COL_TEXT);
            g.drawString(this.font, "Versi " + MOD_VERSION + "  |  GPL-3.0+ (Open Source)", tx, baseY + 37, COL_MUTED);

            int cy = baseY + 66;
            drawBoxLegacy(g, innerX, cy, innerX + innerW, cy + 98, COL_CARD_BG, COL_BORDER);
            g.drawString(this.font, "KREDIT & INFORMASI PENGEMBANG", innerX + 8, cy + 7, COL_EMERALD_LIGHT);
            g.drawString(this.font, "Pengembang Utama : Hafast2008 (Hafiz Noval Rianto)", innerX + 8, cy + 22, COL_TEXT);
            g.drawString(this.font, "Kontributor      : LoadModer Community Contributors", innerX + 8, cy + 35, COL_TEXT);
            g.drawString(this.font, "Lisensi          : GNU GPL v3.0+ (Open Source Copyleft)", innerX + 8, cy + 48, COL_MUTED);
            g.drawString(this.font, "Dukungan Loader  : Fabric, Quilt, NeoForge, Forge", innerX + 8, cy + 61, COL_MUTED);
            g.drawString(this.font, "Target Versi MC  : 1.20.1, 1.21.1, 1.21.4, 26.3", innerX + 8, cy + 74, COL_MUTED);
            g.drawString(this.font, "Repositori       : github.com/2Hafast8/LoadModer", innerX + 8, cy + 86, COL_EMERALD_SOFT);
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
            g.drawCenteredString(this.font, "Scroll roda mouse untuk melihat pengaturan lainnya", this.width / 2, this.height - 41, COL_MUTED);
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
            capturingKeybind = false;
            statusBanner = "Perekaman keybind dibatalkan.";
            rebuild();
            return true;
        }
        String canonical = OverlayClientConfig.resolveCanonicalKeyName(inputKey);
        if (canonical == null) {
            statusBanner = "Tombol tidak didukung. Coba Tab, F1-F12, huruf, Insert, atau RightShift.";
            return true;
        }
        boolean isBareModifier = "LeftShift".equals(canonical) || "RightShift".equals(canonical)
            || "LeftCtrl".equals(canonical) || "RightCtrl".equals(canonical)
            || "LeftAlt".equals(canonical) || "RightAlt".equals(canonical);

        OverlayClientConfig.OverlayKeybind nextBind = isBareModifier
            ? new OverlayClientConfig.OverlayKeybind(canonical, false, false, false)
            : new OverlayClientConfig.OverlayKeybind(canonical, shift, ctrl, alt);

        config.setKeybind(nextBind);
        capturingKeybind = false;
        saveAndSync();
        statusBanner = "Keybind diperbarui ke: " + nextBind.displayLabel();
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
