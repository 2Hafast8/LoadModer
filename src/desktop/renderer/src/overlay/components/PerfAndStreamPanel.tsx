import React from 'react';
import { Gauge, ShieldAlert, Compass, Tv } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import { CustomSelect } from '../../components/CustomSelect.js';
import {
  PowerCompatSettingsSection,
  type PowerCompatSettingsValue,
} from '../../components/PowerCompatSettingsSection.js';
import { RealtimeSlider } from './RealtimeSlider.js';
import type {
  CompatCapabilities,
  OverlayRenderMode,
  PerformanceModeConfig,
  PowerProfileId,
  PrivacyGuardConfig,
  RadialActionId,
  RadialWheelConfig,
} from '../../../../overlay/protocol.js';

interface PerfAndStreamPanelProps {
  osrFpsState: 'stopped' | 'idle' | 'active';
  renderMode?: OverlayRenderMode;
  powerProfile?: PowerProfileId;
  performanceMode: PerformanceModeConfig;
  performanceModeActive: boolean;
  privacyGuard: PrivacyGuardConfig;
  radialWheel: RadialWheelConfig;
  powerCompatValue?: PowerCompatSettingsValue;
  hardwareReason?: string | null;
  compatCapabilities?: CompatCapabilities | null;
  onSelectPowerProfile?: (profile: PowerProfileId) => void;
  onUpdatePowerCompatPatch?: (patch: Record<string, unknown>) => void;
  onUpdatePerformanceMode: (patch: Partial<PerformanceModeConfig>) => void;
  onUpdatePrivacyGuard: (patch: Partial<PrivacyGuardConfig>) => void;
  onUpdateRadialWheel: (next: RadialWheelConfig) => void;
}

export const PerfAndStreamPanel: React.FC<PerfAndStreamPanelProps> = ({
  osrFpsState,
  renderMode = 'native',
  powerProfile = 'balanced',
  performanceMode,
  performanceModeActive,
  privacyGuard,
  radialWheel,
  powerCompatValue,
  hardwareReason,
  compatCapabilities,
  onSelectPowerProfile,
  onUpdatePowerCompatPatch,
  onUpdatePerformanceMode,
  onUpdatePrivacyGuard,
  onUpdateRadialWheel,
}) => {
  const { t } = useLanguage();
  const op = t.overlayPerf;
  const or = t.overlayRadial;

  const radialActionOptions: Array<{ value: RadialActionId; label: string }> = [
    { value: 'record-toggle', label: or.actRecordToggle },
    { value: 'save-replay', label: or.actSaveReplay },
    { value: 'screenshot', label: or.actScreenshot },
    { value: 'privacy-toggle', label: or.actPrivacyToggle },
    { value: 'mute-svc', label: or.actMuteSvc },
    { value: 'reload-shaders', label: or.actReloadShaders },
    { value: 'open-apps', label: or.actOpenApps },
    { value: 'perf-toggle', label: or.actPerfToggle },
    { value: 'open-mods', label: or.actOpenMods },
    { value: 'open-media', label: or.actOpenMedia },
  ];

  const osrLabel =
    osrFpsState === 'active'
      ? op.osrStateActive
      : osrFpsState === 'idle'
      ? op.osrStateIdle
      : op.osrStateStopped;

  return (
    <div className="h-full overflow-y-auto p-3.5 space-y-3.5 text-xs">
      {powerCompatValue && onSelectPowerProfile && onUpdatePowerCompatPatch && (
        <PowerCompatSettingsSection
          value={powerCompatValue}
          hardwareReason={hardwareReason}
          compatCapabilities={compatCapabilities}
          compact
          onSelectPowerProfile={onSelectPowerProfile}
          onUpdatePatch={onUpdatePowerCompatPatch}
        />
      )}

      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="font-bold text-nordic-text">{op.zeroLagTitle}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
              {renderMode === 'native' ? op.renderModeNativeBadge : op.renderModeOsrBadge}
            </span>
            {renderMode === 'osr' && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-obsidian-card border border-obsidian-border text-nordic-muted">
                {op.osrStateLabel}: {osrLabel}
              </span>
            )}
          </div>
        </div>

        {!powerCompatValue && onSelectPowerProfile && (
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-nordic-text block">{op.powerProfileLabel}</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(['eco', 'balanced', 'high-end'] as const).map((prof) => (
                <button
                  key={prof}
                  type="button"
                  onClick={() => onSelectPowerProfile(prof)}
                  className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    powerProfile === prof
                      ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                      : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                  }`}
                >
                  {prof === 'eco'
                    ? op.powerProfileEco
                    : prof === 'balanced'
                    ? op.powerProfileBalanced
                    : op.powerProfileHighEnd}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-nordic-text">{op.perfModeLabel}</span>
            {performanceModeActive && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300">
                {op.perfActiveBadge}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(['off', 'auto', 'on'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdatePerformanceMode({ mode })}
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                  performanceMode.mode === mode
                    ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {mode === 'off' ? op.perfModeOff : mode === 'auto' ? op.perfModeAuto : op.perfModeOn}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5 pt-1">
            <div>
              <label className="text-[10px] text-nordic-muted block mb-1">
                {op.perfThresholdLabel} ({performanceMode.autoFpsThreshold} FPS)
              </label>
              <RealtimeSlider
                min={20}
                max={90}
                step={5}
                value={performanceMode.autoFpsThreshold}
                onChange={(val) => onUpdatePerformanceMode({ autoFpsThreshold: val })}
                ariaLabel={op.perfThresholdLabel}
                className="w-full"
              />
            </div>

            {!powerCompatValue && (
              <div>
                <label className="text-[10px] text-nordic-muted block mb-1">{op.perfScaleLabel}</label>
                <CustomSelect
                  value={String(performanceMode.osrScaleFactor)}
                  options={[
                    { value: '0.67', label: '0.67x (Ultra-Light)' },
                    { value: '0.75', label: '0.75x (Light)' },
                    { value: '0.85', label: '0.85x (Balanced)' },
                    { value: '1', label: '1.0x (Native)' },
                  ]}
                  onChange={(v) => onUpdatePerformanceMode({ osrScaleFactor: Number(v) || 0.75 })}
                  className="w-full"
                />
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] text-nordic-text cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={performanceMode.reduceBlur}
              onChange={(e) => onUpdatePerformanceMode({ reduceBlur: e.target.checked })}
              className="accent-emerald-500"
            />
            <span>{op.perfReduceBlurLabel}</span>
          </label>
        </div>
      </section>

      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-2.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <h3 className="font-bold text-nordic-text">{op.privacyTitle}</h3>
        </div>

        <label className="flex items-start justify-between gap-3 p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-nordic-text">{op.privacyMasterLabel}</div>
            <div className="text-[10px] text-nordic-muted">{op.privacyMasterDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={privacyGuard.enabled}
            onChange={(e) => onUpdatePrivacyGuard({ enabled: e.target.checked })}
            className="accent-emerald-500 mt-1"
          />
        </label>

        <label className="flex items-start justify-between gap-3 p-2.5 rounded-lg bg-obsidian-card border border-obsidian-border cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-purple-300 flex items-center gap-1.5">
              <Tv className="w-3.5 h-3.5" />
              <span>{op.streamerModeLabel}</span>
            </div>
            <div className="text-[10px] text-nordic-muted">{op.streamerModeDesc}</div>
          </div>
          <input
            type="checkbox"
            checked={privacyGuard.streamerMode}
            onChange={(e) => onUpdatePrivacyGuard({ streamerMode: e.target.checked })}
            className="accent-emerald-500 mt-1"
          />
        </label>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(165px,1fr))] gap-1.5 pt-1 text-[11px]">
          <label className="inline-flex items-center gap-1.5 text-nordic-text cursor-pointer">
            <input
              type="checkbox"
              checked={privacyGuard.autoOnRecord}
              onChange={(e) => onUpdatePrivacyGuard({ autoOnRecord: e.target.checked })}
              className="accent-emerald-500"
            />
            <span>{op.privacyAutoRecord}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-nordic-text cursor-pointer">
            <input
              type="checkbox"
              checked={privacyGuard.censorServerIp}
              onChange={(e) => onUpdatePrivacyGuard({ censorServerIp: e.target.checked })}
              className="accent-emerald-500"
            />
            <span>{op.privacyCensorIp}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-nordic-text cursor-pointer">
            <input
              type="checkbox"
              checked={privacyGuard.censorCoords}
              onChange={(e) => onUpdatePrivacyGuard({ censorCoords: e.target.checked })}
              className="accent-emerald-500"
            />
            <span>{op.privacyCensorCoords}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-nordic-text cursor-pointer">
            <input
              type="checkbox"
              checked={privacyGuard.censorWorldName}
              onChange={(e) => onUpdatePrivacyGuard({ censorWorldName: e.target.checked })}
              className="accent-emerald-500"
            />
            <span>{op.privacyCensorWorld}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-nordic-text cursor-pointer">
            <input
              type="checkbox"
              checked={privacyGuard.censorChatAndPlayers}
              onChange={(e) => onUpdatePrivacyGuard({ censorChatAndPlayers: e.target.checked })}
              className="accent-emerald-500"
            />
            <span>{op.privacyCensorChat}</span>
          </label>
        </div>
      </section>

      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-2.5">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
          <div>
            <h3 className="font-bold text-nordic-text">{op.radialConfigTitle}</h3>
            <p className="text-[10px] text-nordic-muted">{op.radialConfigDesc}</p>
          </div>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2">
          {radialWheel.slots.slice(0, 8).map((slotAction: RadialActionId, idx: number) => (
            <div key={idx} className="space-y-1">
              <label className="text-[10px] font-mono text-nordic-muted block">
                {op.radialSlotPrefix.replace('{num}', String(idx + 1))}
              </label>
              <CustomSelect
                value={slotAction}
                options={radialActionOptions}
                onChange={(val) => {
                  const nextSlots = [...radialWheel.slots];
                  nextSlots[idx] = val as RadialActionId;
                  onUpdateRadialWheel({ ...radialWheel, slots: nextSlots });
                }}
                className="w-full"
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
