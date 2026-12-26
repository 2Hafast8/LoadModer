import { describe, it, expect } from 'vitest';
import { translations } from '../src/desktop/renderer/src/i18n/translations.js';

describe('Desktop i18n bilingual support', () => {
  it('should have complete dictionary parity between en and id', () => {
    const enSections = Object.keys(translations.en) as Array<keyof typeof translations.en>;
    const idSections = Object.keys(translations.id) as Array<keyof typeof translations.id>;

    expect(idSections.sort()).toEqual(enSections.sort());

    for (const section of enSections) {
      const enKeys = Object.keys(translations.en[section]).sort();
      const idKeys = Object.keys(translations.id[section]).sort();

      expect(idKeys).toEqual(enKeys);

      for (const key of enKeys) {
        const enVal = (translations.en[section] as any)[key];
        const idVal = (translations.id[section] as any)[key];

        expect(typeof enVal).toBe('string');
        expect(typeof idVal).toBe('string');
        expect(enVal.trim().length).toBeGreaterThan(0);
        expect(idVal.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('should have proper english defaults for critical labels', () => {
    expect(translations.en.topbar.mods).toBe('Mods');
    expect(translations.en.topbar.explore).toBe('Explore');
    expect(translations.en.topbar.instances).toBe('Instances');
    expect(translations.en.topbar.diagnostics).toBe('Diagnostics');
    expect(translations.en.common.install).toBe('Install');
    expect(translations.en.common.active).toBe('Active');
  });

  it('should have proper indonesian translations for critical labels', () => {
    expect(translations.id.topbar.mods).toBe('Mod');
    expect(translations.id.topbar.explore).toBe('Jelajahi');
    expect(translations.id.topbar.instances).toBe('Instance');
    expect(translations.id.topbar.diagnostics).toBe('Diagnostik');
    expect(translations.id.common.install).toBe('Pasang');
    expect(translations.id.common.active).toBe('Aktif');
  });

  it('should maintain matching template placeholders and bilingual coverage for overlay, tray, companion, and relaunch queue', () => {
    const extractPlaceholders = (str: string) =>
      Array.from(new Set(str.match(/\{[a-zA-Z0-9_]+\}/g) ?? [])).sort();

    const enSections = Object.keys(translations.en) as Array<keyof typeof translations.en>;
    expect(enSections).toEqual(
      expect.arrayContaining([
        'overlay',
        'tray',
        'companionOnboarding',
        'settingsOverlay',
        'helpOverlay',
        'overlayTour',
        'relaunchQueue',
        'uiExtras',
        'overlayHubs',
        'overlayMedia',
        'overlayPerf',
        'overlayRadial',
        'overlayStream',
      ])
    );

    for (const section of enSections) {
      const enObj = translations.en[section] as Record<string, string>;
      const idObj = translations.id[section] as Record<string, string>;
      for (const key of Object.keys(enObj)) {
        expect(extractPlaceholders(idObj[key]), `${section}.${key}`).toEqual(
          extractPlaceholders(enObj[key])
        );
      }
    }

    expect(translations.en.tray.openApp).toBe('Open LoadModer');
    expect(translations.id.tray.openApp).toBe('Buka LoadModer');
    expect(translations.en.overlay.hudPinOffBtn).toBe('Pin HUD');
    expect(translations.id.overlay.hudPinActiveBtn).toBe('Tersemat');
    expect(translations.en.overlayTour.step10Title).toContain('10.');
    expect(translations.id.overlayTour.step10Title).toContain('10.');
    expect(translations.en.helpOverlay.quickStep5Title).toContain('5.');
    expect(translations.id.helpOverlay.quickStep5Title).toContain('5.');
  });
});
