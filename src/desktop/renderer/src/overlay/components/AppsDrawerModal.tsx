import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ArrowUpRight, Sparkles, Lock } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { HubPanelId, PanelId, PopoutPanelId } from '../layoutEngine.js';
import {
  OVERLAY_SUB_MODULES,
  type OverlaySubModuleId,
} from '../moduleRegistry.js';
import { resolveSubModuleAvailability } from '../compatResolver.js';
import type { CompatCapabilities, CompatSettingsConfig } from '../../../../overlay/protocol.js';

export interface AppsDrawerEntry {
  id: string;
  label: string;
  category: string;
  keywords: string[];
  locked?: boolean;
  popoutPanelId?: PopoutPanelId;
  onSelect: () => void;
  onPopout?: () => void;
}

interface AppsDrawerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPanel: (panelId: PanelId) => void;
  onOpenHubSubTab: (hubId: HubPanelId, subId: OverlaySubModuleId) => void;
  onTriggerQuickAction: (action: 'privacy-toggle' | 'perf-toggle' | 'reload-shaders' | 'radial-open') => void;
  compatCapabilities?: CompatCapabilities | null;
  compatSettings?: CompatSettingsConfig;
}

export const AppsDrawerModal: React.FC<AppsDrawerModalProps> = ({
  isOpen,
  onClose,
  onOpenPanel,
  onOpenHubSubTab,
  onTriggerQuickAction,
  compatCapabilities,
  compatSettings,
}) => {
  const { t } = useLanguage();
  const oh = t.overlayHubs;
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const entries: AppsDrawerEntry[] = useMemo(() => {
    const subLabels: Record<OverlaySubModuleId, string> = {
      recorder: oh.subRecorder,
      screenshots: oh.subScreenshots,
      'mod-menu': oh.subModMenu,
      'shader-settings': oh.subShaders,
      'resource-packs': oh.subResourcePacks,
      litematica: oh.subLitematica,
      'keybind-conflicts': oh.subKeybinds,
      'music-player': oh.subMusic,
      'simple-voice-chat': oh.subSimpleVoice,
      'server-info': oh.subServerInfo,
      'chat-history': oh.subChatHistory,
      waypoints: oh.subWaypoints,
      'perf-mode': oh.subPerfMode,
      'stream-chat': oh.subStreamChat,
      'lag-finder': oh.subLagFinder,
    };

    const hubNames: Record<HubPanelId, string> = {
      'hub-media': oh.hubMediaTitle,
      'hub-game': oh.hubGameTitle,
      'hub-social': oh.hubSocialTitle,
      'hub-world': oh.hubWorldTitle,
      'hub-perf': oh.hubPerfTitle,
    };

    const coreList: AppsDrawerEntry[] = [
      {
        id: 'panel-mods',
        label: t.topbar.mods,
        category: 'Mod Manager',
        keywords: ['mods', 'mod', 'install', 'toggle'],
        onSelect: () => onOpenPanel('mods'),
      },
      {
        id: 'panel-explore',
        label: t.topbar.explore,
        category: 'Mod Manager',
        keywords: ['explore', 'modrinth', 'search', 'download'],
        onSelect: () => onOpenPanel('explore'),
      },
      {
        id: 'panel-live',
        label: t.overlay.panelLiveTitle,
        category: 'Mod Manager',
        keywords: ['live', 'hotswap', 'relaunch', 'jbr'],
        onSelect: () => onOpenPanel('live'),
      },
      {
        id: 'panel-hud',
        label: t.overlay.panelHudTitle,
        category: 'System & HUD',
        keywords: ['hud', 'pinned', 'fps', 'telemetry'],
        onSelect: () => onOpenPanel('hud'),
      },
      {
        id: 'panel-bisect',
        label: t.topbar.diagnostics,
        category: 'System & HUD',
        keywords: ['diagnostics', 'crash', 'bisect', 'log'],
        onSelect: () => onOpenPanel('bisect'),
      },
      {
        id: 'panel-help',
        label: t.topbar.help || 'Help',
        category: 'System & HUD',
        keywords: ['help', 'guide', 'tour', 'companion'],
        onSelect: () => onOpenPanel('help'),
      },
      {
        id: 'panel-settings',
        label: t.topbar.settings || 'Settings',
        category: 'System & HUD',
        keywords: ['settings', 'config', 'keybind', 'tray'],
        onSelect: () => onOpenPanel('settings'),
      },
    ];

    const subEntries: AppsDrawerEntry[] = Object.values(OVERLAY_SUB_MODULES)
      .map((def) => {
        const avail = resolveSubModuleAvailability(def.id, compatCapabilities, compatSettings);
        if (!avail.visibleInUi) return null;
        return {
          id: `sub-${def.id}`,
          label: subLabels[def.id],
          category: hubNames[def.hubId],
          keywords: def.keywords,
          locked: !avail.active,
          popoutPanelId: avail.active ? def.popoutPanelId : undefined,
          onSelect: () => onOpenHubSubTab(def.hubId, def.id),
          onPopout: avail.active && def.popoutPanelId ? () => onOpenPanel(def.popoutPanelId!) : undefined,
        } as AppsDrawerEntry;
      })
      .filter((x): x is AppsDrawerEntry => x !== null);

    const shadersAvail = resolveSubModuleAvailability(
      'shader-settings',
      compatCapabilities,
      compatSettings
    );

    const quickActions: AppsDrawerEntry[] = [
      {
        id: 'qa-privacy',
        label: t.overlayRadial.actPrivacyToggle,
        category: 'Quick Action',
        keywords: ['privacy', 'streamer', 'censor', 'hide ip', 'coords'],
        onSelect: () => onTriggerQuickAction('privacy-toggle'),
      },
      {
        id: 'qa-perf',
        label: t.overlayRadial.actPerfToggle,
        category: 'Quick Action',
        keywords: ['performance', 'zero-lag', 'fps', 'blur'],
        onSelect: () => onTriggerQuickAction('perf-toggle'),
      },
      ...(shadersAvail.active
        ? [
            {
              id: 'qa-shaders',
              label: t.overlayRadial.actReloadShaders,
              category: 'Quick Action',
              keywords: ['reload', 'shader', 'iris', 'oculus'],
              onSelect: () => onTriggerQuickAction('reload-shaders'),
            },
          ]
        : []),
    ];

    return [...subEntries, ...coreList, ...quickActions];
  }, [compatCapabilities, compatSettings, oh, onOpenHubSubTab, onOpenPanel, onTriggerQuickAction, t]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.label.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [entries, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        setSelectedIndex((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (ev.key === 'Enter' && filtered[selectedIndex]) {
        ev.preventDefault();
        filtered[selectedIndex].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, filtered, selectedIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[9600] bg-black/65 backdrop-blur-sm flex items-start justify-center pt-16 p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#070B09]/95 border-2 border-emerald-primary/55 shadow-[0_24px_64px_rgba(0,0,0,0.95)] overflow-hidden flex flex-col max-h-[75vh]">
        <div className="px-3.5 py-2.5 border-b border-obsidian-border flex items-center gap-2.5">
          <Search className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={oh.appsPlaceholder}
            className="flex-1 bg-transparent text-xs text-nordic-text placeholder-nordic-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-obsidian-hover text-nordic-muted hover:text-nordic-text cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-nordic-muted">{oh.appsEmpty}</div>
          ) : (
            filtered.map((item, idx) => (
              <div
                key={item.id}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`px-3 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                  idx === selectedIndex
                    ? 'bg-emerald-tint border border-emerald-primary/45'
                    : 'border border-transparent hover:bg-obsidian-hover/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className="flex-1 text-left min-w-0 flex items-center gap-2 cursor-pointer"
                >
                  {item.locked ? (
                    <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-nordic-text truncate flex items-center gap-1.5">
                      <span className={item.locked ? 'opacity-70' : ''}>{item.label}</span>
                      {item.locked && (
                        <span className="text-[9px] font-mono px-1 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35">
                          {t.ultraLight.inactiveBadgeMissing}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-nordic-muted truncate">{item.category}</div>
                  </div>
                </button>

                {item.onPopout && (
                  <button
                    type="button"
                    onClick={() => {
                      item.onPopout?.();
                      onClose();
                    }}
                    className="px-2 py-1 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] text-emerald-300 flex items-center gap-1 cursor-pointer shrink-0"
                    title={oh.popoutTooltip}
                  >
                    <ArrowUpRight className="w-3 h-3" />
                    <span>{oh.popoutBtn}</span>
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-obsidian-border bg-obsidian-surface/75 flex items-center justify-between text-[10px] font-mono text-nordic-muted">
          <span>{oh.appsTitle}</span>
          <span>{oh.appsHint}</span>
        </div>
      </div>
    </div>
  );
};
