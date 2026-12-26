package net.caffeinemc.mods.sodium.api.config.structure;

import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

import java.util.function.Consumer;

public interface ExternalButtonOptionBuilder extends OptionBuilder {
    @Override
    ExternalButtonOptionBuilder setName(Component name);
    @Override
    ExternalButtonOptionBuilder setTooltip(Component tooltip);
    @Override
    ExternalButtonOptionBuilder setEnabled(boolean enabled);
    ExternalButtonOptionBuilder setScreenConsumer(Consumer<Screen> screenConsumer);
}
