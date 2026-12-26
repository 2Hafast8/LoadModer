package dev.loadmoder.companion.config;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;

/**
 * KeyMapping subclass supporting modifier + key combos (e.g. Shift+Tab, Alt+Q, Ctrl+Shift+R)
 * as well as standalone single keys directly inside Minecraft's Options -> Controls -> Key Binds
 * with smart conflict detection (Alt+Q never falsely conflicts with vanilla Q / Drop).
 */
public final class ComboKeyMapping extends KeyMapping {
    private final boolean defaultShift;
    private final boolean defaultCtrl;
    private final boolean defaultAlt;

    private volatile boolean requireShift;
    private volatile boolean requireCtrl;
    private volatile boolean requireAlt;
    private volatile boolean internalUpdate = false;

    //? if >=26.1 {
    public ComboKeyMapping(
        String name,
        InputConstants.Type type,
        int defaultKeyCode,
        KeyMapping.Category category,
        boolean defaultShift,
        boolean defaultCtrl,
        boolean defaultAlt
    ) {
        super(name, type, defaultKeyCode, category);
        this.defaultShift = defaultShift;
        this.defaultCtrl = defaultCtrl;
        this.defaultAlt = defaultAlt;
        this.requireShift = defaultShift;
        this.requireCtrl = defaultCtrl;
        this.requireAlt = defaultAlt;
    }
    //?} else {
    /*public ComboKeyMapping(
        String name,
        InputConstants.Type type,
        int defaultKeyCode,
        String category,
        boolean defaultShift,
        boolean defaultCtrl,
        boolean defaultAlt
    ) {
        super(name, type, defaultKeyCode, category);
        this.defaultShift = defaultShift;
        this.defaultCtrl = defaultCtrl;
        this.defaultAlt = defaultAlt;
        this.requireShift = defaultShift;
        this.requireCtrl = defaultCtrl;
        this.requireAlt = defaultAlt;
    }*/
    //?}

    public boolean isRequireShift() { return requireShift; }
    public boolean isRequireCtrl() { return requireCtrl; }
    public boolean isRequireAlt() { return requireAlt; }
    public boolean hasAnyModifier() { return requireShift || requireCtrl || requireAlt; }

    public void setModifiers(boolean shift, boolean ctrl, boolean alt) {
        this.requireShift = shift;
        this.requireCtrl = ctrl;
        this.requireAlt = alt;
    }

    public void setKeyWithModifiers(InputConstants.Key key, boolean shift, boolean ctrl, boolean alt) {
        this.internalUpdate = true;
        try {
            this.requireShift = shift;
            this.requireCtrl = ctrl;
            this.requireAlt = alt;
            clearLoaderKeyModifier(key);
            super.setKey(key);
        } finally {
            this.internalUpdate = false;
        }
    }

    /**
     * On Forge/NeoForge, clears native KeyModifier to NONE so ComboKeyMapping owns modifier
     * presentation and matching uniformly without double-prefixing (e.g. "SHIFT + Shift + Tab").
     */
    private void clearLoaderKeyModifier(InputConstants.Key key) {
        //? if !fabric {
        /*try {
            for (java.lang.reflect.Method m : getClass().getMethods()) {
                if ("setKeyModifierAndCode".equals(m.getName()) && m.getParameterCount() == 2) {
                    Class<?> modEnum = m.getParameterTypes()[0];
                    if (modEnum.isEnum()) {
                        @SuppressWarnings({"unchecked", "rawtypes"})
                        Object noneVal = Enum.valueOf((Class<? extends Enum>) modEnum, "NONE");
                        m.invoke(this, noneVal, key);
                    }
                    return;
                }
            }
        } catch (Throwable ignored) {
        }*/
        //?}
    }

    public void resetModifiersToDefault() {
        this.requireShift = defaultShift;
        this.requireCtrl = defaultCtrl;
        this.requireAlt = defaultAlt;
    }

    @Override
    public void setKey(InputConstants.Key key) {
        if (!internalUpdate) {
            if (key == null || InputConstants.UNKNOWN.equals(key)) {
                this.requireShift = false;
                this.requireCtrl = false;
                this.requireAlt = false;
            } else if (key.equals(getDefaultKey())) {
                resetModifiersToDefault();
            }
        }
        super.setKey(key);
        clearLoaderKeyModifier(key);
    }

    @Override
    public boolean isDefault() {
        return super.isDefault()
            && requireShift == defaultShift
            && requireCtrl == defaultCtrl
            && requireAlt == defaultAlt;
    }

    @Override
    public Component getTranslatedKeyMessage() {
        if (isUnbound()) {
            return super.getTranslatedKeyMessage();
        }
        //? if !fabric {
        /*Component base = this.getKey().getDisplayName();*/
        //?} else {
        Component base = super.getTranslatedKeyMessage();
        //?}
        if (!hasAnyModifier()) {
            return base;
        }
        MutableComponent combined = Component.empty();
        if (requireCtrl) combined.append("Ctrl + ");
        if (requireAlt) combined.append("Alt + ");
        if (requireShift) combined.append("Shift + ");
        combined.append(base);
        return combined;
    }

    @Override
    public boolean same(KeyMapping other) {
        if (!super.same(other)) {
            return false;
        }
        if (other instanceof ComboKeyMapping otherCombo) {
            return this.requireShift == otherCombo.requireShift
                && this.requireCtrl == otherCombo.requireCtrl
                && this.requireAlt == otherCombo.requireAlt;
        }
        // A combo keybind (e.g. Shift+Tab or Alt+Q) does NOT conflict with plain vanilla Tab or Q
        return !this.hasAnyModifier();
    }

    public boolean matchesCombo(int keyCode, boolean shiftDown, boolean ctrlDown, boolean altDown) {
        if (isUnbound()) {
            return false;
        }
        int boundCode = LoadModerKeyMappings.getBoundKeyCode(this);
        return matchesComboCodes(boundCode, requireShift, requireCtrl, requireAlt, keyCode, shiftDown, ctrlDown, altDown);
    }

    public boolean isReleaseKey(int keyCode) {
        if (isUnbound()) {
            return true;
        }
        int boundCode = LoadModerKeyMappings.getBoundKeyCode(this);
        if (boundCode >= 0 && keyCode == boundCode) {
            return true;
        }
        if (requireAlt && (keyCode == InputConstants.KEY_LALT || keyCode == InputConstants.KEY_RALT)) {
            return true;
        }
        if (requireCtrl && (keyCode == InputConstants.KEY_LCONTROL || keyCode == InputConstants.KEY_RCONTROL)) {
            return true;
        }
        return requireShift && (keyCode == InputConstants.KEY_LSHIFT || keyCode == InputConstants.KEY_RSHIFT);
    }

    public static boolean isModifierKeyCode(int keyCode) {
        return keyCode == InputConstants.KEY_LSHIFT
            || keyCode == InputConstants.KEY_RSHIFT
            || keyCode == InputConstants.KEY_LCONTROL
            || keyCode == InputConstants.KEY_RCONTROL
            || keyCode == InputConstants.KEY_LALT
            || keyCode == InputConstants.KEY_RALT;
    }

    public static boolean matchesComboCodes(
        int boundCode,
        boolean reqShift,
        boolean reqCtrl,
        boolean reqAlt,
        int pressedKey,
        boolean shiftDown,
        boolean ctrlDown,
        boolean altDown
    ) {
        if (boundCode < 0 || pressedKey != boundCode) {
            return false;
        }
        boolean isShiftSelf = boundCode == InputConstants.KEY_LSHIFT || boundCode == InputConstants.KEY_RSHIFT;
        boolean isCtrlSelf = boundCode == InputConstants.KEY_LCONTROL || boundCode == InputConstants.KEY_RCONTROL;
        boolean isAltSelf = boundCode == InputConstants.KEY_LALT || boundCode == InputConstants.KEY_RALT;

        boolean shiftOk = isShiftSelf || (reqShift == shiftDown);
        boolean ctrlOk = isCtrlSelf || (reqCtrl == ctrlDown);
        boolean altOk = isAltSelf || (reqAlt == altDown);
        return shiftOk && ctrlOk && altOk;
    }
}
