import React, { useEffect, useState } from 'react';
import {
  Video,
  History,
  BookmarkPlus,
  Camera,
  ShieldAlert,
  MicOff,
  Sparkles,
  Grid,
  Gauge,
  Boxes,
  Film,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { RadialActionId } from '../../../../overlay/protocol.js';

interface RadialQuickWheelProps {
  isOpen: boolean;
  slots: RadialActionId[];
  keybindLabel?: string;
  flashbackActive?: boolean;
  onExecute: (action: RadialActionId) => void;
  onCancel: () => void;
}

const WHEEL_RADIUS = 152;

export const RadialQuickWheel: React.FC<RadialQuickWheelProps> = ({
  isOpen,
  slots,
  keybindLabel = 'Alt+Q',
  flashbackActive = false,
  onExecute,
  onCancel,
}) => {
  const { t } = useLanguage();
  const or = t.overlayRadial;
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const effectiveSlots = slots.slice(0, 8);

  useEffect(() => {
    if (!isOpen) {
      setHoveredIdx(null);
      return;
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const getActionMeta = (id: RadialActionId): { label: string; icon: React.ReactNode } => {
    switch (id) {
      case 'record-toggle':
        return {
          label: flashbackActive ? or.actFlashbackRecord : or.actRecordToggle,
          icon: <Video className="w-4 h-4" />,
        };
      case 'save-replay':
        return {
          label: flashbackActive ? or.actFlashbackMarker : or.actSaveReplay,
          icon: flashbackActive ? <BookmarkPlus className="w-4 h-4" /> : <History className="w-4 h-4" />,
        };
      case 'screenshot': return { label: or.actScreenshot, icon: <Camera className="w-4 h-4" /> };
      case 'privacy-toggle': return { label: or.actPrivacyToggle, icon: <ShieldAlert className="w-4 h-4" /> };
      case 'mute-svc': return { label: or.actMuteSvc, icon: <MicOff className="w-4 h-4" /> };
      case 'reload-shaders': return { label: or.actReloadShaders, icon: <Sparkles className="w-4 h-4" /> };
      case 'open-apps': return { label: or.actOpenApps, icon: <Grid className="w-4 h-4" /> };
      case 'perf-toggle': return { label: or.actPerfToggle, icon: <Gauge className="w-4 h-4" /> };
      case 'open-mods': return { label: or.actOpenMods, icon: <Boxes className="w-4 h-4" /> };
      case 'open-media': return { label: or.actOpenMedia, icon: <Film className="w-4 h-4" /> };
      default: return { label: String(id), icon: <Grid className="w-4 h-4" /> };
    }
  };

  const hoveredAction = hoveredIdx !== null ? effectiveSlots[hoveredIdx] : null;
  const hoveredMeta = hoveredAction ? getActionMeta(hoveredAction) : null;

  return (
    <div
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onCancel();
      }}
      className="fixed inset-0 z-[9700] bg-black/45 backdrop-blur-[2px] flex items-center justify-center select-none"
    >
      <div className="relative w-[360px] h-[360px] flex items-center justify-center">
        <div className="absolute inset-4 rounded-full bg-[#070B09]/82 border-2 border-emerald-primary/45 shadow-[0_0_60px_rgba(0,0,0,0.9)]" />

        {effectiveSlots.map((actionId, idx) => {
          const slotCount = Math.max(1, effectiveSlots.length);
          const angleRad = (idx * Math.PI * 2) / slotCount - Math.PI / 2;
          const x = Math.cos(angleRad) * (WHEEL_RADIUS - 34);
          const y = Math.sin(angleRad) * (WHEEL_RADIUS - 34);
          const meta = getActionMeta(actionId);
          const active = hoveredIdx === idx;

          return (
            <button
              key={`${actionId}-${idx}`}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onClick={() => onExecute(actionId)}
              style={{
                transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)`,
              }}
              className={`absolute w-[74px] h-[64px] rounded-xl border flex flex-col items-center justify-center gap-1 px-1 transition-all cursor-pointer ${
                active
                  ? 'bg-emerald-primary text-black border-emerald-300 scale-110 shadow-[0_0_24px_rgba(16,185,129,0.55)] z-20'
                  : 'bg-obsidian-card/90 text-nordic-text border-obsidian-border hover:border-emerald-primary/50 z-10'
              }`}
            >
              {meta.icon}
              <span className="text-[9px] font-bold leading-tight text-center line-clamp-2">
                {meta.label}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onCancel}
          className="relative z-30 w-24 h-24 rounded-full bg-obsidian-surface/95 border-2 border-emerald-primary/60 flex flex-col items-center justify-center text-center px-2 shadow-2xl cursor-pointer"
        >
          <span className="text-[10px] font-bold text-emerald-300 leading-tight">
            {hoveredMeta ? hoveredMeta.label : or.centerCancel}
          </span>
          <span className="text-[9px] font-mono text-nordic-muted mt-0.5">
            {hoveredMeta ? or.centerHint : keybindLabel}
          </span>
        </button>
      </div>
    </div>
  );
};
