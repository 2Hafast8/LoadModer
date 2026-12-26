import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Search,
  RefreshCw,
  AlertTriangle,
  RotateCcw,
  Slash,
  ExternalLink,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { AnnotatedKeybindEntry, KeybindConflictReport } from '../../../../overlay/keybindService.js';

interface KeybindConflictsPanelProps {
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

const DOM_CODE_TO_KEY_NAME: Record<string, string> = {
  Space: 'key.keyboard.space',
  Tab: 'key.keyboard.tab',
  Enter: 'key.keyboard.enter',
  Backspace: 'key.keyboard.backspace',
  Insert: 'key.keyboard.insert',
  Delete: 'key.keyboard.delete',
  Home: 'key.keyboard.home',
  End: 'key.keyboard.end',
  PageUp: 'key.keyboard.page.up',
  PageDown: 'key.keyboard.page.down',
  ShiftLeft: 'key.keyboard.left.shift',
  ShiftRight: 'key.keyboard.right.shift',
  ControlLeft: 'key.keyboard.left.control',
  ControlRight: 'key.keyboard.right.control',
  AltLeft: 'key.keyboard.left.alt',
  AltRight: 'key.keyboard.right.alt',
  Backquote: 'key.keyboard.grave.accent',
  Minus: 'key.keyboard.minus',
  Equal: 'key.keyboard.equal',
  BracketLeft: 'key.keyboard.left.bracket',
  BracketRight: 'key.keyboard.right.bracket',
  Backslash: 'key.keyboard.backslash',
  Semicolon: 'key.keyboard.semicolon',
  Comma: 'key.keyboard.comma',
  Period: 'key.keyboard.period',
  Slash: 'key.keyboard.slash',
  ArrowUp: 'key.keyboard.up',
  ArrowDown: 'key.keyboard.down',
  ArrowLeft: 'key.keyboard.left',
  ArrowRight: 'key.keyboard.right',
};

function mapDomCodeToMcKeyName(code: string): string | null {
  if (DOM_CODE_TO_KEY_NAME[code]) return DOM_CODE_TO_KEY_NAME[code];
  if (/^Key[A-Z]$/.test(code)) return `key.keyboard.${code.slice(3).toLowerCase()}`;
  if (/^Digit[0-9]$/.test(code)) return `key.keyboard.${code.slice(5)}`;
  if (/^F([1-9]|1[0-2])$/.test(code)) return `key.keyboard.${code.toLowerCase()}`;
  return null;
}

export const KeybindConflictsPanel: React.FC<KeybindConflictsPanelProps> = React.memo(({ onToast }) => {
  const { t } = useLanguage();
  const og = t.overlayGameHub;

  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(false);
  const [controllingInstalled, setControllingInstalled] = useState(false);
  const [searchablesInstalled, setSearchablesInstalled] = useState(false);
  const [report, setReport] = useState<KeybindConflictReport>({
    total: 0,
    conflictGroupCount: 0,
    conflictingEntriesCount: 0,
    unboundCount: 0,
    entries: [],
  });
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'conflicts' | 'unbound'>('all');
  const [recordingName, setRecordingName] = useState<string | null>(null);

  const loadKeybinds = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.api.gameHub.listKeybinds();
      if (res?.success && res.report) {
        setLive(Boolean(res.live));
        setControllingInstalled(Boolean(res.controllingInstalled));
        setSearchablesInstalled(Boolean(res.searchablesInstalled));
        setReport(res.report);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeybinds();
  }, [loadKeybinds]);

  useEffect(() => {
    if (!recordingName) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.code === 'Escape') {
        setRecordingName(null);
        return;
      }
      const keyName = mapDomCodeToMcKeyName(ev.code);
      if (!keyName) return;
      const targetName = recordingName;
      setRecordingName(null);
      void window.api.gameHub
        .rebindKey({
          name: targetName,
          keyName,
          shift: ev.shiftKey,
          ctrl: ev.ctrlKey,
          alt: ev.altKey,
        })
        .then((res: any) => {
          if (res?.success) {
            onToast('ok', og.keybindsUpdatedToast);
            void loadKeybinds();
          } else {
            onToast('err', res?.error || og.keybindsUpdateFailed);
          }
        })
        .catch(() => {
          onToast('err', og.keybindsUpdateFailed);
        });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingName, loadKeybinds, onToast, og.keybindsUpdatedToast, og.keybindsUpdateFailed]);

  const visibleEntries = useMemo(() => {
    let list: AnnotatedKeybindEntry[] = report.entries;
    if (filterMode === 'conflicts') {
      list = list.filter((e) => e.conflictCount > 1);
    } else if (filterMode === 'unbound') {
      list = list.filter((e) => e.unbound);
    }
    const raw = query.trim().toLowerCase();
    if (!raw) return list;
    const tokens = raw.split(/\s+/).filter(Boolean);
    return list.filter((entry) => {
      const label = (entry.label || '').toLowerCase();
      const name = (entry.name || '').toLowerCase();
      const cat = `${entry.categoryLabel || ''} ${entry.category || ''}`.toLowerCase();
      const key = `${entry.keyLabel || ''} ${entry.keyName || ''}`.toLowerCase();
      return tokens.every((tok) => {
        if (tok.startsWith('@') && tok.length > 1) return cat.includes(tok.slice(1));
        if (tok.startsWith('#') && tok.length > 1) return key.includes(tok.slice(1));
        return label.includes(tok) || name.includes(tok) || cat.includes(tok) || key.includes(tok);
      });
    });
  }, [report.entries, filterMode, query]);

  const handleUnbind = async (name: string) => {
    try {
      const res = await window.api.gameHub.rebindKey({ name, unbound: true });
      if (res?.success) {
        onToast('ok', og.keybindsUpdatedToast);
        void loadKeybinds();
      } else {
        onToast('err', res?.error || og.keybindsUpdateFailed);
      }
    } catch (err: any) {
      onToast('err', err?.message || og.keybindsUpdateFailed);
    }
  };

  const handleReset = async (name: string) => {
    try {
      const res = await window.api.gameHub.rebindKey({ name, resetDefault: true });
      if (res?.success) {
        onToast('ok', og.keybindsUpdatedToast);
        void loadKeybinds();
      } else {
        onToast('err', res?.error || og.keybindsUpdateFailed);
      }
    } catch (err: any) {
      onToast('err', err?.message || og.keybindsUpdateFailed);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden text-xs">
      <div className="p-2.5 border-b border-obsidian-border bg-obsidian-surface/65 space-y-2 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Keyboard className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-bold text-nordic-text">{og.keybindsTitle}</span>
            {report.conflictGroupCount > 0 && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/45 text-amber-300 inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                {report.conflictingEntriesCount} {og.keybindsConflictsBadge}
              </span>
            )}
            {controllingInstalled && (
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                Controlling
              </span>
            )}
            {searchablesInstalled && (
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-300">
                Searchables
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {live && (
              <button
                type="button"
                onClick={() => void window.api.gameHub.openControlsScreen().catch(() => {})}
                className="px-2.5 py-1 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] font-semibold text-emerald-300 flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                <span>{og.keybindsOpenControlsBtn}</span>
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadKeybinds()}
              className="p-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
              title={og.refreshBtn}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[170px]">
            <Search className="w-3.5 h-3.5 text-nordic-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={og.keybindsSearchPlaceholder}
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-obsidian-bg border border-obsidian-border text-xs text-nordic-text placeholder:text-nordic-muted focus:outline-none focus:border-emerald-primary"
            />
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all' as const, label: `${og.filterAll} (${report.total})` },
                { id: 'conflicts' as const, label: `${og.keybindsFilterConflicts} (${report.conflictingEntriesCount})` },
                { id: 'unbound' as const, label: `${og.keybindsFilterUnbound} (${report.unboundCount})` },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilterMode(btn.id)}
                className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                  filterMode === btn.id
                    ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        {visibleEntries.length === 0 ? (
          <div className="p-6 text-center text-[11px] text-nordic-muted">
            {loading ? og.loadingLabel : og.keybindsEmpty}
          </div>
        ) : (
          visibleEntries.map((entry) => {
            const hasConflict = entry.conflictCount > 1;
            const isRecording = recordingName === entry.name;
            return (
              <div
                key={entry.name}
                className={`px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${
                  hasConflict
                    ? 'bg-amber-950/20 border-amber-500/45'
                    : 'bg-obsidian-surface/65 border-obsidian-border'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-nordic-text truncate">{entry.label}</span>
                    <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-obsidian-bg border border-obsidian-border text-nordic-muted truncate max-w-[140px]">
                      {entry.categoryLabel}
                    </span>
                  </div>
                  {hasConflict && (
                    <div className="text-[10px] text-amber-300 mt-0.5 truncate">
                      {og.keybindsConflictWith.replace('{peers}', entry.conflictsWith.slice(0, 3).join(', '))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!live}
                    onClick={() => setRecordingName(isRecording ? null : entry.name)}
                    className={`px-2.5 py-1 rounded border text-[10px] font-mono font-bold cursor-pointer disabled:opacity-50 ${
                      isRecording
                        ? 'bg-emerald-primary text-black border-emerald-primary'
                        : hasConflict
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : entry.unbound
                        ? 'bg-obsidian-bg border-obsidian-border text-nordic-faint'
                        : 'bg-obsidian-card border-obsidian-border text-nordic-text hover:border-emerald-primary/50'
                    }`}
                  >
                    {isRecording ? og.keybindsPressKey : entry.keyLabel}
                  </button>
                  {live && !entry.unbound && (
                    <button
                      type="button"
                      onClick={() => void handleUnbind(entry.name)}
                      className="p-1 rounded bg-obsidian-card hover:bg-red-500/20 border border-obsidian-border text-nordic-muted hover:text-red-300 cursor-pointer"
                      title={og.keybindsUnbindBtn}
                    >
                      <Slash className="w-3 h-3" />
                    </button>
                  )}
                  {live && !entry.isDefault && (
                    <button
                      type="button"
                      onClick={() => void handleReset(entry.name)}
                      className="p-1 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
                      title={og.resetBtn}
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
});

KeybindConflictsPanel.displayName = 'KeybindConflictsPanel';
