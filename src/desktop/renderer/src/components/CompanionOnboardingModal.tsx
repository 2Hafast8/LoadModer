import React, { useEffect, useRef, useState } from 'react';
import { PackageCheck, Sparkles, X, CheckCircle2, AlertTriangle, FileArchive, Loader2 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';

interface CompanionStatusPayload {
  installed: boolean;
  installedFile?: string;
  compatible: boolean;
  instanceName?: string;
  instanceVersion?: string;
  instanceLoader?: string;
  recommendedTarget: {
    id: string;
    mcVersion: string;
    loader: string;
    modVersion: string;
    fileName: string;
    source: 'bundled' | 'github';
    supportedVersionNote: string;
  } | null;
  availableTargets: Array<{
    id: string;
    mcVersion: string;
    loader: string;
    modVersion: string;
    fileName: string;
    source: 'bundled' | 'github';
    supportedVersionNote: string;
  }>;
  source: 'github' | 'bundled' | 'none';
  appVersion: string;
  onboardingDismissed: boolean;
}

interface CompanionOnboardingModalProps {
  onOpenHelp?: () => void;
  deferOpen?: boolean;
}

export const CompanionOnboardingModal: React.FC<CompanionOnboardingModalProps> = ({
  onOpenHelp,
  deferOpen = false,
}) => {
  const { t } = useLanguage();
  const [status, setStatus] = useState<CompanionStatusPayload | null>(null);
  const [open, setOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (deferOpen) return;
    let active = true;
    const check = async () => {
      try {
        const res = await window.api.companion?.getStatus?.();
        if (!active || !res) return;
        setStatus(res);
        if (!res.installed && !res.onboardingDismissed && res.instanceName && res.availableTargets.length > 0) {
          setOpen(true);
        }
      } catch {}
    };
    const timer = window.setTimeout(check, 900);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [deferOpen]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !installing && !exporting) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, installing, exporting]);

  if (!open || !status || deferOpen) return null;

  const handleInstall = async () => {
    if (installing) return;
    setInstalling(true);
    setFeedback(null);
    try {
      const res = await window.api.companion.install(status.recommendedTarget?.id);
      if (res.success) {
        setFeedback({
          tone: 'ok',
          text: t.companionOnboarding.installSuccess.replace('{file}', res.fileName || ''),
        });
        await window.api.companion.dismissOnboarding();
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
        }
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          setOpen(false);
        }, 1800);
      } else {
        setFeedback({ tone: 'err', text: res.error || t.companionOnboarding.installFailed });
      }
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || t.companionOnboarding.installError });
    } finally {
      setInstalling(false);
    }
  };

  const handleExportZip = async () => {
    if (exporting) return;
    setExporting(true);
    setFeedback(null);
    try {
      const res = await window.api.companion.exportZip(status.recommendedTarget?.id);
      if (res.success) {
        setFeedback({
          tone: 'ok',
          text: t.companionOnboarding.exportSuccess.replace('{file}', res.fileName || ''),
        });
      } else if (!res.canceled) {
        setFeedback({ tone: 'err', text: res.error || t.companionOnboarding.exportFailed });
      }
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || t.companionOnboarding.exportFailed });
    } finally {
      setExporting(false);
    }
  };

  const handleDismiss = async () => {
    setOpen(false);
    try {
      await window.api.companion.dismissOnboarding();
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-xl bg-[#090F0C] border-2 border-emerald-primary/55 shadow-[0_24px_64px_rgba(0,0,0,0.9)] overflow-hidden">
        <div className="px-5 py-4 bg-obsidian-surface border-b border-obsidian-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-primary/15 border border-emerald-primary/40 flex items-center justify-center text-emerald-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-nordic-text">{t.companionOnboarding.title}</h3>
              <p className="text-[11px] text-nordic-muted">
                {t.companionOnboarding.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1 text-nordic-muted hover:text-nordic-text cursor-pointer"
            title={t.companionOnboarding.closeTooltip}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1 min-h-0">
          <div className="p-3 rounded-lg bg-obsidian-card border border-obsidian-border space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-nordic-muted shrink-0">{t.companionOnboarding.activeInstance}</span>
              <span className="font-semibold text-nordic-text truncate">{status.instanceName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-nordic-muted shrink-0">{t.companionOnboarding.targetGame}</span>
              <span className="font-mono text-emerald-400 shrink-0">
                MC {status.instanceVersion || '?'} • {(status.instanceLoader || 'fabric').toUpperCase()}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-nordic-muted shrink-0">{t.companionOnboarding.matchingPackage}</span>
              <span
                className="font-mono text-nordic-text truncate"
                title={status.recommendedTarget?.fileName}
              >
                {status.recommendedTarget
                  ? status.recommendedTarget.fileName
                  : t.companionOnboarding.manualPackageFallback}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-nordic-muted leading-relaxed">
            {t.companionOnboarding.descriptionPrefix}{' '}
            <strong className="text-nordic-text">{t.companionOnboarding.descriptionHighlight}</strong>{' '}
            {t.companionOnboarding.descriptionSuffix}
          </p>

          {feedback && (
            <div
              className={`p-3 rounded-lg border flex items-start gap-2 text-[11px] ${
                feedback.tone === 'ok'
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : 'bg-red-950/40 border-red-500/40 text-red-300'
              }`}
            >
              {feedback.tone === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {status.recommendedTarget && (
                <button
                  type="button"
                  disabled={installing}
                  onClick={handleInstall}
                  className="px-3.5 py-2 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-50 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {installing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}
                  <span>{installing ? t.companionOnboarding.installingBtn : t.companionOnboarding.installBtn}</span>
                </button>
              )}

              <button
                type="button"
                disabled={exporting}
                onClick={handleExportZip}
                className="px-3 py-2 rounded-lg bg-obsidian-surface hover:bg-obsidian-hover border border-obsidian-border text-nordic-text font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileArchive className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{t.companionOnboarding.exportZipBtn}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {onOpenHelp && (
                <button
                  type="button"
                  onClick={() => {
                    void handleDismiss();
                    onOpenHelp();
                  }}
                  className="text-[11px] text-emerald-400 hover:underline cursor-pointer"
                >
                  {t.companionOnboarding.viewGuideBtn}
                </button>
              )}
              <button
                type="button"
                onClick={handleDismiss}
                className="px-2.5 py-1.5 text-xs text-nordic-muted hover:text-nordic-text cursor-pointer"
              >
                {t.companionOnboarding.laterBtn}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
