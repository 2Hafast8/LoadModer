package dev.loadmoder.companion.config;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
//? if >=26.1 {
import net.minecraft.resources.Identifier;
//?}
//? if fabric && >=26.1 {
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
//?} elif fabric {
/*import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;*/
//?} elif neoforge {
/*import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;*/
//?} else {
/*import net.minecraftforge.client.event.RegisterKeyMappingsEvent;*/
//?}

/**
 * Registers LoadModer's ComboKeyMappings into Minecraft's Key Binds screen across MC 1.20.1 - 26.4.1
 * with 2-way Desktop sync for multi-key combos and standalone keys.
 */
public final class LoadModerKeyMappings {
    public static final String KEY_TOGGLE_OVERLAY_ID = "key.loadmoder_companion.toggle_overlay";
    public static final String KEY_RADIAL_WHEEL_ID = "key.loadmoder_companion.radial_wheel";
    public static final String LEGACY_CATEGORY_ID = "key.categories.loadmoder_companion";

    //? if >=26.1 && fabric {
    private static final KeyMapping.Category CATEGORY =
        KeyMapping.Category.register(Identifier.fromNamespaceAndPath("loadmoder_companion", "general"));
    //?} elif >=26.1 && neoforge {
    /*private static final KeyMapping.Category CATEGORY =
        new KeyMapping.Category(Identifier.fromNamespaceAndPath("loadmoder_companion", "general"));*/
    //?}

    private static volatile ComboKeyMapping toggleOverlayKey;
    private static volatile ComboKeyMapping radialWheelKey;

    private static volatile String lastObservedToggleSig = "";
    private static volatile String lastObservedRadialSig = "";
    private static volatile boolean initialSyncDone = false;

    private static volatile ComboKeyMapping pendingStandaloneCombo = null;
    private static volatile int pendingStandaloneModifierKey = -1;
    private static volatile Runnable pendingStandaloneFinishCallback = null;

    private LoadModerKeyMappings() {}

    public static InputConstants.Type keyboardInputType() {
        //? if >=26.1 {
        return InputConstants.Type.KEYBOARD;
        //?} else {
        /*return InputConstants.Type.KEYSYM;*/
        //?}
    }

    private static ComboKeyMapping createToggleMapping() {
        //? if >=26.1 {
        return new ComboKeyMapping(
            KEY_TOGGLE_OVERLAY_ID,
            keyboardInputType(),
            InputConstants.KEY_TAB,
            CATEGORY,
            true,
            false,
            false
        );
        //?} else {
        /*return new ComboKeyMapping(
            KEY_TOGGLE_OVERLAY_ID,
            keyboardInputType(),
            InputConstants.KEY_TAB,
            LEGACY_CATEGORY_ID,
            true,
            false,
            false
        );*/
        //?}
    }

    private static ComboKeyMapping createRadialMapping() {
        //? if >=26.1 {
        return new ComboKeyMapping(
            KEY_RADIAL_WHEEL_ID,
            keyboardInputType(),
            InputConstants.KEY_Q,
            CATEGORY,
            false,
            false,
            true
        );
        //?} else {
        /*return new ComboKeyMapping(
            KEY_RADIAL_WHEEL_ID,
            keyboardInputType(),
            InputConstants.KEY_Q,
            LEGACY_CATEGORY_ID,
            false,
            false,
            true
        );*/
        //?}
    }

    //? if fabric && >=26.1 {
    public static void registerFabric() {
        ComboKeyMapping toggle = createToggleMapping();
        ComboKeyMapping radial = createRadialMapping();
        KeyMappingHelper.registerKeyMapping(toggle);
        KeyMappingHelper.registerKeyMapping(radial);
        toggleOverlayKey = toggle;
        radialWheelKey = radial;
    }
    //?} elif fabric {
    /*public static void registerFabric() {
        ComboKeyMapping toggle = createToggleMapping();
        ComboKeyMapping radial = createRadialMapping();
        KeyBindingHelper.registerKeyBinding(toggle);
        KeyBindingHelper.registerKeyBinding(radial);
        toggleOverlayKey = toggle;
        radialWheelKey = radial;
    }*/
    //?} elif neoforge {
    /*public static void registerNeoForge(RegisterKeyMappingsEvent event) {
        //? if >=26.1 {
        event.registerCategory(CATEGORY);
        //?}
        toggleOverlayKey = createToggleMapping();
        radialWheelKey = createRadialMapping();
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        hydrateSavedModifiersIfKeyMatches(toggleOverlayKey, cfg.getKeybind());
        hydrateSavedModifiersIfKeyMatches(radialWheelKey, cfg.getRadialKeybind());
        event.register(toggleOverlayKey);
        event.register(radialWheelKey);
    }*/
    //?} else {
    /*public static void registerForge(RegisterKeyMappingsEvent event) {
        toggleOverlayKey = createToggleMapping();
        radialWheelKey = createRadialMapping();
        OverlayClientConfig cfg = OverlayClientConfig.getInstance();
        hydrateSavedModifiersIfKeyMatches(toggleOverlayKey, cfg.getKeybind());
        hydrateSavedModifiersIfKeyMatches(radialWheelKey, cfg.getRadialKeybind());
        event.register(toggleOverlayKey);
        event.register(radialWheelKey);
    }*/
    //?}

    public static ComboKeyMapping getToggleOverlayKey() {
        return toggleOverlayKey;
    }

    public static ComboKeyMapping getRadialWheelKey() {
        return radialWheelKey;
    }

    public static void setPendingStandaloneModifier(ComboKeyMapping combo, int keyCode, Runnable onFinished) {
        pendingStandaloneCombo = combo;
        pendingStandaloneModifierKey = keyCode;
        pendingStandaloneFinishCallback = onFinished;
    }

    public static void clearPendingStandaloneModifier() {
        pendingStandaloneCombo = null;
        pendingStandaloneModifierKey = -1;
        pendingStandaloneFinishCallback = null;
    }

    public static boolean tryCommitPendingStandaloneModifier(int releasedKeyCode) {
        ComboKeyMapping combo = pendingStandaloneCombo;
        int expectedKey = pendingStandaloneModifierKey;
        Runnable finish = pendingStandaloneFinishCallback;
        if (combo == null || expectedKey < 0 || releasedKeyCode != expectedKey) {
            return false;
        }
        clearPendingStandaloneModifier();
        InputConstants.Key bound = keyboardInputType().getOrCreate(releasedKeyCode);
        combo.setKeyWithModifiers(bound, false, false, false);
        if (finish != null) {
            finish.run();
        }
        return true;
    }

    public static int getBoundKeyCode(KeyMapping mapping) {
        if (mapping == null || mapping.isUnbound()) {
            return -1;
        }
        try {
            //? if fabric && >=26.1 {
            InputConstants.Key bound = KeyMappingHelper.getBoundKeyOf(mapping);
            //?} elif fabric {
            /*InputConstants.Key bound = KeyBindingHelper.getBoundKeyOf(mapping);*/
            //?} else {
            /*InputConstants.Key bound = mapping.getKey();*/
            //?}
            if (bound == null || bound.getType() != keyboardInputType()) {
                return -1;
            }
            return bound.getValue();
        } catch (Throwable ignored) {
            return -1;
        }
    }

    public static boolean matchesToggleKey(int key, boolean shiftDown, boolean ctrlDown, boolean altDown) {
        ComboKeyMapping km = toggleOverlayKey;
        if (km != null) {
            return km.matchesCombo(key, shiftDown, ctrlDown, altDown);
        }
        OverlayClientConfig.OverlayKeybind fallback = OverlayClientConfig.getInstance().getKeybind();
        return fallback != null && fallback.matches(key, shiftDown, ctrlDown, altDown);
    }

    public static boolean matchesRadialKey(int key, boolean shiftDown, boolean ctrlDown, boolean altDown) {
        ComboKeyMapping km = radialWheelKey;
        if (km != null) {
            return km.matchesCombo(key, shiftDown, ctrlDown, altDown);
        }
        OverlayClientConfig.OverlayKeybind fallback = OverlayClientConfig.getInstance().getRadialKeybind();
        return fallback != null && fallback.matches(key, shiftDown, ctrlDown, altDown);
    }

    public static boolean isRadialReleaseKey(int key) {
        ComboKeyMapping km = radialWheelKey;
        if (km != null) {
            return km.isReleaseKey(key);
        }
        OverlayClientConfig.OverlayKeybind radialBind = OverlayClientConfig.getInstance().getRadialKeybind();
        if (radialBind == null) return true;
        int expected = OverlayClientConfig.resolveInputConstant(radialBind.key());
        if (expected >= 0 && key == expected) return true;
        if (radialBind.alt() && (key == InputConstants.KEY_LALT || key == InputConstants.KEY_RALT)) return true;
        if (radialBind.ctrl() && (key == InputConstants.KEY_LCONTROL || key == InputConstants.KEY_RCONTROL)) return true;
        return radialBind.shift() && (key == InputConstants.KEY_LSHIFT || key == InputConstants.KEY_RSHIFT);
    }

    private static String signatureOf(ComboKeyMapping km) {
        if (km == null) return "null";
        return getBoundKeyCode(km) + ":" + km.isRequireShift() + ":" + km.isRequireCtrl() + ":" + km.isRequireAlt();
    }

    /** Hydrates saved combo modifiers on first tick, then syncs Controls rebinds back to config. */
    public static boolean syncFromMinecraftIfChanged(OverlayClientConfig cfg) {
        if (cfg == null || (toggleOverlayKey == null && radialWheelKey == null)) {
            return false;
        }
        if (!initialSyncDone) {
            initialSyncDone = true;
            hydrateSavedModifiersIfKeyMatches(toggleOverlayKey, cfg.getKeybind());
            hydrateSavedModifiersIfKeyMatches(radialWheelKey, cfg.getRadialKeybind());
            lastObservedToggleSig = signatureOf(toggleOverlayKey);
            lastObservedRadialSig = signatureOf(radialWheelKey);
            boolean changed = applyMappingToConfig(cfg, toggleOverlayKey, true);
            changed |= applyMappingToConfig(cfg, radialWheelKey, false);
            return changed;
        }

        boolean changed = false;
        String curToggleSig = signatureOf(toggleOverlayKey);
        if (!curToggleSig.equals(lastObservedToggleSig)) {
            lastObservedToggleSig = curToggleSig;
            changed |= applyMappingToConfig(cfg, toggleOverlayKey, true);
        }
        String curRadialSig = signatureOf(radialWheelKey);
        if (!curRadialSig.equals(lastObservedRadialSig)) {
            lastObservedRadialSig = curRadialSig;
            changed |= applyMappingToConfig(cfg, radialWheelKey, false);
        }
        return changed;
    }

    private static void hydrateSavedModifiersIfKeyMatches(
        ComboKeyMapping km,
        OverlayClientConfig.OverlayKeybind saved
    ) {
        if (km == null || saved == null) return;
        int savedCode = OverlayClientConfig.resolveInputConstant(saved.key());
        int currentCode = getBoundKeyCode(km);
        if (savedCode >= 0 && savedCode == currentCode) {
            km.setModifiers(saved.shift(), saved.ctrl(), saved.alt());
        }
    }

    private static boolean applyMappingToConfig(OverlayClientConfig cfg, ComboKeyMapping km, boolean isToggle) {
        if (km == null) return false;
        int code = getBoundKeyCode(km);
        if (code < 0) return false;
        String canonical = OverlayClientConfig.resolveCanonicalKeyName(code);
        if (canonical == null || canonical.isBlank()) return false;
        OverlayClientConfig.OverlayKeybind next = new OverlayClientConfig.OverlayKeybind(
            canonical,
            km.isRequireShift(),
            km.isRequireCtrl(),
            km.isRequireAlt()
        );
        OverlayClientConfig.OverlayKeybind prev = isToggle ? cfg.getKeybind() : cfg.getRadialKeybind();
        if (next.equals(prev)) return false;
        if (isToggle) {
            cfg.setKeybind(next);
        } else {
            cfg.setRadialKeybind(next);
        }
        return true;
    }

    public static void applyKeybindFromConfig(
        Minecraft client,
        ComboKeyMapping target,
        OverlayClientConfig.OverlayKeybind kb
    ) {
        if (target == null || kb == null) {
            return;
        }
        int code = OverlayClientConfig.resolveInputConstant(kb.key());
        if (code < 0) {
            return;
        }
        if (getBoundKeyCode(target) == code
            && target.isRequireShift() == kb.shift()
            && target.isRequireCtrl() == kb.ctrl()
            && target.isRequireAlt() == kb.alt()) {
            return;
        }
        Runnable applyTask = () -> {
            try {
                target.setKeyWithModifiers(
                    keyboardInputType().getOrCreate(code),
                    kb.shift(),
                    kb.ctrl(),
                    kb.alt()
                );
                KeyMapping.resetMapping();
                if (target == toggleOverlayKey) {
                    lastObservedToggleSig = signatureOf(target);
                } else if (target == radialWheelKey) {
                    lastObservedRadialSig = signatureOf(target);
                }
                if (client != null && client.options != null) {
                    client.options.save();
                }
            } catch (Throwable ignored) {
            }
        };
        if (client != null) {
            client.execute(applyTask);
        } else {
            applyTask.run();
        }
    }
}
