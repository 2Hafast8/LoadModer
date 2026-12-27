import React, { useState, useEffect } from 'react';
import { Tag, Layers, ShieldAlert, X, Check, Loader2, AlertCircle } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';

interface EditContainerTypeModalProps {
  isOpen: boolean;
  onClose: () => void;
  containerName: string;
  containerDir: string;
  initialType: 'loadmoder' | 'tlmods';
  diagnosisReason?: string;
  onSuccess: () => void;
}

export const EditContainerTypeModal: React.FC<EditContainerTypeModalProps> = ({
  isOpen,
  onClose,
  containerName,
  containerDir,
  initialType,
  diagnosisReason,
  onSuccess,
}) => {
  const { t } = useLanguage();
  const [selectedType, setSelectedType] = useState<'loadmoder' | 'tlmods'>(initialType);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedType(initialType);
    setError(null);
  }, [initialType, isOpen, containerDir]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, saving]);

  if (!isOpen) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await window.api.instances.setContainerType(containerDir, selectedType);
      if (res.success) {
        onSuccess();
        onClose();
      } else {
        setError(res.error || t.instances.containerTypeSaveFailed?.replace('{error}', 'Unknown error'));
      }
    } catch (err: any) {
      setError(err?.message || 'Error occurred while saving container type');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-obsidian-bg/85 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-obsidian-card border border-obsidian-border rounded-lg shadow-2xl w-full max-w-lg max-h-[88vh] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-obsidian-border bg-obsidian-surface shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded border border-emerald-500/40 bg-emerald-500/15 flex items-center justify-center text-emerald-400">
              <Tag className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-nordic-text">
                {t.instances.editContainerTypeTitle || 'Configure Container Profile Type'}
              </h2>
              <p className="text-[11px] text-nordic-muted">
                {containerName}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={saving}
            className="p-1 rounded text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
          <p className="text-xs text-nordic-muted leading-relaxed">
            {t.instances.editContainerTypeDesc ||
              'Choose whether this container is treated as a LoadModer Container (multi-profile) or an external TLauncher TL-Mods profile.'}
          </p>

          {diagnosisReason && (
            <div className="p-3 rounded bg-obsidian-surface border border-obsidian-border space-y-1">
              <span className="text-[10px] uppercase font-bold text-nordic-muted tracking-wider">
                {t.instances.currentDiagnosis || 'Diagnosis Deteksi Saat Ini:'}
              </span>
              <p className="text-xs text-nordic-text italic">
                {diagnosisReason}
              </p>
            </div>
          )}

          <div className="space-y-3">
            <div
              onClick={() => setSelectedType('loadmoder')}
              className={`p-3.5 rounded-lg border cursor-pointer transition-all ${
                selectedType === 'loadmoder'
                  ? 'bg-emerald-500/10 border-emerald-500/60 shadow-sm'
                  : 'bg-obsidian-surface border-obsidian-border hover:border-obsidian-hover'
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-start space-x-3">
                  <div
                    className={`mt-0.5 p-1.5 rounded border ${
                      selectedType === 'loadmoder'
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                        : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-nordic-text">
                      {t.instances.typeLoadModerLabel || 'LoadModer Container (Multi-Profile)'}
                    </h3>
                    <p className="text-[11px] text-nordic-muted mt-1 leading-relaxed">
                      {t.instances.typeLoadModerDesc ||
                        'Mengizinkan pengelolaan banyak profil modpack Modrinth dalam satu wadah. Mendukung instalasi dan perpindahan modpack bebas.'}
                    </p>
                  </div>
                </div>
                <div
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ml-3 mt-1 ${
                    selectedType === 'loadmoder'
                      ? 'border-emerald-500 bg-emerald-500 text-obsidian-bg'
                      : 'border-obsidian-border'
                  }`}
                >
                  {selectedType === 'loadmoder' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </div>
              </div>
            </div>

            <div
              onClick={() => setSelectedType('tlmods')}
              className={`p-3.5 rounded-lg border cursor-pointer transition-all ${
                selectedType === 'tlmods'
                  ? 'bg-amber-500/10 border-amber-500/60 shadow-sm'
                  : 'bg-obsidian-surface border-obsidian-border hover:border-obsidian-hover'
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-start space-x-3">
                  <div
                    className={`mt-0.5 p-1.5 rounded border ${
                      selectedType === 'tlmods'
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-400'
                        : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
                    }`}
                  >
                    <ShieldAlert className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-nordic-text">
                      {t.instances.typeTLModsLabel || 'Profil TL-Mods (Single-Profile)'}
                    </h3>
                    <p className="text-[11px] text-nordic-muted mt-1 leading-relaxed">
                      {t.instances.typeTLModsDesc ||
                        'Diperlakukan sebagai modpack khusus bawaan TLauncher. Pemasangan modpack eksternal dikunci agar berkas asli tidak tertimpa.'}
                    </p>
                  </div>
                </div>
                <div
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ml-3 mt-1 ${
                    selectedType === 'tlmods'
                      ? 'border-amber-500 bg-amber-500 text-obsidian-bg'
                      : 'border-obsidian-border'
                  }`}
                >
                  {selectedType === 'tlmods' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="flex items-center space-x-2 p-3 rounded bg-red-500/10 border border-red-500/30 text-xs text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-obsidian-border bg-obsidian-surface flex items-center justify-end space-x-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-3.5 py-1.5 rounded text-xs font-medium text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover transition-colors cursor-pointer"
          >
            {t.common?.cancel || 'Cancel'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex items-center space-x-1.5 px-4 py-1.5 rounded text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-obsidian-bg transition-colors shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t.common?.saving || 'Menyimpan...'}</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>{t.common?.save || 'Save Changes'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
