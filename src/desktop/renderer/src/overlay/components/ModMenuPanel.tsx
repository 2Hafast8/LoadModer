import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  Sliders,
  FileCode2,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Package,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { RuntimeModEntry } from '../../../../overlay/protocol.js';

interface ConfigFileItem {
  relPath: string;
  fileName: string;
  ext: string;
  format: 'json' | 'json5' | 'toml' | 'properties' | 'text';
  sizeBytes: number;
  mtimeMs: number;
  hasBackup: boolean;
}

interface ModMenuPanelProps {
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

export const ModMenuPanel: React.FC<ModMenuPanelProps> = React.memo(({ onToast }) => {
  const { t } = useLanguage();
  const og = t.overlayGameHub;

  const [loadingMods, setLoadingMods] = useState(false);
  const [connected, setConnected] = useState(true);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [modMenuInstalled, setModMenuInstalled] = useState(false);
  const [mods, setMods] = useState<RuntimeModEntry[]>([]);
  const [modIcons, setModIcons] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'configurable'>('all');
  const [hideLibraries, setHideLibraries] = useState(true);
  const [selectedModId, setSelectedModId] = useState<string>('');

  const [configFiles, setConfigFiles] = useState<ConfigFileItem[]>([]);
  const [showAllConfigs, setShowAllConfigs] = useState(false);
  const [selectedConfigPath, setSelectedConfigPath] = useState<string>('');
  const [editorContent, setEditorContent] = useState<string>('');
  const [editorFormat, setEditorFormat] = useState<string>('json');
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorHasBackup, setEditorHasBackup] = useState(false);
  const [validation, setValidation] = useState<{ valid: boolean; error?: string }>({ valid: true });
  const [savingConfig, setSavingConfig] = useState(false);

  const loadRuntimeMods = useCallback(async () => {
    setLoadingMods(true);
    try {
      const [res, iconRes]: any[] = await Promise.all([
        window.api.gameHub.listRuntimeMods(),
        window.api.gameHub.getModIcons().catch(() => ({ success: false, icons: {} })),
      ]);
      if (iconRes?.icons && typeof iconRes.icons === 'object') {
        setModIcons(iconRes.icons);
      }
      if (res?.success) {
        setConnected(Boolean(res.connected));
        setRpcError(res.error ? String(res.error) : null);
        setModMenuInstalled(Boolean(res.modMenuInstalled));
        setMods(Array.isArray(res.mods) ? res.mods : []);
        if (res.mods?.length) {
          const firstNonLib =
            res.mods.find((m: RuntimeModEntry) => !m.isLibrary && !m.isBuiltin) ?? res.mods[0];
          setSelectedModId((prev) => prev || firstNonLib.id);
        }
      } else {
        setConnected(false);
        setRpcError(res?.error ? String(res.error) : null);
      }
    } catch {
      setConnected(false);
    } finally {
      setLoadingMods(false);
    }
  }, []);

  useEffect(() => {
    void loadRuntimeMods();
  }, [loadRuntimeMods]);

  const loadConfigsForSelection = useCallback(async (modId: string, allFlag: boolean) => {
    try {
      const res = await window.api.gameHub.listConfigFiles(allFlag ? undefined : modId);
      const list: ConfigFileItem[] = Array.isArray(res?.files) ? res.files : [];
      setConfigFiles(list);
      if (list.length > 0) {
        setSelectedConfigPath((prev) =>
          prev && list.some((f) => f.relPath === prev) ? prev : list[0].relPath
        );
      } else {
        setSelectedConfigPath('');
        setEditorContent('');
        setEditorDirty(false);
      }
    } catch {
      setConfigFiles([]);
    }
  }, []);

  useEffect(() => {
    void loadConfigsForSelection(selectedModId, showAllConfigs || !selectedModId);
  }, [selectedModId, showAllConfigs, loadConfigsForSelection]);

  useEffect(() => {
    if (!selectedConfigPath) return;
    let active = true;
    void window.api.gameHub
      .readConfigFile(selectedConfigPath)
      .then((res: any) => {
        if (!active || !res?.success) return;
        setEditorContent(res.content ?? '');
        setEditorFormat(res.format ?? 'text');
        setEditorHasBackup(Boolean(res.hasBackup));
        setEditorDirty(false);
        setValidation({ valid: true });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedConfigPath]);

  const filteredMods = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mods.filter((m) => {
      if (hideLibraries && (m.isLibrary || m.isBuiltin)) return false;
      if (filterMode === 'configurable' && !m.hasConfigScreen) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.description || '').toLowerCase().includes(q)
      );
    });
  }, [mods, query, filterMode, hideLibraries]);

  const selectedMod = useMemo(
    () => mods.find((m) => m.id === selectedModId) ?? filteredMods[0] ?? null,
    [mods, selectedModId, filteredMods]
  );

  const handleOpenInGameConfig = async (modId: string) => {
    try {
      const res = await window.api.gameHub.openModConfigScreen(modId);
      if (res?.success) {
        onToast('ok', og.modMenuOpenedScreenToast.replace('{mod}', modId));
      } else {
        onToast('warn', res?.error || og.modMenuOpenScreenFailed);
      }
    } catch (err: any) {
      onToast('err', err?.message || og.modMenuOpenScreenFailed);
    }
  };

  const handleSaveConfig = async () => {
    if (!selectedConfigPath || savingConfig) return;
    setSavingConfig(true);
    try {
      const res = await window.api.gameHub.saveConfigFile(selectedConfigPath, editorContent);
      if (res?.success) {
        setValidation({ valid: true });
        setEditorDirty(false);
        setEditorHasBackup(Boolean(res.hasBackup));
        onToast('ok', og.modMenuConfigSaved.replace('{file}', selectedConfigPath));
      } else {
        const err = res?.validation?.error || res?.error || 'Syntax error';
        setValidation({ valid: false, error: err });
        onToast('err', err);
      }
    } catch (err: any) {
      const msg = err?.message || 'Save failed';
      setValidation({ valid: false, error: msg });
      onToast('err', msg);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!selectedConfigPath) return;
    try {
      const res = await window.api.gameHub.restoreConfigBackup(selectedConfigPath);
      if (res?.success) {
        setEditorContent(res.content ?? '');
        setEditorDirty(false);
        setValidation({ valid: true });
        onToast('ok', og.modMenuBackupRestored);
      } else {
        onToast('err', res?.error || 'Backup unavailable');
      }
    } catch (err: any) {
      onToast('err', err?.message || 'Backup unavailable');
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden text-xs">
      <div className="p-2.5 border-b border-obsidian-border bg-obsidian-surface/60 flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 text-nordic-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={og.modMenuSearchPlaceholder}
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-obsidian-bg border border-obsidian-border text-xs text-nordic-text placeholder:text-nordic-muted focus:outline-none focus:border-emerald-primary"
          />
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
              filterMode === 'all'
                ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {og.filterAll} ({mods.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('configurable')}
            className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
              filterMode === 'configurable'
                ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {og.modMenuConfigurable}
          </button>
        </div>

        <label className="inline-flex items-center gap-1.5 text-[10px] text-nordic-muted cursor-pointer">
          <input
            type="checkbox"
            checked={hideLibraries}
            onChange={(e) => setHideLibraries(e.target.checked)}
            className="accent-emerald-500"
          />
          <span>{og.modMenuHideLibs}</span>
        </label>

        <button
          type="button"
          disabled={loadingMods}
          onClick={() => void loadRuntimeMods()}
          className="px-2 py-1 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${loadingMods ? 'animate-spin' : ''}`} />
          <span>{og.refreshBtn}</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
        <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-obsidian-border overflow-y-auto p-2 space-y-1">
          {!connected && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 mb-2">
              {og.minecraftDisconnectedHint}
            </div>
          )}
          {connected && rpcError && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 mb-2">
              {rpcError}
            </div>
          )}
          {filteredMods.length === 0 ? (
            <div className="p-4 text-center text-[11px] text-nordic-muted">
              {loadingMods ? og.loadingLabel : og.modMenuEmpty}
            </div>
          ) : (
            filteredMods.map((mod) => {
              const active = selectedMod?.id === mod.id;
              const thumb = modIcons[mod.id] || modIcons[mod.id.replace(/-/g, '_')] || modIcons[mod.id.replace(/_/g, '-')];
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => {
                    setSelectedModId(mod.id);
                    setShowAllConfigs(false);
                  }}
                  className={`w-full text-left p-2 rounded-lg border transition-colors cursor-pointer flex items-center gap-2.5 ${
                    active
                      ? 'bg-emerald-dark/25 border-emerald-primary/60'
                      : 'bg-obsidian-surface/60 border-obsidian-border/70 hover:bg-obsidian-hover'
                  }`}
                >
                  <div className="w-8 h-8 rounded-md bg-obsidian-bg/90 border border-obsidian-border flex items-center justify-center shrink-0 overflow-hidden">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={mod.name}
                        className="w-full h-full object-contain"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    ) : (
                      <Package className="w-4 h-4 text-emerald-400/80" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-nordic-text truncate">{mod.name}</span>
                      <span className="text-[9px] font-mono text-nordic-muted shrink-0">
                        {mod.version}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="text-[10px] font-mono text-nordic-faint truncate">{mod.id}</span>
                      {mod.hasConfigScreen && (
                        <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 shrink-0">
                          GUI
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="md:col-span-7 flex flex-col min-h-0 overflow-hidden p-2.5 space-y-2.5">
          {selectedMod && (() => {
            const detailThumb =
              modIcons[selectedMod.id] ||
              modIcons[selectedMod.id.replace(/-/g, '_')] ||
              modIcons[selectedMod.id.replace(/_/g, '-')];
            return (
            <div className="p-2.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-1.5 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-lg bg-obsidian-bg border border-obsidian-border flex items-center justify-center shrink-0 overflow-hidden">
                    {detailThumb ? (
                      <img
                        src={detailThumb}
                        alt={selectedMod.name}
                        className="w-full h-full object-contain"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    ) : (
                      <Package className="w-5 h-5 text-emerald-400/80" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-nordic-text text-xs truncate">
                      {selectedMod.name}{' '}
                      <span className="font-mono text-[10px] text-emerald-300">v{selectedMod.version}</span>
                    </div>
                    <div className="text-[10px] text-nordic-muted truncate">
                      ID: <code className="text-nordic-text">{selectedMod.id}</code>
                      {selectedMod.authors?.length > 0 && ` • ${selectedMod.authors.slice(0, 3).join(', ')}`}
                    </div>
                  </div>
                </div>
                {selectedMod.hasConfigScreen && (
                  <button
                    type="button"
                    onClick={() => void handleOpenInGameConfig(selectedMod.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-[11px] flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{og.modMenuOpenGuiBtn}</span>
                  </button>
                )}
              </div>
              {selectedMod.description && (
                <p className="text-[11px] text-nordic-muted line-clamp-2 leading-snug">
                  {selectedMod.description}
                </p>
              )}
              {modMenuInstalled && (
                <span className="inline-block text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                  ModMenu API Detected
                </span>
              )}
            </div>
            );
          })()}

          <div className="flex-1 min-h-0 flex flex-col rounded-xl bg-obsidian-surface/75 border border-obsidian-border overflow-hidden">
            <div className="px-2.5 py-2 border-b border-obsidian-border flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <FileCode2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="font-bold text-[11px] text-nordic-text">{og.modMenuConfigEditorTitle}</span>
                <button
                  type="button"
                  onClick={() => setShowAllConfigs((v) => !v)}
                  className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-obsidian-card border border-obsidian-border text-emerald-300 hover:bg-obsidian-hover cursor-pointer"
                >
                  {showAllConfigs ? og.modMenuFilterByMod : og.modMenuBrowseAllConfigs}
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {editorHasBackup && selectedConfigPath && (
                  <button
                    type="button"
                    onClick={() => void handleRestoreBackup()}
                    className="px-2 py-1 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] text-nordic-muted hover:text-nordic-text flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{og.restoreBackupBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={!selectedConfigPath || savingConfig || !editorDirty}
                  onClick={() => void handleSaveConfig()}
                  className="px-2.5 py-1 rounded bg-emerald-primary hover:bg-emerald-active disabled:opacity-45 text-black font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3 h-3" />
                  <span>{og.saveAtomicBtn}</span>
                </button>
              </div>
            </div>

            {configFiles.length > 0 ? (
              <>
                <div className="px-2.5 py-1.5 border-b border-obsidian-border/70 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-obsidian-bg/40">
                  {configFiles.map((f) => (
                    <button
                      key={f.relPath}
                      type="button"
                      onClick={() => setSelectedConfigPath(f.relPath)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono whitespace-nowrap border cursor-pointer ${
                        selectedConfigPath === f.relPath
                          ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                          : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                      }`}
                    >
                      {f.relPath}
                    </button>
                  ))}
                </div>

                <textarea
                  value={editorContent}
                  spellCheck={false}
                  onChange={(e) => {
                    setEditorContent(e.target.value);
                    setEditorDirty(true);
                  }}
                  className="flex-1 min-h-[140px] w-full p-2.5 bg-obsidian-bg/85 text-[11px] font-mono text-nordic-text resize-none focus:outline-none leading-relaxed"
                />

                <div className="px-2.5 py-1.5 border-t border-obsidian-border flex items-center justify-between gap-2 text-[10px] bg-obsidian-bg/60 shrink-0">
                  <span className="font-mono text-nordic-muted uppercase">{editorFormat}</span>
                  {validation.valid ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{editorDirty ? og.unsavedChangesLabel : og.syntaxValidLabel}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-300 truncate">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{validation.error}</span>
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-[11px] text-nordic-muted gap-2">
                <Sliders className="w-5 h-5 text-nordic-faint" />
                <span>{og.modMenuNoConfigs}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

ModMenuPanel.displayName = 'ModMenuPanel';
