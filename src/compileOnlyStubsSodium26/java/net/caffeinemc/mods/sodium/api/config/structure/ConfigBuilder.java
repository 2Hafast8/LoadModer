package net.caffeinemc.mods.sodium.api.config.structure;

import net.minecraft.resources.Identifier;

public interface ConfigBuilder {
    ModOptionsBuilder registerOwnModOptions();
    OptionPageBuilder createOptionPage();
    ExternalPageBuilder createExternalPage();
    OptionGroupBuilder createOptionGroup();
    BooleanOptionBuilder createBooleanOption(Identifier id);
    IntegerOptionBuilder createIntegerOption(Identifier id);
    <E extends Enum<E>> EnumOptionBuilder<E> createEnumOption(Identifier id, Class<E> enumClass);
    ExternalButtonOptionBuilder createExternalButtonOption(Identifier id);
}
