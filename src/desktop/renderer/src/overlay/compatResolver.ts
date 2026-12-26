import type {
  CompatCapabilities,
  CompatModuleKey,
  CompatOverrideState,
  CompatSettingsConfig,
  RadialActionId,
} from '../../../overlay/protocol.js';
import type { HubPanelId } from './layoutEngine.js';
import { OVERLAY_HUBS, type OverlaySubModuleId } from './moduleRegistry.js';

export type ModuleAvailabilityReason = 'active' | 'missing-mod' | 'manual-disabled';

export interface CompatFeatureRule {
  key: CompatModuleKey;
  missingModNames: string[];
  suggestedSearchQuery: string;
  checkInstalled: (caps: CompatCapabilities) => boolean;
}

export const COMPAT_FEATURE_RULES: Record<CompatModuleKey, CompatFeatureRule> = {
  'mod-menu': {
    key: 'mod-menu',
    missingModNames: ['Mod Menu'],
    suggestedSearchQuery: 'Mod Menu',
    checkInstalled: (c) => Boolean(c.modMenu),
  },
  'shader-settings': {
    key: 'shader-settings',
    missingModNames: ['Iris', 'Oculus', 'OptiFine'],
    suggestedSearchQuery: 'Iris Shaders',
    checkInstalled: (c) => Boolean(c.iris || c.oculus || c.optifine),
  },
  litematica: {
    key: 'litematica',
    missingModNames: ['Litematica'],
    suggestedSearchQuery: 'Litematica',
    checkInstalled: (c) => Boolean(c.litematica),
  },
  'simple-voice-chat': {
    key: 'simple-voice-chat',
    missingModNames: ['Simple Voice Chat'],
    suggestedSearchQuery: 'Simple Voice Chat',
    checkInstalled: (c) => Boolean(c.simpleVoiceChat),
  },
  melody: {
    key: 'melody',
    missingModNames: ['Melody'],
    suggestedSearchQuery: 'Melody',
    checkInstalled: (c) => Boolean(c.melody),
  },
  'xaero-sync': {
    key: 'xaero-sync',
    missingModNames: ["Xaero's Minimap", "Xaero's World Map"],
    suggestedSearchQuery: 'Xaero',
    checkInstalled: (c) => Boolean(c.xaeroMinimap || c.xaeroWorldMap),
  },
  'controlling-searchables': {
    key: 'controlling-searchables',
    missingModNames: ['Controlling', 'Searchables'],
    suggestedSearchQuery: 'Controlling',
    checkInstalled: (c) => Boolean(c.controlling || c.searchables),
  },
  'lag-finder': {
    key: 'lag-finder',
    missingModNames: ['spark'],
    suggestedSearchQuery: 'spark',
    checkInstalled: (c) => Boolean(c.spark),
  },
  flashback: {
    key: 'flashback',
    missingModNames: ['Flashback'],
    suggestedSearchQuery: 'Flashback',
    checkInstalled: (c) => Boolean(c.flashback),
  },
};

export const SUB_MODULE_COMPAT_KEY: Partial<Record<OverlaySubModuleId, CompatModuleKey>> = {
  'mod-menu': 'mod-menu',
  'shader-settings': 'shader-settings',
  litematica: 'litematica',
  'simple-voice-chat': 'simple-voice-chat',
  'lag-finder': 'lag-finder',
};

export const RADIAL_ACTION_COMPAT_KEY: Partial<Record<RadialActionId, CompatModuleKey>> = {
  'mute-svc': 'simple-voice-chat',
  'reload-shaders': 'shader-settings',
};

export interface ModuleAvailabilityResult {
  active: boolean;
  visibleInUi: boolean;
  reason: ModuleAvailabilityReason;
  compatKey?: CompatModuleKey;
  missingModNames: string[];
  suggestedSearchQuery?: string;
}

const DEFAULT_COMPAT: CompatSettingsConfig = {
  autoDisableMissingCompat: true,
  showInactiveCompatModules: false,
  moduleOverrides: {},
};

export function resolveCompatFeatureAvailability(
  compatKey: CompatModuleKey,
  capabilities: CompatCapabilities | null | undefined,
  compatSettings?: CompatSettingsConfig | null,
): ModuleAvailabilityResult {
  const cfg = compatSettings ?? DEFAULT_COMPAT;
  const rule = COMPAT_FEATURE_RULES[compatKey];
  const override: CompatOverrideState = cfg.moduleOverrides?.[compatKey] ?? 'auto';

  if (override === 'disabled') {
    return {
      active: false,
      visibleInUi: Boolean(cfg.showInactiveCompatModules),
      reason: 'manual-disabled',
      compatKey,
      missingModNames: rule.missingModNames,
      suggestedSearchQuery: rule.suggestedSearchQuery,
    };
  }

  if (override === 'enabled') {
    return {
      active: true,
      visibleInUi: true,
      reason: 'active',
      compatKey,
      missingModNames: [],
      suggestedSearchQuery: rule.suggestedSearchQuery,
    };
  }

  // Auto mode: disable when Companion Mod reported capabilities and required mod is absent
  if (cfg.autoDisableMissingCompat && capabilities && !rule.checkInstalled(capabilities)) {
    return {
      active: false,
      visibleInUi: Boolean(cfg.showInactiveCompatModules),
      reason: 'missing-mod',
      compatKey,
      missingModNames: rule.missingModNames,
      suggestedSearchQuery: rule.suggestedSearchQuery,
    };
  }

  return {
    active: true,
    visibleInUi: true,
    reason: 'active',
    compatKey,
    missingModNames: [],
    suggestedSearchQuery: rule.suggestedSearchQuery,
  };
}

export function resolveSubModuleAvailability(
  subModuleId: OverlaySubModuleId,
  capabilities: CompatCapabilities | null | undefined,
  compatSettings?: CompatSettingsConfig | null,
): ModuleAvailabilityResult {
  const compatKey = SUB_MODULE_COMPAT_KEY[subModuleId];
  if (!compatKey) {
    return {
      active: true,
      visibleInUi: true,
      reason: 'active',
      missingModNames: [],
    };
  }
  return resolveCompatFeatureAvailability(compatKey, capabilities, compatSettings);
}

export function getVisibleHubSubModules(
  hubId: HubPanelId,
  capabilities: CompatCapabilities | null | undefined,
  compatSettings?: CompatSettingsConfig | null,
): OverlaySubModuleId[] {
  const hub = OVERLAY_HUBS[hubId];
  return hub.subModules.filter(
    (subId) => resolveSubModuleAvailability(subId, capabilities, compatSettings).visibleInUi,
  );
}

export function isHubVisibleInRail(
  hubId: HubPanelId,
  capabilities: CompatCapabilities | null | undefined,
  compatSettings?: CompatSettingsConfig | null,
): boolean {
  return getVisibleHubSubModules(hubId, capabilities, compatSettings).length > 0;
}

export function isRadialActionAvailable(
  actionId: RadialActionId,
  capabilities: CompatCapabilities | null | undefined,
  compatSettings?: CompatSettingsConfig | null,
): boolean {
  const compatKey = RADIAL_ACTION_COMPAT_KEY[actionId];
  if (!compatKey) return true;
  return resolveCompatFeatureAvailability(compatKey, capabilities, compatSettings).active;
}

export function isFlashbackModeActive(
  capabilities: CompatCapabilities | null | undefined,
  compatSettings?: CompatSettingsConfig | null,
): boolean {
  return (
    Boolean(capabilities?.flashback) &&
    compatSettings?.moduleOverrides?.flashback !== 'disabled'
  );
}
