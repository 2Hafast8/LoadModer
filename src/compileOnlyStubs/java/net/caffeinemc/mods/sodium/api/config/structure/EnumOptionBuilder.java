package net.caffeinemc.mods.sodium.api.config.structure;

import net.caffeinemc.mods.sodium.api.config.StorageEventHandler;
import net.caffeinemc.mods.sodium.api.config.option.OptionImpact;
import net.minecraft.network.chat.Component;

import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;

public interface EnumOptionBuilder<E extends Enum<E>> extends StatefulOptionBuilder<E> {
    @Override
    EnumOptionBuilder<E> setName(Component name);
    @Override
    EnumOptionBuilder<E> setEnabled(boolean enabled);
    @Override
    EnumOptionBuilder<E> setStorageHandler(StorageEventHandler handler);
    @Override
    EnumOptionBuilder<E> setTooltip(Component tooltip);
    @Override
    EnumOptionBuilder<E> setTooltip(Function<E, Component> tooltip);
    @Override
    EnumOptionBuilder<E> setImpact(OptionImpact impact);
    @Override
    EnumOptionBuilder<E> setDefaultValue(E value);
    @Override
    EnumOptionBuilder<E> setBinding(Consumer<E> setter, Supplier<E> getter);
    EnumOptionBuilder<E> setElementNameProvider(Function<E, Component> provider);
}
