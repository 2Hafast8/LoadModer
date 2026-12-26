package net.caffeinemc.mods.sodium.api.config.structure;

import net.caffeinemc.mods.sodium.api.config.StorageEventHandler;
import net.caffeinemc.mods.sodium.api.config.option.OptionImpact;
import net.minecraft.network.chat.Component;

import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;

public interface BooleanOptionBuilder extends StatefulOptionBuilder<Boolean> {
    @Override
    BooleanOptionBuilder setName(Component name);
    @Override
    BooleanOptionBuilder setEnabled(boolean enabled);
    @Override
    BooleanOptionBuilder setStorageHandler(StorageEventHandler handler);
    @Override
    BooleanOptionBuilder setTooltip(Component tooltip);
    @Override
    BooleanOptionBuilder setTooltip(Function<Boolean, Component> tooltip);
    @Override
    BooleanOptionBuilder setImpact(OptionImpact impact);
    @Override
    BooleanOptionBuilder setDefaultValue(Boolean value);
    @Override
    BooleanOptionBuilder setBinding(Consumer<Boolean> setter, Supplier<Boolean> getter);
}
