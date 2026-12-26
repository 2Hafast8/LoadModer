package net.caffeinemc.mods.sodium.api.config.structure;

import net.caffeinemc.mods.sodium.api.config.StorageEventHandler;
import net.caffeinemc.mods.sodium.api.config.option.OptionImpact;
import net.minecraft.network.chat.Component;

import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;

public interface StatefulOptionBuilder<V> extends OptionBuilder {
    @Override
    StatefulOptionBuilder<V> setName(Component name);
    StatefulOptionBuilder<V> setStorageHandler(StorageEventHandler handler);
    @Override
    StatefulOptionBuilder<V> setTooltip(Component tooltip);
    StatefulOptionBuilder<V> setTooltip(Function<V, Component> tooltip);
    StatefulOptionBuilder<V> setImpact(OptionImpact impact);
    StatefulOptionBuilder<V> setDefaultValue(V value);
    StatefulOptionBuilder<V> setBinding(Consumer<V> setter, Supplier<V> getter);
}
