package dev.loadmoder.companion.compat;

//? if fabric {
import com.terraformersmc.modmenu.api.ConfigScreenFactory;
import com.terraformersmc.modmenu.api.ModMenuApi;
import dev.loadmoder.companion.gui.LoadModerConfigScreen;

/**
 * Optional Mod Menu integration (loaded only when Mod Menu is present).
 */
public final class ModMenuCompat implements ModMenuApi {
    @Override
    public ConfigScreenFactory<?> getModConfigScreenFactory() {
        return LoadModerConfigScreen::new;
    }
}
//?} else {
/*public final class ModMenuCompat {
    private ModMenuCompat() {}
}*/
//?}
