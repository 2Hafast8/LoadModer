import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  Search,
  Power,
  SlidersHorizontal,
  Save,
  Folder,
  FileArchive,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import { CustomSelect } from '../../components/CustomSelect.js';
import { RealtimeSlider } from './RealtimeSlider.js';
import { resolveShaderPackBadgeState } from '../shaderBadgeState.js';

interface ShaderPackItem {
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  mtimeMs: number;
  hasOverridesFile: boolean;
}

interface ShaderProfileItem {
  id: string;
  label: string;
  overrides: Record<string, string>;
}

interface ShaderOptionItem {
  key: string;
  label: string;
  comment?: string;
  type: 'boolean' | 'enum' | 'slider';
  defaultValue: string;
  value: string;
  values?: string[];
  section: string;
}

interface ShaderSettingsPanelProps {
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

function formatPackSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export const ShaderSettingsPanel: React.FC<ShaderSettingsPanelProps> = React.memo(({ onToast }) => {
  const { t } = useLanguage();
  const og = t.overlayGameHub;

  const [loading, setLoading] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [stack, setStack] = useState<'iris' | 'oculus' | 'optifine' | 'none'>('none');
  const [stackSummary, setStackSummary] = useState<string>('');
  const [packs, setPacks] = useState<ShaderPackItem[]>([]);
  const [appliedPack, setAppliedPack] = useState<string>('');
  const [appliedEnabled, setAppliedEnabled] = useState<boolean>(false);
  const [activePack, setActivePack] = useState<string>('');
  const [shadersEnabled, setShadersEnabled] = useState<boolean>(false);

  const [profiles, setProfiles] = useState<ShaderProfileItem[]>([]);
  const [options, setOptions] = useState<ShaderOptionItem[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [pendingOverrides, setPendingOverrides] = useState<Record<string, string>>({});
  const [replaceOverridesMode, setReplaceOverridesMode] = useState(false);
  const [packQuery, setPackQuery] = useState('');
  const [query, setQuery] = useState('');
  const [selectedSection, setSelectedSection] = useState<string>('ALL');

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.api.gameHub.getShaderState();
      if (res?.success) {
        setStack(res.stack || 'none');
        setStackSummary(res.graphicsSummary || '');
        const list: ShaderPackItem[] = Array.isArray(res.packs) ? res.packs : [];
        setPacks(list);
        const currentPack = res.activePack || '';
        const currentEnabled = Boolean(res.enabled) && Boolean(currentPack);
        setAppliedPack(currentPack);
        setAppliedEnabled(currentEnabled);
        setActivePack((prev) => (prev && list.some((p) => p.name === prev) ? prev : currentPack));
        setShadersEnabled(currentEnabled);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const reloadPackOptions = useCallback(async (packName: string) => {
    if (!packName) {
      setProfiles([]);
      setOptions([]);
      setActiveProfileId(null);
      setPendingOverrides({});
      setReplaceOverridesMode(false);
      setOptionsError(null);
      return;
    }
    setLoadingOptions(true);
    setOptionsError(null);
    try {
      const res: any = await window.api.gameHub.getShaderPackOptions(packName);
      if (!res?.success) {
        setProfiles([]);
        setOptions([]);
        setActiveProfileId(null);
        setOptionsError(res?.error || 'Failed to read shader options');
        return;
      }
      setProfiles(Array.isArray(res.profiles) ? res.profiles : []);
      setOptions(Array.isArray(res.options) ? res.options : []);
      setActiveProfileId(typeof res.activeProfileId === 'string' ? res.activeProfileId : null);
      setPendingOverrides({});
      setReplaceOverridesMode(false);
    } catch (err: any) {
      setOptionsError(err?.message || 'Failed to read shader options');
    } finally {
      setLoadingOptions(false);
    }
  }, []);

  useEffect(() => {
    if (!activePack) {
      setProfiles([]);
      setOptions([]);
      setActiveProfileId(null);
      setPendingOverrides({});
      setReplaceOverridesMode(false);
      setOptionsError(null);
      return;
    }
    let active = true;
    setLoadingOptions(true);
    setOptionsError(null);
    void window.api.gameHub
      .getShaderPackOptions(activePack)
      .then((res: any) => {
        if (!active) return;
        if (!res?.success) {
          setProfiles([]);
          setOptions([]);
          setActiveProfileId(null);
          setOptionsError(res?.error || 'Failed to read shader options');
          return;
        }
        setProfiles(Array.isArray(res.profiles) ? res.profiles : []);
        setOptions(Array.isArray(res.options) ? res.options : []);
        setActiveProfileId(typeof res.activeProfileId === 'string' ? res.activeProfileId : null);
        setPendingOverrides({});
        setReplaceOverridesMode(false);
        setSelectedSection('ALL');
      })
      .catch((err: any) => {
        if (!active) return;
        setOptionsError(err?.message || 'Failed to read shader options');
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });
    return () => {
      active = false;
    };
  }, [activePack]);

  const filteredPacks = useMemo(() => {
    const q = packQuery.trim().toLowerCase();
    if (!q) return packs;
    return packs.filter((p) => p.name.toLowerCase().includes(q));
  }, [packs, packQuery]);

  const sections = useMemo(() => {
    const set = new Set<string>();
    for (const o of options) set.add(o.section || 'General');
    return ['ALL', ...Array.from(set)];
  }, [options]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) => {
      if (selectedSection !== 'ALL' && o.section !== selectedSection) return false;
      if (!q) return true;
      return (
        o.label.toLowerCase().includes(q) ||
        o.key.toLowerCase().includes(q) ||
        (o.comment || '').toLowerCase().includes(q)
      );
    });
  }, [options, query, selectedSection]);

  const setOptionValue = (key: string, nextValue: string) => {
    setOptions((prev) => prev.map((o) => (o.key === key ? { ...o, value: nextValue } : o)));
    setPendingOverrides((prev) => ({ ...prev, [key]: nextValue }));
    setActiveProfileId(null);
  };

  const applyProfilePreset = (prof: ShaderProfileItem) => {
    setOptions((prev) =>
      prev.map((o) => ({
        ...o,
        value: prof.overrides[o.key] !== undefined ? prof.overrides[o.key] : o.defaultValue,
      }))
    );
    setPendingOverrides({ ...prof.overrides });
    setReplaceOverridesMode(true);
    setActiveProfileId(prof.id);
    onToast('ok', og.shaderPresetApplied.replace('{preset}', prof.label));
  };

  const handleSaveAndReloadLive = async (override?: { packName?: string; enabled?: boolean }) => {
    const targetPack = override?.packName !== undefined ? override.packName : activePack;
    const targetEnabled =
      override?.enabled !== undefined ? override.enabled : Boolean(shadersEnabled && targetPack);
    const sameDraftPack = targetPack === activePack;

    setApplying(true);
    try {
      const hasPending =
        sameDraftPack && (replaceOverridesMode || Object.keys(pendingOverrides).length > 0);
      const res = await window.api.gameHub.applyShaderSettings({
        stack,
        activePack: targetPack,
        enabled: targetEnabled,
        packName: targetPack || undefined,
        overrides: hasPending ? pendingOverrides : undefined,
        replaceOverrides: sameDraftPack ? replaceOverridesMode : false,
        reloadLive: true,
      });
      if (res?.success) {
        setActivePack(targetPack);
        setShadersEnabled(targetEnabled);
        setAppliedPack(targetPack);
        setAppliedEnabled(targetEnabled && Boolean(targetPack));
        if (sameDraftPack) {
          setPendingOverrides({});
          setReplaceOverridesMode(false);
          if (targetPack) {
            await reloadPackOptions(targetPack);
          }
        }
        onToast('ok', res.reloaded ? og.shaderSavedAndReloaded : og.shaderSavedOffline);
      } else {
        onToast('err', res?.error || og.shaderSaveFailed);
      }
    } catch (err: any) {
      onToast('err', err?.message || og.shaderSaveFailed);
    } finally {
      setApplying(false);
    }
  };

  const hasUnsavedChanges =
    activePack !== appliedPack ||
    shadersEnabled !== appliedEnabled ||
    replaceOverridesMode ||
    Object.keys(pendingOverrides).length > 0;

  const stackLabel =
    stack === 'iris'
      ? 'Iris Shaders'
      : stack === 'oculus'
      ? 'Oculus Shaders'
      : stack === 'optifine'
      ? 'OptiFine'
      : stackSummary || og.shaderStackNone;

  return (
    <div className="h-full flex flex-col overflow-hidden text-xs">
      <div className="px-3 py-2 border-b border-obsidian-border bg-obsidian-surface/65 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="font-bold text-nordic-text">{og.shaderTitle}</span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
            {stackLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShadersEnabled((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              shadersEnabled
                ? 'bg-emerald-tint border-emerald-primary/55 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            <Power className="w-3 h-3" />
            <span>{shadersEnabled ? og.shaderOnLabel : og.shaderOffLabel}</span>
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={() => void handleSaveAndReloadLive()}
            className={`px-3 py-1 rounded-lg disabled:opacity-50 font-bold text-[11px] flex items-center gap-1 cursor-pointer transition-colors ${
              hasUnsavedChanges
                ? 'bg-emerald-primary hover:bg-emerald-active text-black ring-2 ring-emerald-400/40'
                : 'bg-emerald-primary/85 hover:bg-emerald-active text-black'
            }`}
          >
            <Save className="w-3 h-3" />
            <span>{applying ? og.applyingLabel : og.shaderApplyLiveBtn}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadState()}
            className="p-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
            title={og.refreshBtn}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
        <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-obsidian-border flex flex-col min-h-0 overflow-hidden bg-obsidian-surface/35">
          <div className="p-2 border-b border-obsidian-border/80 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-nordic-muted px-0.5">
              <span>{og.shaderInstalledListTitle} ({packs.length})</span>
            </div>
            <div className="relative">
              <Search className="w-3 h-3 text-nordic-muted absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={packQuery}
                onChange={(e) => setPackQuery(e.target.value)}
                placeholder={og.shaderFilterPacksPlaceholder}
                className="w-full pl-7 pr-2 py-1 rounded-md bg-obsidian-bg border border-obsidian-border text-[11px] text-nordic-text placeholder:text-nordic-muted focus:outline-none focus:border-emerald-primary"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {(() => {
              const vanillaBadge = resolveShaderPackBadgeState('', {
                appliedPack,
                appliedEnabled,
                selectedPack: activePack,
                draftEnabled: shadersEnabled,
              });
              return (
                <button
                  type="button"
                  onClick={() => {
                    setActivePack('');
                    setShadersEnabled(false);
                  }}
                  onDoubleClick={() => {
                    void handleSaveAndReloadLive({ packName: '', enabled: false });
                  }}
                  className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                    vanillaBadge.isSelected
                      ? 'bg-emerald-dark/25 border-emerald-primary/60'
                      : 'bg-obsidian-surface/60 border-obsidian-border/70 hover:bg-obsidian-hover'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-nordic-text truncate flex items-center gap-1.5">
                      <Power className="w-3 h-3 text-nordic-muted shrink-0" />
                      <span className="truncate">{og.shaderPackNoneOption}</span>
                    </span>
                    {vanillaBadge.isRunning && (
                      <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted shrink-0">
                        {og.shaderActiveBadge}
                      </span>
                    )}
                  </div>
                </button>
              );
            })()}

            {filteredPacks.length === 0 ? (
              <div className="p-4 text-center text-[11px] text-nordic-muted">
                {loading ? og.loadingLabel : og.shaderNoPacksFound}
              </div>
            ) : (
              filteredPacks.map((pack) => {
                const badge = resolveShaderPackBadgeState(pack.name, {
                  appliedPack,
                  appliedEnabled,
                  selectedPack: activePack,
                  draftEnabled: shadersEnabled,
                });
                return (
                  <button
                    key={pack.name}
                    type="button"
                    onClick={() => {
                      setActivePack(pack.name);
                      setShadersEnabled(true);
                    }}
                    onDoubleClick={() => {
                      void handleSaveAndReloadLive({ packName: pack.name, enabled: true });
                    }}
                    className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                      badge.isSelected
                        ? 'bg-emerald-dark/25 border-emerald-primary/60'
                        : 'bg-obsidian-surface/60 border-obsidian-border/70 hover:bg-obsidian-hover'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-semibold text-nordic-text truncate flex items-center gap-1.5 min-w-0">
                        {pack.isDirectory ? (
                          <Folder className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        ) : (
                          <FileArchive className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span className="truncate">{pack.name}</span>
                      </span>
                      {badge.isRunning && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[9px] font-mono text-nordic-muted">
                      <span>{pack.isDirectory ? 'Folder' : formatPackSize(pack.sizeBytes) || 'ZIP'}</span>
                      <div className="flex items-center gap-1">
                        {pack.hasOverridesFile && (
                          <span className="px-1 rounded bg-obsidian-bg border border-obsidian-border text-nordic-faint">
                            .txt
                          </span>
                        )}
                        {badge.isRunning && (
                          <span className="px-1 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                            {og.shaderActiveBadge}
                          </span>
                        )}
                        {badge.isPendingApply && (
                          <span className="px-1 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
                            Pending
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="md:col-span-8 flex flex-col min-h-0 overflow-hidden">
          {!activePack ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-nordic-muted gap-2 p-6">
              <SlidersHorizontal className="w-6 h-6 text-nordic-faint" />
              <div className="text-xs font-semibold text-nordic-text">{og.shaderSelectPackPrompt}</div>
              <div className="text-[11px] max-w-xs">{og.shaderSelectPackDesc}</div>
            </div>
          ) : (
            <>
              <div className="p-2.5 border-b border-obsidian-border bg-obsidian-surface/45 space-y-2 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-bold text-nordic-text truncate">{activePack}</span>
                    <span className="text-[10px] font-mono text-nordic-muted shrink-0">
                      ({options.length} {og.shaderOptionsCountLabel})
                    </span>
                  </div>
                  <div className="relative w-full sm:w-52">
                    <Search className="w-3 h-3 text-nordic-muted absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={og.shaderSearchPlaceholder}
                      className="w-full pl-7 pr-2 py-1 rounded-md bg-obsidian-bg border border-obsidian-border text-[11px] text-nordic-text placeholder:text-nordic-muted focus:outline-none focus:border-emerald-primary"
                    />
                  </div>
                </div>

                {profiles.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-nordic-muted font-semibold">{og.shaderProfilesLabel}:</span>
                    {profiles.map((prof) => {
                      const isSelected = activeProfileId === prof.id;
                      return (
                        <button
                          key={prof.id}
                          type="button"
                          onClick={() => applyProfilePreset(prof)}
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-tint border-emerald-primary/60 text-emerald-300'
                              : 'bg-obsidian-card hover:bg-emerald-tint border-obsidian-border hover:border-emerald-primary/45 text-nordic-text'
                          }`}
                        >
                          {prof.label}
                        </button>
                      );
                    })}
                    {activeProfileId === null && (
                      <span className="px-1.5 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-[9px] font-mono text-nordic-muted">
                        Custom
                      </span>
                    )}
                  </div>
                )}

                {sections.length > 2 && (
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {sections.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setSelectedSection(sec)}
                        className={`px-2 py-0.5 rounded text-[10px] whitespace-nowrap border cursor-pointer ${
                          selectedSection === sec
                            ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300 font-semibold'
                            : 'bg-obsidian-bg/60 border-obsidian-border text-nordic-muted hover:text-nordic-text'
                        }`}
                      >
                        {sec === 'ALL' ? og.filterAll : sec}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3">
                {loadingOptions ? (
                  <div className="p-6 text-center text-[11px] text-nordic-muted">{og.loadingLabel}</div>
                ) : optionsError ? (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{optionsError}</span>
                  </div>
                ) : filteredOptions.length === 0 ? (
                  <div className="p-6 text-center text-[11px] text-nordic-muted">{og.shaderNoOptionsFound}</div>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-2">
                    {filteredOptions.map((opt) => {
                      const isModified = pendingOverrides[opt.key] !== undefined;
                      return (
                        <div
                          key={opt.key}
                          className={`p-2.5 rounded-lg border space-y-1.5 ${
                            isModified
                              ? 'bg-emerald-950/25 border-emerald-500/45'
                              : 'bg-obsidian-surface/70 border-obsidian-border'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[11px] text-nordic-text truncate" title={opt.key}>
                              {opt.label}
                            </span>
                            <span className="text-[9px] font-mono text-emerald-300 shrink-0">{opt.value}</span>
                          </div>
                          {opt.comment && (
                            <div className="text-[10px] text-nordic-muted line-clamp-2 leading-snug">
                              {opt.comment}
                            </div>
                          )}

                          {opt.type === 'boolean' && (
                            <button
                              type="button"
                              onClick={() => setOptionValue(opt.key, opt.value === 'true' ? 'false' : 'true')}
                              className={`w-full py-1 rounded border text-[10px] font-bold cursor-pointer ${
                                opt.value === 'true'
                                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                  : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
                              }`}
                            >
                              {opt.value === 'true' ? 'ON' : 'OFF'}
                            </button>
                          )}

                          {opt.type === 'slider' && opt.values && opt.values.length >= 2 && (
                            <RealtimeSlider
                              min={0}
                              max={opt.values.length - 1}
                              step={1}
                              value={Math.max(0, opt.values.indexOf(opt.value))}
                              onChange={(idx) => {
                                const nextVal = opt.values?.[idx];
                                if (nextVal !== undefined) setOptionValue(opt.key, nextVal);
                              }}
                              ariaLabel={opt.label || opt.key}
                              className="w-full"
                            />
                          )}

                          {opt.type === 'enum' && opt.values && opt.values.length > 0 && (
                            <CustomSelect
                              value={opt.value}
                              options={opt.values.map((v) => ({ value: v, label: v }))}
                              onChange={(v) => setOptionValue(opt.key, v)}
                              className="w-full"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
});

ShaderSettingsPanel.displayName = 'ShaderSettingsPanel';
