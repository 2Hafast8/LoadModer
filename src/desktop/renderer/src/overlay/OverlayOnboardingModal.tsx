import React, { useEffect } from 'react';
import {
  Sparkles,
  ArrowRight,
  X,
  LayoutGrid,
  Zap,
  Gauge,
  Cpu,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';

export const OVERLAY_ONBOARDING_STORAGE_KEY = 'loadmoder_overlay_onboarding_v1';
export const OVERLAY_TOUR_PAGE_KEY = 'overlay';

interface OverlayOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartTour: () => void;
}

export const OverlayOnboardingModal: React.FC<OverlayOnboardingModalProps> = ({
  isOpen,
  onClose,
  onStartTour,
}) => {
  const { t } = useLanguage();
  const ot = t.overlayTour;

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        try {
          localStorage.setItem(OVERLAY_ONBOARDING_STORAGE_KEY, 'completed');
          localStorage.setItem(`loadmoder_tour_${OVERLAY_TOUR_PAGE_KEY}`, 'completed');
        } catch {}
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleStart = () => {
    try {
      localStorage.setItem(OVERLAY_ONBOARDING_STORAGE_KEY, 'completed');
      localStorage.removeItem(`loadmoder_tour_${OVERLAY_TOUR_PAGE_KEY}`);
    } catch {}
    onClose();
    onStartTour();
  };

  const handleSkip = () => {
    try {
      localStorage.setItem(OVERLAY_ONBOARDING_STORAGE_KEY, 'completed');
      localStorage.setItem(`loadmoder_tour_${OVERLAY_TOUR_PAGE_KEY}`, 'completed');
    } catch {}
    onClose();
  };

  const highlights = [
    { icon: LayoutGrid, title: ot.feat1Title, desc: ot.feat1Desc },
    { icon: Zap, title: ot.feat2Title, desc: ot.feat2Desc },
    { icon: Gauge, title: ot.feat3Title, desc: ot.feat3Desc },
    { icon: Cpu, title: ot.feat4Title, desc: ot.feat4Desc },
  ];

  return (
    <div className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-obsidian-card/95 border border-emerald-primary/50 rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.9)] ring-1 ring-white/10 w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header Banner */}
        <div className="bg-gradient-to-r from-emerald-950/75 via-obsidian-card to-obsidian-card px-6 py-5 border-b border-obsidian-border text-center relative shrink-0">
          <button
            type="button"
            onClick={handleSkip}
            className="absolute right-3 top-3 p-1.5 rounded-lg text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover transition-colors cursor-pointer"
            title={t.common.close}
          >
            <X className="w-4 h-4" />
          </button>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-mono text-emerald-300 mb-3">
            <Sparkles className="w-3 h-3" />
            <span>{ot.welcomeBadge}</span>
          </div>

          <h2 className="text-base sm:text-lg font-bold text-nordic-text">
            {ot.welcomeTitle}
          </h2>
          <p className="text-xs text-nordic-muted mt-1 max-w-md mx-auto leading-relaxed">
            {ot.welcomeSubtitle}
          </p>
        </div>

        {/* Core Overlay Systems Overview */}
        <div className="p-5 space-y-2.5 overflow-y-auto flex-1 min-h-0">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-3 p-3 rounded-xl bg-obsidian-surface/85 border border-obsidian-border"
              >
                <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-nordic-text leading-snug">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-nordic-muted leading-relaxed mt-0.5">
                    {item.desc}
                  </div>
                </div>
              </div>
            );
          })}

          <p className="text-[10px] font-mono text-nordic-muted/85 text-center pt-1">
            {ot.replayHint}
          </p>
        </div>

        {/* Action Footer */}
        <div className="px-5 py-3.5 bg-obsidian-surface/90 border-t border-obsidian-border flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleSkip}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover transition-colors cursor-pointer"
          >
            {ot.skipBtn}
          </button>

          <button
            type="button"
            onClick={handleStart}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black text-xs font-bold shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{ot.startFullTourBtn}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
