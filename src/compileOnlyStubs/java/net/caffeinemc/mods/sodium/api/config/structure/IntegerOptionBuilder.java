package net.caffeinemc.mods.sodium.api.config.structure;

import net.caffeinemc.mods.sodium.api.config.StorageEventHandler;
import net.caffeinemc.mods.sodium.api.config.option.ControlValueFormatter;
import net.caffeinemc.mods.sodium.api.config.option.OptionImpact;
import net.minecraft.network.chat.Component;

import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;

public interface IntegerOptionBuilder extends StatefulOptionBuilder<Integer> {
    @Override
    IntegerOptionBuilder setName(Component name);
    @Override
    IntegerOptionBuilder setEnabled(boolean enabled);
    @Override
    IntegerOptionBuilder setStorageHandler(StorageEventHandler handler);
    @Override
    IntegerOptionBuilder setTooltip(Component tooltip);
    @Override
    IntegerOptionBuilder setTooltip(Function<Integer, Component> tooltip);
    @Override
    IntegerOptionBuilder setImpact(OptionImpact impact);
    @Override
    IntegerOptionBuilder setDefaultValue(Integer value);
    @Override
    IntegerOptionBuilder setBinding(Consumer<Integer> setter, Supplier<Integer> getter);
    IntegerOptionBuilder setRange(int min, int max, int step);
    IntegerOptionBuilder setValueFormatter(ControlValueFormatter formatter);
}
