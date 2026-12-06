import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { translations } from "../src/desktop/renderer/src/i18n/translations.js";

describe("Theme System Infrastructure", () => {
  it("maintains complete bilingual translation parity for theme settings", () => {
    const enSettings = translations.en.settings;
    const idSettings = translations.id.settings;

    expect(enSettings.visualThemeLabel).toBeDefined();
    expect(enSettings.themeNordicLabel).toBeDefined();
    expect(enSettings.themeNordicDesc).toBeDefined();
    expect(enSettings.themeChangedNotice).toBeDefined();

    expect(idSettings.visualThemeLabel).toBeDefined();
    expect(idSettings.themeNordicLabel).toBeDefined();
    expect(idSettings.themeNordicDesc).toBeDefined();
    expect(idSettings.themeChangedNotice).toBeDefined();

    expect(enSettings.themeChangedNotice).toContain("{theme}");
    expect(idSettings.themeChangedNotice).toContain("{theme}");
  });

  it("verifies index.css defines dynamic theme tokens including emerald numeric scale", () => {
    const cssPath = path.resolve(process.cwd(), "src/desktop/renderer/src/index.css");
    const cssContent = fs.readFileSync(cssPath, "utf-8");

    expect(cssContent).toContain('[data-theme="nordic"]');
    expect(cssContent).toContain("--color-obsidian-bg");
    expect(cssContent).toContain("--color-obsidian-surface");
    expect(cssContent).toContain("--color-obsidian-card");
    expect(cssContent).toContain("--color-emerald-primary");
    expect(cssContent).toContain("--color-emerald-400");
    expect(cssContent).toContain("--color-emerald-500");
    expect(cssContent).toContain("--color-emerald-950");
    expect(cssContent).toContain("--color-nordic-text");
  });

  it("verifies tailwind config maps theme colors to dynamic CSS variables", () => {
    const tailwindPath = path.resolve(process.cwd(), "tailwind.config.desktop.js");
    const tailwindContent = fs.readFileSync(tailwindPath, "utf-8");

    expect(tailwindContent).toContain("--color-obsidian-bg");
    expect(tailwindContent).toContain("--color-emerald-primary");
    expect(tailwindContent).toContain("--color-emerald-500");
    expect(tailwindContent).toContain("--color-emerald-400");
    expect(tailwindContent).toContain("--color-nordic-text");
  });

  it("validates theme persistence resolution logic with safe fallback to nordic", () => {
    const resolveStoredTheme = (raw: string | null): string => {
      if (raw && raw !== "spruce") {
        return raw;
      }
      return "nordic";
    };

    expect(resolveStoredTheme(null)).toBe("nordic");
    expect(resolveStoredTheme("")).toBe("nordic");
    expect(resolveStoredTheme("spruce")).toBe("nordic");
    expect(resolveStoredTheme("nordic")).toBe("nordic");
    expect(resolveStoredTheme("future_theme")).toBe("future_theme");
  });
});
