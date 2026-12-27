package dev.loadmoder.companion.compat;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.mojang.blaze3d.platform.InputConstants;
import dev.loadmoder.companion.LoadModerCompanionMod;
import dev.loadmoder.companion.config.ComboKeyMapping;
import dev.loadmoder.companion.config.LoadModerKeyMappings;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
//? if >=1.21 {
import net.minecraft.client.gui.screens.options.controls.KeyBindsScreen;
//?} else {
/*import net.minecraft.client.gui.screens.controls.KeyBindsScreen;*/
//?}
import net.minecraft.network.chat.Component;

/**
 * On-demand live JVM KeyMapping inspector & rebinder with Controlling & Searchables compatibility.
 */
public final class KeybindBridge {
    private KeybindBridge() {}

    public static JsonObject buildKeybindsPayload(Minecraft client, String requestId) {
        JsonObject root = new JsonObject();
        root.addProperty("type", "keybinds:list");
        root.addProperty("requestId", requestId == null ? "" : requestId);

        GraphicsCompatDetector.DetectedGraphicsStack stack = GraphicsCompatDetector.getCached();
        root.addProperty("controllingInstalled", stack.controlling());
        root.addProperty("searchablesInstalled", stack.searchables());

        JsonArray arr = new JsonArray();
        if (client != null && client.options != null && client.options.keyMappings != null) {
            for (KeyMapping km : client.options.keyMappings) {
                if (km == null) continue;
                JsonObject obj = new JsonObject();
                String name = km.getName();
                obj.addProperty("name", name);
                obj.addProperty("label", Component.translatable(name).getString());
                //? if >=26.1 {
                obj.addProperty("category", km.getCategory().id().toString());
                obj.addProperty("categoryLabel", km.getCategory().label().getString());
                //?} else {
                /*obj.addProperty("category", km.getCategory());
                obj.addProperty("categoryLabel", Component.translatable(km.getCategory()).getString());*/
                //?}
                obj.addProperty("keyName", km.saveString());
                obj.addProperty("keyLabel", km.getTranslatedKeyMessage().getString());
                obj.addProperty("keyCode", LoadModerKeyMappings.getBoundKeyCode(km));
                obj.addProperty("defaultKeyName", km.getDefaultKey().getName());
                obj.addProperty("unbound", km.isUnbound());
                obj.addProperty("isDefault", km.isDefault());
                if (km instanceof ComboKeyMapping combo) {
                    obj.addProperty("isCombo", true);
                    obj.addProperty("shift", combo.isRequireShift());
                    obj.addProperty("ctrl", combo.isRequireCtrl());
                    obj.addProperty("alt", combo.isRequireAlt());
                } else {
                    obj.addProperty("isCombo", false);
                }
                arr.add(obj);
            }
        }
        root.add("keybinds", arr);
        return root;
    }

    public static String applyRebind(
        Minecraft client,
        String name,
        String keyName,
        boolean shift,
        boolean ctrl,
        boolean alt,
        boolean unbound,
        boolean resetDefault
    ) {
        if (client == null || client.options == null || client.options.keyMappings == null) {
            return "Minecraft options unavailable";
        }
        if (name == null || name.isBlank()) {
            return "Missing keybind name";
        }

        KeyMapping target = null;
        for (KeyMapping km : client.options.keyMappings) {
            if (km != null && name.equals(km.getName())) {
                target = km;
                break;
            }
        }
        if (target == null) {
            return "Keybind not found: " + name;
        }

        try {
            if (resetDefault) {
                if (target instanceof ComboKeyMapping combo) {
                    if (LoadModerKeyMappings.KEY_TOGGLE_OVERLAY_ID.equals(name)) {
                        combo.setKeyWithModifiers(target.getDefaultKey(), true, false, false);
                    } else if (LoadModerKeyMappings.KEY_RADIAL_WHEEL_ID.equals(name)) {
                        combo.setKeyWithModifiers(target.getDefaultKey(), false, false, true);
                    } else {
                        combo.setKeyWithModifiers(target.getDefaultKey(), false, false, false);
                    }
                } else {
                    target.setKey(target.getDefaultKey());
                }
            } else if (unbound) {
                if (target instanceof ComboKeyMapping combo) {
                    combo.setKeyWithModifiers(InputConstants.UNKNOWN, false, false, false);
                } else {
                    target.setKey(InputConstants.UNKNOWN);
                }
            } else {
                if (keyName == null || keyName.isBlank()) {
                    return "Missing target key name";
                }
                InputConstants.Key parsedKey = InputConstants.getKey(keyName);
                if (target instanceof ComboKeyMapping combo) {
                    combo.setKeyWithModifiers(parsedKey, shift, ctrl, alt);
                } else {
                    target.setKey(parsedKey);
                }
            }

            KeyMapping.resetMapping();
            client.options.save();

            LoadModerCompanionMod mod = LoadModerCompanionMod.getInstance();
            if (mod != null) {
                mod.syncKeybindsFromMinecraftControlsNow();
            }
            return null;
        } catch (Throwable ex) {
            return ex.getMessage() != null ? ex.getMessage() : "Failed to rebind key";
        }
    }

    public static void openControlsScreen(Minecraft client) {
        if (client == null || client.options == null) return;
        Screen parent = RuntimeModBridge.getCurrentScreen(client);
        if (GraphicsCompatDetector.getCached().controlling()) {
            try {
                Class<?> newScreenCls = Class.forName("com.blamejared.controlling.client.NewKeyBindsScreen");
                Object screen = newScreenCls
                    .getConstructor(Screen.class, net.minecraft.client.Options.class)
                    .newInstance(parent, client.options);
                if (screen instanceof Screen s) {
                    RuntimeModBridge.setCurrentScreen(client, s);
                    return;
                }
            } catch (Throwable ignored) {
            }
        }
        RuntimeModBridge.setCurrentScreen(client, new KeyBindsScreen(parent, client.options));
    }
}
