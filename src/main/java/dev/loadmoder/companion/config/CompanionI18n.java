package dev.loadmoder.companion.config;

import net.minecraft.client.Minecraft;

import java.util.Locale;

/**
 * Lightweight bilingual helper matching Minecraft's active language setting.
 * Defaults to English for all non-Indonesian locales (and headless tests).
 */
public final class CompanionI18n {
    private CompanionI18n() {}

    public static boolean isIndonesianCode(String langCode) {
        return langCode != null && langCode.trim().toLowerCase(Locale.ROOT).startsWith("id");
    }

    public static boolean isIndonesian() {
        try {
            Minecraft mc = Minecraft.getInstance();
            if (mc != null && mc.options != null) {
                return isIndonesianCode(mc.options.languageCode);
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    public static String tr(String en, String id) {
        return isIndonesian() ? id : en;
    }
}
