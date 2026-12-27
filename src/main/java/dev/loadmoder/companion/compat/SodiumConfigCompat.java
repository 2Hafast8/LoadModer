package dev.loadmoder.companion.compat;

//? if fabric || neoforge {
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.config.CompanionI18n;
import dev.loadmoder.companion.config.OverlayClientConfig;
import dev.loadmoder.companion.gui.LoadModerConfigScreen;
import net.caffeinemc.mods.sodium.api.config.ConfigEntryPoint;
import net.caffeinemc.mods.sodium.api.config.structure.ConfigBuilder;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
//? if >=1.21 {
import net.caffeinemc.mods.sodium.api.config.StorageEventHandler;
import net.caffeinemc.mods.sodium.api.config.option.OptionImpact;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
//? if >=26.1 {
import net.minecraft.resources.Identifier;
//?} else {
/*import net.minecraft.resources.ResourceLocation;*/
//?}
//?}

/**
 * Optional Sodium Video Settings integration loaded via sodium:config_api_user.
 */
public final class SodiumConfigCompat implements ConfigEntryPoint {
    //? if >=1.21 {
    private static final Logger LOGGER = LoggerFactory.getLogger("LoadModerCompanion");
    private static final String MOD_ID = "loadmoder_companion";
    private static final StorageEventHandler SYNC_HANDLER = () -> {
        OverlayClientConfig.getInstance().save();
        LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
        if (mod != null) {
            mod.syncConfigFromExternalScreen();
        }
    };

    //? if >=26.1 {
    private static Identifier optId(String path) {
        return Identifier.fromNamespaceAndPath(MOD_ID, path);
    }
    //?} else {
    /*private static ResourceLocation optId(String path) {
        return ResourceLocation.fromNamespaceAndPath(MOD_ID, path);
    }*/
    //?}
    //?}

    @Override
    public void registerConfigLate(ConfigBuilder builder) {
        var modOptions = builder.registerOwnModOptions().setName("LoadModer");

        //? if >=1.21 {
        try {
            OverlayClientConfig cfg = OverlayClientConfig.getInstance();

        var desktopGroup = builder.createOptionGroup()
            .setName(Component.literal("Overlay Power & Render (2-Way Sync)"))
            .addOption(
                builder.createBooleanOption(optId("master_overlay"))
                    .setName(Component.literal("Master Overlay"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Enable or completely disable LoadModer In-Game Overlay (True Kill Switch). "
                            + "When OFF, the WebSocket bridge, Overlay window, and Mixin hooks stop (~0% overhead).",
                        "Aktifkan atau matikan total LoadModer In-Game Overlay (True Kill Switch). "
                            + "Saat OFF, seluruh bridge WebSocket, window Overlay, dan Mixin hook berhenti (~0% beban)."
                    )))
                    .setImpact(OptionImpact.HIGH)
                    .setDefaultValue(true)
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setOverlayEnabled, cfg::isOverlayEnabled)
            )
            .addOption(
                builder.createEnumOption(optId("power_profile"), OverlayClientConfig.PowerProfilePref.class)
                    .setName(Component.literal("Power Profile"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "LoadModer Desktop power profile (Ultra-Light iGPU, Balanced, Full, Custom). "
                            + "Changes sync 2-way with Desktop & Tray.",
                        "Profil daya LoadModer Desktop (Ultra-Light iGPU, Balanced, Full, Custom). "
                            + "Perubahan langsung disinkronkan 2-arah ke Desktop & Tray."
                    )))
                    .setImpact(OptionImpact.HIGH)
                    .setDefaultValue(OverlayClientConfig.PowerProfilePref.BALANCED)
                    .setElementNameProvider(v -> Component.literal(v.label()))
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setPowerProfile, cfg::getPowerProfile)
            )
            .addOption(
                builder.createEnumOption(optId("overlay_render_mode"), OverlayClientConfig.RenderModePref.class)
                    .setName(Component.literal("Overlay Render Mode"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Auto uses Native Overlay in Borderless/Windowed (0% OSR pixel copy) and OSR in Exclusive Fullscreen.",
                        "Auto memakai Native Overlay di Borderless/Windowed (0% salin piksel OSR) dan OSR di Exclusive Fullscreen."
                    )))
                    .setImpact(OptionImpact.HIGH)
                    .setDefaultValue(OverlayClientConfig.RenderModePref.AUTO)
                    .setElementNameProvider(v -> Component.literal(v.label()))
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setOverlayRenderMode, cfg::getOverlayRenderMode)
            )
            .addOption(
                builder.createEnumOption(optId("visual_blur"), OverlayClientConfig.BlurModePref.class)
                    .setName(Component.literal("Overlay Visual Blur"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Control Overlay frosted-glass (backdrop-blur) effect. Disable blur on iGPUs to save GPU bandwidth.",
                        "Atur efek kaca buram (backdrop-blur) Overlay. Pilih Matikan Blur pada iGPU untuk menghemat GPU bandwidth."
                    )))
                    .setImpact(OptionImpact.MEDIUM)
                    .setDefaultValue(OverlayClientConfig.BlurModePref.AUTO)
                    .setElementNameProvider(v -> Component.literal(v.label()))
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setBlurMode, cfg::getBlurMode)
            );

        var gpuGroup = builder.createOptionGroup()
            .setName(Component.literal("In-Game GPU & OSR Pipeline"))
            .addOption(
                builder.createEnumOption(optId("gpu_upload_mode"), OverlayClientConfig.GpuUploadMode.class)
                    .setName(Component.literal("GPU Upload Mode"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Direct Sub-Rect only uploads changed pixel regions (fastest). "
                            + "Use Safe Full Upload only if flickering occurs on specific drivers/shaders.",
                        "Direct Sub-Rect hanya mengunggah area piksel yang berubah (tercepat). "
                            + "Gunakan Safe Full Upload hanya bila muncul flicker pada driver/shader tertentu."
                    )))
                    .setImpact(OptionImpact.MEDIUM)
                    .setDefaultValue(OverlayClientConfig.GpuUploadMode.DIRECT_SUBRECT)
                    .setElementNameProvider(v -> Component.literal(v.label()))
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setGpuUploadMode, cfg::getGpuUploadMode)
            )
            .addOption(
                builder.createEnumOption(optId("shader_compat_mode"), OverlayClientConfig.ShaderCompatMode.class)
                    .setName(Component.literal("Shader / Sodium Compat"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Choose Automatic or Safe HUD when running specific Iris/Oculus pipelines.",
                        "Pilih Otomatis atau Safe HUD apabila memakai pipeline Iris/Oculus tertentu."
                    )))
                    .setImpact(OptionImpact.LOW)
                    .setDefaultValue(OverlayClientConfig.ShaderCompatMode.AUTO)
                    .setElementNameProvider(v -> Component.literal(v.label()))
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setShaderCompatMode, cfg::getShaderCompatMode)
            )
            .addOption(
                builder.createIntegerOption(optId("frame_queue_limit"))
                    .setName(Component.literal("OSR Frame Queue"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "OSR frame queue cap (default 4). Lower values reduce latency and memory while Overlay is open.",
                        "Batas antrean frame OSR (default 4). Nilai lebih kecil mengurangi latensi dan memori saat Overlay terbuka."
                    )))
                    .setImpact(OptionImpact.LOW)
                    .setDefaultValue(4)
                    .setRange(2, 8, 2)
                    .setValueFormatter(v -> Component.literal(v + " frames"))
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setFrameQueueLimit, cfg::getFrameQueueLimit)
            )
            .addOption(
                builder.createBooleanOption(optId("world_3d_lyrics"))
                    .setName(Component.literal("3D World Floating Lyrics"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Display floating 3D music lyrics inside the game world (default OFF for 0 world render overhead).",
                        "Tampilkan lirik musik 3D melayang di dunia game (default OFF agar 0 beban render world)."
                    )))
                    .setImpact(OptionImpact.MEDIUM)
                    .setDefaultValue(false)
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setWorld3dLyricsEnabled, cfg::isWorld3dLyricsEnabled)
            )
            .addOption(
                builder.createBooleanOption(optId("debug_telemetry_hud"))
                    .setName(Component.literal("Debug OSR Telemetry"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Display debug OSR upload & bridge telemetry in the corner of the screen.",
                        "Tampilkan statistik debug upload OSR & bridge di sudut layar."
                    )))
                    .setImpact(OptionImpact.LOW)
                    .setDefaultValue(false)
                    .setStorageHandler(SYNC_HANDLER)
                    .setBinding(cfg::setShowDebugHud, cfg::isShowDebugHud)
            );

        var moreGroup = builder.createOptionGroup()
            .setName(Component.literal("Full Configuration"))
            .addOption(
                builder.createExternalButtonOption(optId("open_full_settings"))
                    .setName(Component.literal("LoadModer Overlay Settings"))
                    .setTooltip(Component.literal(CompanionI18n.tr(
                        "Open the full 5-tab LoadModer settings screen (Keybinds, 5 Pinned HUDs, Privacy Guard, Info & Credits).",
                        "Buka layar pengaturan lengkap 5-tab LoadModer (Keybind, 5 Pinned HUD, Privacy Guard, Info & Kredit)."
                    )))
                    .setScreenConsumer(SodiumConfigCompat::openConfigScreen)
            );

            modOptions.addPage(
                builder.createOptionPage()
                    .setName(Component.literal("Overlay Performance"))
                    .addOptionGroup(desktopGroup)
                    .addOptionGroup(gpuGroup)
                    .addOptionGroup(moreGroup)
            );
        } catch (Throwable ex) {
            LOGGER.warn("Falling back to ExternalPage in Sodium config: {}", ex.getMessage());
        }
        //?}

        modOptions.addPage(
            builder.createExternalPage()
                .setName(Component.literal("LoadModer Overlay"))
                .setScreenConsumer(SodiumConfigCompat::openConfigScreen)
        );
    }

    private static void openConfigScreen(Screen parent) {
        Minecraft mc = Minecraft.getInstance();
        if (mc == null) {
            return;
        }
        Screen screen = new LoadModerConfigScreen(parent);
        openClientScreen(mc, screen);
    }

    private static void openClientScreen(Minecraft mc, Screen screen) {
        //? if >=26.1 {
        if (mc.gui != null) {
            mc.gui.setScreen(screen);
        }
        //?} else {
        /*mc.setScreen(screen);*/
        //?}
    }
}
//?} else {
/*public final class SodiumConfigCompat {
    private SodiumConfigCompat() {}
}*/
//?}
