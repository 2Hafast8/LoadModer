package dev.loadmoder.companion.compat;

import dev.loadmoder.companion.gui.LoadModerConfigScreen;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
//? if fabric {
import net.caffeinemc.mods.sodium.api.config.ConfigEntryPoint;
import net.caffeinemc.mods.sodium.api.config.structure.ConfigBuilder;
import net.minecraft.network.chat.Component;

/**
 * Optional Sodium 0.9+ Video Settings integration (loaded only when Sodium invokes sodium:config_api_user).
 */
public final class SodiumConfigCompat implements ConfigEntryPoint {
    @Override
    public void registerConfigLate(ConfigBuilder builder) {
        builder.registerOwnModOptions()
            .setName("LoadModer")
            .addPage(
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
    //?} else {
/*public final class SodiumConfigCompat {
    private SodiumConfigCompat() {}*/
    //?}

    private static void openClientScreen(Minecraft mc, Screen screen) {
        //? if >=26.1 {
        mc.gui.setScreen(screen);
        //?} else {
        /*mc.setScreen(screen);*/
        //?}
    }
}
