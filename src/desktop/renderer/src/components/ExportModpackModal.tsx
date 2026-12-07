import React, { useState, useEffect } from 'react';
import { Package, X, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';

interface ExportModpackModalProps {
  isOpen: boolean;
  onClose: () => void;
  instanceName?: string;
  targetProfile?: {
    id: string;
    name: string;
    loader?: string;
    gameVersion?: string;
  } | null;
  mode?: 'default' | 'modpack';
  defaultLoader?: string;
  defaultGameVersion?: string;
}

export const ExportModpackModal: React.FC<ExportModpackModalProps> = ({
  isOpen,
  onClose,
  instanceName,
  targetProfile,
  mode = 'default',
  defaultLoader,
  defaultGameVersion,
}) => {
  const { t } = useLanguage();
  const format = 'zip'; // Format dikunci ke .zip sesuai spesifikasi
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [summary, setSummary] = useState('');
  const [includeConfigs, setIncludeConfigs] = useState(true);
  const [includeResourcepacks, setIncludeResourcepacks] = useState(true);
  const [includeShaderpacks, setIncludeShaderpacks] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<string>('active');
  const [savedProfiles, setSavedProfiles] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveLoader = targetProfile?.loader || defaultLoader || 'fabric';
  const effectiveGameVersion = targetProfile?.gameVersion || defaultGameVersion || '1.20.1';
  const isProfileExport = Boolean(targetProfile) || mode === 'modpack';

  useEffect(() => {
    if (!isOpen) return;

    if (targetProfile) {
      setName(targetProfile.name);
      setSelectedProfile(targetProfile.id);
      setIncludeConfigs(true);
      setIncludeResourcepacks(true);
      setIncludeShaderpacks(true);
    } else {
      setName(instanceName || 'My Modpack');
      setSelectedProfile('active');
      setIncludeConfigs(false); // Mode default: hanya mods, resourcepacks, shaders
      setIncludeResourcepacks(true);
      setIncludeShaderpacks(true);
    }

    setVersion('1.0.0');
    setSummary('');
    setResultMessage(null);
    setErrorMessage(null);

    const loadProfiles = async () => {
      try {
        const list = await window.api.modpack.listProfiles();
        if (Array.isArray(list)) {
          setSavedProfiles(list);
        }
      } catch {}
    };
    loadProfiles();
  }, [isOpen, instanceName, targetProfile, mode]);

  useEffect(() => {
    if (errorMessage) {
      const timer = setTimeout(() => {
        setErrorMessage(null);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [errorMessage]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !loading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setResultMessage(null);
    setErrorMessage(null);

    try {
      const res = await window.api.modpack.export({
        format,
        name: name.trim() || 'Modpack',
        version: version.trim() || '1.0.0',
        summary: summary.trim() || undefined,
        includeConfigs,
        includeResourcepacks,
        includeShaderpacks,
        profileId: selectedProfile !== 'active' ? selectedProfile : undefined,
      });

      if (res.success) {
        setResultMessage(
          t.export.exportSuccess
            .replace('{path}', res.outputPath || '')
            .replace('{count}', String(res.filesCount || 0))
            .replace('{size}', res.sizeBytes ? `${(res.sizeBytes / (1024 * 1024)).toFixed(2)} MB` : '')
        );
        setTimeout(() => {
          onClose();
        }, 2500);
      } else if (res.error && res.error !== 'Dibatalkan oleh pengguna') {
        setErrorMessage(res.error || t.export.exportFailed);
      }
    } catch (err: any) {
      setErrorMessage(err.message || t.export.exportFailed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col bg-obsidian-card border border-obsidian-border rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-obsidian-border bg-obsidian-surface shrink-0">
          <div className="flex items-center gap-2.5">
            <Package className="w-5 h-5 text-emerald-400" />
            <h3 className="text-sm font-semibold text-nordic-text">{t.export.modalTitle}</h3>
          </div>
          <button
            onClick={onClose}
            disabled={loading}
            className="p-1 text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover rounded transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
          {resultMessage && (
            <div className="p-3 bg-emerald-950/40 border border-emerald-500/30 rounded-lg text-xs text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{resultMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 bg-rose-950/40 border border-rose-500/30 rounded-lg text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Format & Target Scope Info */}
          <div className="p-3 bg-obsidian-surface border border-obsidian-border rounded-lg space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-nordic-text">
                {t.export.formatLabel || 'Format Ekspor'}:
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-950/40 border border-emerald-500/40 text-emerald-400">
                .ZIP Archive
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-nordic-muted">
              <span>
                {isProfileExport
                  ? (t.export.scopeFull || 'Cakupan: Full Profile Modpack')
                  : (t.export.scopeFolders || 'Cakupan: Folder mods, resourcepacks, shaders')}
              </span>
              <span className="font-mono text-emerald-active font-semibold">
                {effectiveLoader} • MC {effectiveGameVersion}
              </span>
            </div>
          </div>

          {savedProfiles.length > 0 && !targetProfile && (
            <div>
              <label className="block text-xs font-medium text-nordic-text mb-1">{t.export.sourceLabel}</label>
              <select
                value={selectedProfile}
                onChange={(e) => setSelectedProfile(e.target.value)}
                className="w-full px-3 py-1.5 bg-obsidian-surface border border-obsidian-border focus:border-emerald-500/60 rounded-lg text-xs text-nordic-text outline-none"
              >
                <option value="active">{t.export.sourceActive}</option>
                {savedProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {(t.export.profilePrefix || 'Profil: {name}').replace('{name}', p.name)} ({p.id})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 min-w-0">
              <label className="block text-xs font-medium text-nordic-text mb-1">{t.export.packName}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3 py-1.5 bg-obsidian-surface border border-obsidian-border focus:border-emerald-500/60 rounded-lg text-xs text-nordic-text outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-nordic-text mb-1">{t.export.packVersion}</label>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                required
                className="w-full px-3 py-1.5 bg-obsidian-surface border border-obsidian-border focus:border-emerald-500/60 rounded-lg text-xs text-nordic-text outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-nordic-text mb-1">{t.export.packSummary}</label>
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g. Optimized vanilla performance pack"
              className="w-full px-3 py-1.5 bg-obsidian-surface border border-obsidian-border focus:border-emerald-500/60 rounded-lg text-xs text-nordic-text outline-none placeholder:text-nordic-faint"
            />
          </div>

          <div className="space-y-2 pt-1 border-t border-obsidian-border">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeConfigs}
                onChange={(e) => setIncludeConfigs(e.target.checked)}
                className="rounded bg-obsidian-surface border-obsidian-border text-emerald-500 focus:ring-0 focus:ring-offset-0"
              />
              <span className="text-xs text-nordic-muted">{t.export.includeConfigs}</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeResourcepacks}
                onChange={(e) => setIncludeResourcepacks(e.target.checked)}
                className="rounded bg-obsidian-surface border-obsidian-border text-emerald-500 focus:ring-0 focus:ring-offset-0"
              />
              <span className="text-xs text-nordic-muted">{t.export.includeResourcepacks}</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeShaderpacks}
                onChange={(e) => setIncludeShaderpacks(e.target.checked)}
                className="rounded bg-obsidian-surface border-obsidian-border text-emerald-500 focus:ring-0 focus:ring-offset-0"
              />
              <span className="text-xs text-nordic-muted">{t.export.includeShaderpacks}</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-obsidian-border">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-3.5 py-1.5 rounded-lg border border-obsidian-border text-xs font-medium text-nordic-muted hover:bg-obsidian-hover transition-colors"
            >
              {t.export.cancelBtn}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-obsidian-bg text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t.export.exporting}</span>
                </>
              ) : (
                <span>{t.export.exportBtn}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
