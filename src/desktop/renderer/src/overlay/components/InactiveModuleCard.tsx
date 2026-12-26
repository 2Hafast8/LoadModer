import React from 'react';
import { Lock, Compass, Sliders } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { ModuleAvailabilityResult } from '../compatResolver.js';

interface InactiveModuleCardProps {
  moduleLabel: string;
  availability: ModuleAvailabilityResult;
  onOpenExplore?: (suggestedQuery?: string) => void;
  onOpenCompatSettings?: () => void;
}

export const InactiveModuleCard: React.FC<InactiveModuleCardProps> = ({
  moduleLabel,
  availability,
  onOpenExplore,
  onOpenCompatSettings,
}) => {
  const { t } = useLanguage();
  const up = t.ultraLight;

  const modsText = availability.missingModNames.join(' / ');
  const description =
    availability.reason === 'manual-disabled'
      ? up.inactiveManualDesc.replace('{module}', moduleLabel)
      : up.inactiveMissingModDesc
          .replace('{module}', moduleLabel)
          .replace('{mods}', modsText || moduleLabel);

  return (
    <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-3.5 bg-obsidian-bg">
      <div className="w-11 h-11 rounded-xl bg-obsidian-card border border-obsidian-border flex items-center justify-center text-amber-400">
        <Lock className="w-5 h-5" />
      </div>

      <div className="space-y-1 max-w-sm">
        <div className="inline-flex items-center gap-2">
          <span className="text-sm font-bold text-nordic-text">{moduleLabel}</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
            {availability.reason === 'manual-disabled' ? up.inactiveBadgeManual : up.inactiveBadgeMissing}
          </span>
        </div>
        <p className="text-xs text-nordic-muted leading-relaxed">{description}</p>
        <p className="text-[11px] text-emerald-400/80">{up.inactiveZeroTaxHint}</p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        {availability.reason === 'missing-mod' && onOpenExplore && (
          <button
            type="button"
            onClick={() => onOpenExplore(availability.suggestedSearchQuery)}
            className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-obsidian-bg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{up.openExploreBtn}</span>
          </button>
        )}
        {onOpenCompatSettings && (
          <button
            type="button"
            onClick={onOpenCompatSettings}
            className="px-3 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Sliders className="w-3.5 h-3.5 text-emerald-400" />
            <span>{up.openCompatSettingsBtn}</span>
          </button>
        )}
      </div>
    </div>
  );
};
