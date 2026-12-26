import React from 'react';
import {
  Cpu,
  Power,
  ShieldCheck,
  Sliders,
  Sparkles,
  Box,
  Radio,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';
import { CustomSelect } from './CustomSelect.js';
import type {
  CompatCapabilities,
  CompatModuleKey,
  CompatOverrideState,
  CompatSettingsConfig,
  LitematicaDefaultMode,
  OverlayBlurMode,
  OverlayIdleUnloadSec,
  OverlayRenderModePreference,
  PerformanceModeConfig,
  PowerProfileId,
  SmtcSyncMode,
} from '../../../overlay/protocol.js';

export interface PowerCompatSettingsValue {
  overlayEnabled: boolean;
  powerProfile: PowerProfileId;
  hibernateOnPlay: boolean;
  overlayIdleUnloadSec: OverlayIdleUnloadSec;
  overlayRenderMode: OverlayRenderModePreference;
  blurMode: OverlayBlurMode;
  performanceMode: PerformanceModeConfig;
  litematicaDefaultMode: LitematicaDefaultMode;
  world3dLyricsEnabled: boolean;
  smtcSyncMode: SmtcSyncMode;
  screenshotWatcherEnabled: boolean;
  compat: CompatSettingsConfig;
}

interface PowerCompatSettingsSectionProps {
  value: PowerCompatSettingsValue;
  hardwareReason?: string | null;
  compatCapabilities?: CompatCapabilities | null;
  compact?: boolean;
  onSelectPowerProfile: (profile: PowerProfileId) => void;
  onUpdatePatch: (patch: Record<string, unknown>) => void;
}

const COMPAT_MODULE_ORDER: CompatModuleKey[] = [
  'mod-menu',
  'shader-settings',
  'litematica',
  'simple-voice-chat',
  'melody',
  'xaero-sync',
  'controlling-searchables',
  'lag-finder',
  'flashback',
];

function isCompatModDetected(key: CompatModuleKey, caps: CompatCapabilities | null | undefined): boolean | null {
  if (!caps) return null;
  switch (key) {
    case 'mod-menu':
      return caps.modMenu;
    case 'shader-settings':
      return caps.iris || caps.oculus || caps.optifine;
    case 'litematica':
      return caps.litematica;
    case 'simple-voice-chat':
      return caps.simpleVoiceChat;
    case 'melody':
      return caps.melody;
    case 'xaero-sync':
      return caps.xaeroMinimap || caps.xaeroWorldMap;
    case 'controlling-searchables':
      return caps.controlling || caps.searchables;
    case 'lag-finder':
      return caps.spark;
    case 'flashback':
      return Boolean(caps.flashback);
  }
}

export const PowerCompatSettingsSection: React.FC<PowerCompatSettingsSectionProps> = ({
  value,
  hardwareReason,
  compatCapabilities,
  compact = false,
  onSelectPowerProfile,
  onUpdatePatch,
}) => {
  const { t } = useLanguage();
  const up = t.ultraLight;

  const compatModuleLabels: Record<CompatModuleKey, string> = {
    'mod-menu': up.compatModMenu,
    'shader-settings': up.compatShaders,
    litematica: up.compatLitematica,
    'simple-voice-chat': up.compatVoiceChat,
    melody: up.compatMelody,
    'xaero-sync': up.compatXaero,
    'controlling-searchables': up.compatControlling,
    'lag-finder': up.compatSpark,
    flashback: up.compatFlashback,
  };

  const lockDprChecked = (value.performanceMode.maxOsrDpr ?? 1.0) <= 1.01;
  const padClass = compact ? 'p-3 space-y-3 text-xs' : 'p-4 space-y-4 text-xs';

  return (
    <div className="space-y-3">
      <div
        className={`rounded-xl border transition-colors ${padClass} ${
          value.overlayEnabled
            ? 'bg-obsidian-surface/80 border-obsidian-border'
            : 'bg-red-500/10 border-red-500/40'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-bold text-nordic-text">
              <Power className={`w-4 h-4 shrink-0 ${value.overlayEnabled ? 'text-emerald-400' : 'text-red-400'}`} />
              <span>{up.killSwitchTitle}</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                  value.overlayEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    : 'bg-red-500/15 border-red-500/40 text-red-300'
                }`}
              >
                {value.overlayEnabled ? up.killSwitchStateOn : up.killSwitchStateOff}
              </span>
            </div>
            <p className="text-[11px] text-nordic-muted mt-1 leading-relaxed">{up.killSwitchDesc}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.overlayEnabled}
            onClick={() => onUpdatePatch({ overlayEnabled: !value.overlayEnabled })}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              value.overlayEnabled ? 'bg-emerald-primary' : 'bg-red-500/50 border border-red-400/50'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                value.overlayEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      <div
        data-tour="settings-overlay-power"
        className={`rounded-xl bg-obsidian-surface/80 border border-obsidian-border ${padClass}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-nordic-text">
            <Cpu className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{up.sectionTitle}</span>
          </div>
          {hardwareReason && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              {up.hwDetectedBadge.replace('{reason}', hardwareReason)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {([
            { id: 'eco', label: up.profileUltraLight, desc: up.profileUltraLightDesc },
            { id: 'balanced', label: up.profileBalanced, desc: up.profileBalancedDesc },
            { id: 'high-end', label: up.profileFull, desc: up.profileFullDesc },
            { id: 'custom', label: up.profileCustom, desc: up.profileCustomDesc },
          ] as const).map((p) => {
            const active = value.powerProfile === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPowerProfile(p.id)}
                className={`text-left p-2 rounded-lg border cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-tint border-emerald-primary/55 text-emerald-300'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text hover:border-emerald-primary/30'
                }`}
              >
                <div className="text-[11px] font-bold truncate">{p.label}</div>
                <div className="text-[10px] opacity-80 leading-snug mt-0.5 line-clamp-2">{p.desc}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
          <label className="flex items-start justify-between gap-3 p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border cursor-pointer">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-nordic-text">{up.hibernateTitle}</div>
              <div className="text-[10px] text-nordic-muted mt-0.5">{up.hibernateDesc}</div>
            </div>
            <input
              type="checkbox"
              checked={value.hibernateOnPlay}
              onChange={(e) => onUpdatePatch({ hibernateOnPlay: e.target.checked })}
              className="accent-emerald-500 mt-0.5 shrink-0"
            />
          </label>

          <div className="p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border space-y-1.5">
            <div className="text-[11px] font-semibold text-nordic-text">{up.idleUnloadTitle}</div>
            <div className="grid grid-cols-3 gap-1">
              {([
                { val: 0, label: up.idleUnloadOff },
                { val: 30, label: up.idleUnload30s },
                { val: 60, label: up.idleUnload60s },
              ] as const).map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => onUpdatePatch({ overlayIdleUnloadSec: opt.val })}
                  className={`py-1 px-1.5 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                    value.overlayIdleUnloadSec === opt.val
                      ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                      : 'bg-obsidian-surface border-obsidian-border text-nordic-muted hover:text-nordic-text'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="text-[10px] text-nordic-muted">{up.idleUnloadDesc}</div>
          </div>

          <div className="p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border space-y-1.5">
            <div className="text-[11px] font-semibold text-nordic-text">{up.renderModeTitle}</div>
            <CustomSelect
              value={value.overlayRenderMode}
              options={[
                { value: 'auto', label: up.renderModeAuto },
                { value: 'native', label: up.renderModeNative },
                { value: 'osr', label: up.renderModeOsr },
              ]}
              onChange={(v) => onUpdatePatch({ overlayRenderMode: v })}
              className="w-full"
            />
          </div>

          <div className="p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border space-y-1.5">
            <div className="text-[11px] font-semibold text-nordic-text flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              <span>{up.blurModeTitle}</span>
            </div>
            <CustomSelect
              value={value.blurMode}
              options={[
                { value: 'auto', label: up.blurModeAuto },
                { value: 'reduced', label: up.blurModeReduced },
                { value: 'full', label: up.blurModeFull },
              ]}
              onChange={(v) => onUpdatePatch({ blurMode: v })}
              className="w-full"
            />
          </div>
        </div>

        <div className="p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-nordic-text">
            <Sliders className="w-3.5 h-3.5 text-emerald-400" />
            <span>{up.osrQualityTitle}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
            <label className="inline-flex items-center gap-2 text-[11px] text-nordic-text cursor-pointer">
              <input
                type="checkbox"
                checked={lockDprChecked}
                onChange={(e) =>
                  onUpdatePatch({
                    performanceMode: { maxOsrDpr: e.target.checked ? 1.0 : 2.0 },
                  })
                }
                className="accent-emerald-500"
              />
              <span>{up.lockDprLabel}</span>
            </label>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-nordic-muted whitespace-nowrap">{up.osrScaleLabel}</span>
              <CustomSelect
                value={String(value.performanceMode.osrScaleFactor)}
                options={[
                  { value: '0.67', label: '0.67x (Ultra-Light)' },
                  { value: '0.75', label: '0.75x (Light)' },
                  { value: '0.85', label: '0.85x (Balanced)' },
                  { value: '1', label: '1.0x (Native)' },
                ]}
                onChange={(v) =>
                  onUpdatePatch({
                    performanceMode: { osrScaleFactor: Number(v) || 0.75 },
                  })
                }
                className="flex-1"
              />
            </div>
          </div>
        </div>

        <div className="p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-nordic-text">
            <Box className="w-3.5 h-3.5 text-emerald-400" />
            <span>{up.heavy3dTitle}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
            <div className="space-y-1">
              <span className="text-[10px] text-nordic-muted block">{up.litematicaDefaultLabel}</span>
              <CustomSelect
                value={value.litematicaDefaultMode}
                options={[
                  { value: '2d', label: up.litematicaMode2d },
                  { value: '3d', label: up.litematicaMode3d },
                  { value: 'list', label: up.litematicaModeList },
                ]}
                onChange={(v) => onUpdatePatch({ litematicaDefaultMode: v })}
                className="w-full"
              />
            </div>
            <label className="flex items-start justify-between gap-2 p-2 rounded-lg bg-obsidian-surface/80 border border-obsidian-border cursor-pointer">
              <div>
                <div className="text-[11px] font-semibold text-nordic-text">{up.world3dLyricsTitle}</div>
                <div className="text-[10px] text-nordic-muted">{up.world3dLyricsDesc}</div>
              </div>
              <input
                type="checkbox"
                checked={value.world3dLyricsEnabled}
                onChange={(e) => onUpdatePatch({ world3dLyricsEnabled: e.target.checked })}
                className="accent-emerald-500 mt-0.5 shrink-0"
              />
            </label>
          </div>
        </div>
      </div>

      <div
        data-tour="settings-overlay-custom-compat"
        className={`rounded-xl bg-obsidian-surface/80 border border-obsidian-border ${padClass}`}
      >
        <div className="flex items-center gap-2 font-bold text-nordic-text">
          <Radio className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{up.bgAndCompatTitle}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div className="p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border space-y-1.5">
            <div className="text-[11px] font-semibold text-nordic-text">{up.smtcModeTitle}</div>
            <CustomSelect
              value={value.smtcSyncMode}
              options={[
                { value: 'persistent', label: up.smtcModePersistent },
                { value: 'on-demand', label: up.smtcModeOnDemand },
                { value: 'off', label: up.smtcModeOff },
              ]}
              onChange={(v) => onUpdatePatch({ smtcSyncMode: v })}
              className="w-full"
            />
            <div className="text-[10px] text-nordic-muted">{up.smtcModeDesc}</div>
          </div>

          <label className="flex items-start justify-between gap-3 p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border cursor-pointer">
            <div>
              <div className="text-[11px] font-semibold text-nordic-text">{up.screenshotWatcherTitle}</div>
              <div className="text-[10px] text-nordic-muted mt-0.5">{up.screenshotWatcherDesc}</div>
            </div>
            <input
              type="checkbox"
              checked={value.screenshotWatcherEnabled}
              onChange={(e) => onUpdatePatch({ screenshotWatcherEnabled: e.target.checked })}
              className="accent-emerald-500 mt-0.5 shrink-0"
            />
          </label>
        </div>

        <div className="p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-nordic-text">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>{up.compatSectionTitle}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="flex items-start justify-between gap-2 p-2 rounded-lg bg-obsidian-surface/75 border border-obsidian-border cursor-pointer">
              <div>
                <div className="text-[11px] font-semibold text-nordic-text">{up.autoDisableCompatTitle}</div>
                <div className="text-[10px] text-nordic-muted">{up.autoDisableCompatDesc}</div>
              </div>
              <input
                type="checkbox"
                checked={value.compat.autoDisableMissingCompat}
                onChange={(e) =>
                  onUpdatePatch({
                    compat: { autoDisableMissingCompat: e.target.checked },
                  })
                }
                className="accent-emerald-500 mt-0.5 shrink-0"
              />
            </label>

            <label className="flex items-start justify-between gap-2 p-2 rounded-lg bg-obsidian-surface/75 border border-obsidian-border cursor-pointer">
              <div>
                <div className="text-[11px] font-semibold text-nordic-text">{up.showInactiveMenuTitle}</div>
                <div className="text-[10px] text-nordic-muted">{up.showInactiveMenuDesc}</div>
              </div>
              <input
                type="checkbox"
                checked={value.compat.showInactiveCompatModules}
                onChange={(e) =>
                  onUpdatePatch({
                    compat: { showInactiveCompatModules: e.target.checked },
                  })
                }
                className="accent-emerald-500 mt-0.5 shrink-0"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
            {COMPAT_MODULE_ORDER.map((modKey) => {
              const detected = isCompatModDetected(modKey, compatCapabilities);
              const override: CompatOverrideState = value.compat.moduleOverrides?.[modKey] ?? 'auto';
              return (
                <div
                  key={modKey}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-obsidian-surface/60 border border-obsidian-border/80"
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    {detected === true ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : detected === false ? (
                      <XCircle className="w-3.5 h-3.5 text-nordic-muted/70 shrink-0" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-nordic-muted/50 shrink-0" />
                    )}
                    <span className="text-[11px] text-nordic-text truncate">
                      {compatModuleLabels[modKey]}
                    </span>
                  </div>
                  <div className="w-28 shrink-0">
                    <CustomSelect
                      value={override}
                      options={[
                        { value: 'auto', label: up.overrideAuto },
                        { value: 'enabled', label: up.overrideEnabled },
                        { value: 'disabled', label: up.overrideDisabled },
                      ]}
                      onChange={(v) =>
                        onUpdatePatch({
                          compat: {
                            moduleOverrides: { [modKey]: v as CompatOverrideState },
                          },
                        })
                      }
                      className="w-full"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
