package dev.loadmoder.companion.mixin;

import dev.loadmoder.companion.gui.LoadModerConfigScreen;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
//? if >=1.21 {
import net.minecraft.client.gui.screens.options.OptionsScreen;
//?} else {
/*import net.minecraft.client.gui.screens.OptionsScreen;*/
//?}
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Adds a compact "LoadModer..." button to Minecraft's vanilla Options screen so players
 * without Sodium or Mod Menu can still open LoadModerConfigScreen cleanly.
 */
@Mixin(OptionsScreen.class)
public abstract class OptionsScreenMixin extends Screen {
    protected OptionsScreenMixin(Component title) {
        super(title);
    }

    @Inject(method = "init", at = @At("TAIL"))
    private void loadmoder$addConfigButton(CallbackInfo ci) {
        int btnW = 92;
        int x = Math.max(8, this.width - btnW - 10);
        int y = 6;
        this.addRenderableWidget(
            Button.builder(Component.literal("LoadModer..."), button -> {
                if (this.minecraft != null) {
                    //? if >=26.1 {
                    this.minecraft.gui.setScreen(new LoadModerConfigScreen(this));
                    //?} else {
                    /*this.minecraft.setScreen(new LoadModerConfigScreen(this));*/
                    //?}
                }
            }).bounds(x, y, btnW, 20).build()
        );
    }
}
