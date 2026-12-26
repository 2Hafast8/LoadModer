import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pruneDuplicateCompanionJars } from '../../src/desktop/main/companionModService.js';
import {
  applyPowerProfilePreset,
  DEFAULT_DESKTOP_SETTINGS,
  normalizeDesktopSettings,
} from '../../src/desktop/main/desktopSettings.js';
import { getPowerProfilePreset } from '../../src/desktop/main/hardwareProfile.js';
import { pruneStaleRelaunchArgFiles } from '../../src/desktop/overlay/relaunchManager.js';
import { resolveEffectiveOverlayRenderMode } from '../../src/desktop/overlay/service.js';
import {
  buildPersistentSmtcWatcherCSharpSource,
  buildPersistentSmtcWatcherScript,
  computeSmtcRestartBackoffMs,
  parseSmtcJsonOutput,
  SMTC_RESTART_BACKOFF_MS,
} from '../../src/desktop/overlay/windowsSmtcService.js';
import {
  getVisibleHubSubModules,
  isHubVisibleInRail,
  isRadialActionAvailable,
  resolveCompatFeatureAvailability,
  resolveSubModuleAvailability,
} from '../../src/desktop/renderer/src/overlay/compatResolver.js';
import type { CompatCapabilities, CompatSettingsConfig } from '../../src/desktop/overlay/protocol.js';
import { getHelpGuideBundle } from '../../src/desktop/renderer/src/views/helpGuideContent.js';

const NO_COMPAT_MODS: CompatCapabilities = {
  modMenu: false,
  iris: false,
  oculus: false,
  optifine: false,
  litematica: false,
  simpleVoiceChat: false,
  melody: false,
  xaeroMinimap: false,
  xaeroWorldMap: false,
  controlling: false,
  searchables: false,
  spark: false,
};

describe('Ultra-Light Optimization, True Kill Switch & Auto-Compat', () => {
  it('migrates legacy DesktopSettings cleanly with safe defaults', () => {
    const legacy = normalizeDesktopSettings({
      minimizeToTray: true,
      preferNativeOverlay: false,
      powerProfile: 'eco',
      performanceMode: { mode: 'on', reduceBlur: true, osrScaleFactor: 0.75, autoFpsThreshold: 45 },
    });

    expect(legacy.overlayEnabled).toBe(true);
    expect(legacy.world3dLyricsEnabled).toBe(false);
    expect(legacy.overlayRenderMode).toBe('osr');
    expect(legacy.preferNativeOverlay).toBe(false);
    expect(legacy.blurMode).toBe('reduced');
    expect(legacy.compat.autoDisableMissingCompat).toBe(true);
    expect(legacy.compat.showInactiveCompatModules).toBe(false);
  });

  it('applies Ultra-Light (eco), Balanced, Full, and preserves Custom power profiles', () => {
    const ecoPreset = getPowerProfilePreset('eco');
    expect(ecoPreset.overlayIdleUnloadSec).toBe(30);
    expect(ecoPreset.blurMode).toBe('reduced');
    expect(ecoPreset.smtcSyncMode).toBe('on-demand');
    expect(ecoPreset.litematicaDefaultMode).toBe('2d');
    expect(ecoPreset.world3dLyricsEnabled).toBe(false);
    expect(ecoPreset.performanceMode.maxOsrDpr).toBe(1.0);

    const ecoApplied = applyPowerProfilePreset(DEFAULT_DESKTOP_SETTINGS, 'eco', 'manual');
    expect(ecoApplied.powerProfile).toBe('eco');
    expect(ecoApplied.overlayIdleUnloadSec).toBe(30);
    expect(ecoApplied.smtcSyncMode).toBe('on-demand');

    const customPreserved = applyPowerProfilePreset(ecoApplied, 'custom', 'manual');
    expect(customPreserved.powerProfile).toBe('custom');
    expect(customPreserved.overlayIdleUnloadSec).toBe(30);
  });

  it('resolves Auto / Force Native / Force OSR overlay render modes accurately', () => {
    expect(
      resolveEffectiveOverlayRenderMode({
        preferNativeOverlay: true,
        overlayRenderMode: 'auto',
        fullscreen: false,
        cleanCaptureActive: false,
      })
    ).toBe('native');
    expect(
      resolveEffectiveOverlayRenderMode({
        preferNativeOverlay: true,
        overlayRenderMode: 'auto',
        fullscreen: true,
        cleanCaptureActive: false,
      })
    ).toBe('osr');
    expect(
      resolveEffectiveOverlayRenderMode({
        preferNativeOverlay: true,
        overlayRenderMode: 'native',
        fullscreen: true,
        cleanCaptureActive: false,
      })
    ).toBe('native');
    expect(
      resolveEffectiveOverlayRenderMode({
        preferNativeOverlay: true,
        overlayRenderMode: 'osr',
        fullscreen: false,
        cleanCaptureActive: false,
      })
    ).toBe('osr');
    expect(
      resolveEffectiveOverlayRenderMode({
        preferNativeOverlay: false,
        overlayRenderMode: 'osr',
        fullscreen: true,
        cleanCaptureActive: true,
      })
    ).toBe('native');
  });

  it('builds a zero-CPU C# WinRT SMTC helper using TypedEventHandler and exponential backoff circuit breaker', () => {
    const src = buildPersistentSmtcWatcherCSharpSource();
    expect(buildPersistentSmtcWatcherScript()).toBe(src);
    expect(src).toContain('AutoResetEvent(false)');
    expect(src).toContain('Wake.WaitOne()');
    expect(src).toContain('TypedEventHandler');
    expect(src).toContain('CurrentSessionChanged');
    expect(src).toContain('MediaPropertiesChanged');
    expect(src).toContain('PlaybackInfoChanged');
    expect(src).toContain('TimelinePropertiesChanged');
    expect(src).not.toContain('Register-ObjectEvent');

    const now = 1_000_000;
    expect(computeSmtcRestartBackoffMs([now - 1000], now).nextDelayMs).toBe(SMTC_RESTART_BACKOFF_MS[0]);
    expect(computeSmtcRestartBackoffMs([now - 5000, now - 1000], now).nextDelayMs).toBe(SMTC_RESTART_BACKOFF_MS[1]);
    expect(computeSmtcRestartBackoffMs([now - 10_000, now - 5000, now - 1000], now).nextDelayMs).toBeNull();
    // Stale failures outside the window do not trip the circuit breaker
    expect(computeSmtcRestartBackoffMs([now - 200_000, now - 150_000, now - 1000], now).nextDelayMs).toBe(
      SMTC_RESTART_BACKOFF_MS[0]
    );

    const parsed = parseSmtcJsonOutput(
      JSON.stringify({
        hasSession: true,
        title: 'Sweden',
        artist: 'C418',
        status: 'Playing',
        positionMs: 12000,
        durationMs: 215000,
        lastUpdatedMs: 1700000000000,
      })
    );
    expect(parsed.hasSession).toBe(true);
    expect(parsed.playbackStatus).toBe('playing');
    expect(parsed.positionMs).toBe(12000);
  });

  it('prunes older duplicate companion JARs and stale relaunch-args files safely', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'lm-fps-fix-'));
    try {
      const oldJar = path.join(tmpDir, 'loadmoder-companion-0.1.0-fabric+mc26.3.jar');
      const newJar = path.join(tmpDir, 'loadmoder-companion-2.0.0-fabric+mc26.3.jar');
      await writeFile(oldJar, 'old');
      await writeFile(newJar, 'new');

      const removed = await pruneDuplicateCompanionJars(tmpDir);
      expect(removed).toEqual(['loadmoder-companion-0.1.0-fabric+mc26.3.jar']);
      expect(existsSync(oldJar)).toBe(false);
      expect(existsSync(newJar)).toBe(true);

      const oldArg = path.join(tmpDir, 'relaunch-args-1234.txt');
      const freshArg = path.join(tmpDir, 'relaunch-args-5678.txt');
      await writeFile(oldArg, '-Xmx4G');
      await writeFile(freshArg, '-Xmx4G');
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      await utimes(oldArg, twoHoursAgo, twoHoursAgo);

      const pruned = await pruneStaleRelaunchArgFiles(tmpDir, 60 * 60 * 1000);
      expect(pruned).toBe(1);
      expect(existsSync(oldArg)).toBe(false);
      expect(existsSync(freshArg)).toBe(true);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('hides missing compat modules by default, shows locked when enabled, and honors manual overrides', () => {
    const hiddenCfg: CompatSettingsConfig = {
      autoDisableMissingCompat: true,
      showInactiveCompatModules: false,
      moduleOverrides: {},
    };

    const litematicaHidden = resolveSubModuleAvailability('litematica', NO_COMPAT_MODS, hiddenCfg);
    expect(litematicaHidden.active).toBe(false);
    expect(litematicaHidden.visibleInUi).toBe(false);
    expect(litematicaHidden.reason).toBe('missing-mod');

    expect(isRadialActionAvailable('mute-svc', NO_COMPAT_MODS, hiddenCfg)).toBe(false);
    expect(isRadialActionAvailable('reload-shaders', NO_COMPAT_MODS, hiddenCfg)).toBe(false);
    expect(isRadialActionAvailable('screenshot', NO_COMPAT_MODS, hiddenCfg)).toBe(true);

    // Non-compat modules in hub-game (resource-packs, keybind-conflicts) remain visible
    const visibleGameSubs = getVisibleHubSubModules('hub-game', NO_COMPAT_MODS, hiddenCfg);
    expect(visibleGameSubs).toEqual(['resource-packs', 'keybind-conflicts']);
    expect(isHubVisibleInRail('hub-game', NO_COMPAT_MODS, hiddenCfg)).toBe(true);

    // Enabling showInactiveCompatModules makes locked modules visible without activating them
    const showLockedCfg: CompatSettingsConfig = {
      autoDisableMissingCompat: true,
      showInactiveCompatModules: true,
      moduleOverrides: {},
    };
    const litematicaLocked = resolveSubModuleAvailability('litematica', NO_COMPAT_MODS, showLockedCfg);
    expect(litematicaLocked.active).toBe(false);
    expect(litematicaLocked.visibleInUi).toBe(true);
    expect(litematicaLocked.missingModNames).toContain('Litematica');

    // Manual override ON forces active; Manual override OFF forces disabled even if mod installed
    const overrideCfg: CompatSettingsConfig = {
      autoDisableMissingCompat: true,
      showInactiveCompatModules: true,
      moduleOverrides: {
        litematica: 'enabled',
        'shader-settings': 'disabled',
      },
    };
    expect(resolveSubModuleAvailability('litematica', NO_COMPAT_MODS, overrideCfg).active).toBe(true);
    const shaderManualOff = resolveSubModuleAvailability(
      'shader-settings',
      { ...NO_COMPAT_MODS, iris: true },
      overrideCfg
    );
    expect(shaderManualOff.active).toBe(false);
    expect(shaderManualOff.reason).toBe('manual-disabled');

    // Installing mod automatically activates module in Auto mode
    expect(
      resolveCompatFeatureAvailability('xaero-sync', { ...NO_COMPAT_MODS, xaeroMinimap: true }, hiddenCfg)
        .active
    ).toBe(true);
  });

  it('provides complete bilingual Help & Custom Performance tuning content (ID & EN)', () => {
    for (const lang of ['id', 'en'] as const) {
      const bundle = getHelpGuideBundle(lang);
      expect(bundle.powerMatrix).toHaveLength(4);
      expect(bundle.customRecipes).toHaveLength(5);
      expect(bundle.controlDictionary).toHaveLength(12);
      expect(bundle.companionConfigTips).toHaveLength(5);
      expect(bundle.overlaySystems).toHaveLength(8);
      expect(bundle.faqs).toHaveLength(14);

      for (const profile of bundle.powerMatrix) {
        expect(profile.label.trim().length).toBeGreaterThan(0);
        expect(profile.whenToUse.trim().length).toBeGreaterThan(0);
      }
      for (const recipe of bundle.customRecipes) {
        expect(recipe.settings.length).toBeGreaterThanOrEqual(2);
        expect(recipe.summary.trim().length).toBeGreaterThan(0);
      }
      for (const ctrl of bundle.controlDictionary) {
        expect(ctrl.impacts.length).toBeGreaterThan(0);
        expect(ctrl.recommendation.trim().length).toBeGreaterThan(0);
      }
      for (const sys of bundle.overlaySystems) {
        expect(sys.details.length).toBeGreaterThanOrEqual(3);
      }
      for (const faq of bundle.faqs) {
        expect(faq.title.trim().length).toBeGreaterThan(0);
        expect(faq.solution.trim().length).toBeGreaterThan(0);
        expect(faq.tags.length).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
