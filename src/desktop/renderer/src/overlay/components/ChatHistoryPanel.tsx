import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Copy,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type {
  ChatHistoryConfig,
  ChatHistoryEntry,
  PrivacyGuardConfig,
} from '../../../../overlay/protocol.js';

interface ChatHistoryPanelProps {
  privacyGuard: PrivacyGuardConfig;
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

type FilterMode = 'all' | 'player' | 'system' | 'mentioned' | 'whisper';

function formatClock(ms: number): string {
  try {
    const d = new Date(ms);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '--:--';
  }
}

export const ChatHistoryPanel: React.FC<ChatHistoryPanelProps> = ({
  privacyGuard,
  onToast,
}) => {
  const { t } = useLanguage();
  const w = t.overlayWorldHub;
  const [entries, setEntries] = useState<ChatHistoryEntry[]>([]);
  const [config, setConfig] = useState<ChatHistoryConfig>({
    mentionAlertEnabled: true,
    mentionKeywords: [],
  });
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeWorldKey, setActiveWorldKey] = useState('');
  const [activeWorldLabel, setActiveWorldLabel] = useState('');
  const [selectedWorldKey, setSelectedWorldKey] = useState('');
  const selectedWorldKeyRef = useRef(selectedWorldKey);
  selectedWorldKeyRef.current = selectedWorldKey;
  const [availableWorlds, setAvailableWorlds] = useState<Array<{ worldKey: string; worldLabel: string; count: number }>>([]);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [keywordDraft, setKeywordDraft] = useState('');

  const loadHistory = useCallback(async (worldKey?: string) => {
    setLoading(true);
    try {
      const res = await window.api.worldHub.getChatHistory(worldKey);
      setConnected(Boolean(res?.connected));
      if (res?.entries) setEntries(res.entries);
      if (res?.config) setConfig(res.config);
      setActiveWorldKey(res?.activeWorldKey || '');
      setActiveWorldLabel(res?.activeWorldLabel || '');
      setSelectedWorldKey(res?.selectedWorldKey || res?.activeWorldKey || '');
      setAvailableWorlds(res?.availableWorlds || []);
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    const unsubMsg = window.api.worldHub.onChatMessage((entry: ChatHistoryEntry) => {
      setEntries((prev) => {
        const curSelected = selectedWorldKeyRef.current;
        if (entry.worldKey && curSelected && entry.worldKey !== curSelected) {
          return prev;
        }
        if (prev.some((e) => e.id === entry.id)) return prev;
        return [...prev, entry].slice(-250);
      });
    });
    const unsubCtx = window.api.worldHub.onWorldContextChanged(() => {
      void loadHistory();
    });
    return () => {
      unsubMsg();
      unsubCtx();
    };
  }, [loadHistory]);

  const censor = privacyGuard.enabled && privacyGuard.censorChatAndPlayers;

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter === 'mentioned' && !e.mentioned) return false;
      if (filter === 'player' && e.category !== 'player') return false;
      if (filter === 'system' && e.category !== 'system') return false;
      if (filter === 'whisper' && e.category !== 'whisper') return false;
      if (q && !e.text.toLowerCase().includes(q) && !(e.sender || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [entries, filter, query]);

  const mentionCount = useMemo(() => entries.filter((e) => e.mentioned).length, [entries]);

  const updateChatConfig = async (patch: Partial<ChatHistoryConfig>) => {
    const optimistic = { ...config, ...patch };
    setConfig(optimistic);
    try {
      const res = await window.api.worldHub.updateChatConfig(patch);
      if (res?.config) setConfig(res.config);
    } catch {}
  };

  const handleAddKeyword = () => {
    const clean = keywordDraft.trim();
    if (!clean) return;
    const next = Array.from(new Set([...config.mentionKeywords, clean])).slice(0, 16);
    setKeywordDraft('');
    void updateChatConfig({ mentionKeywords: next });
  };

  const handleRemoveKeyword = (kw: string) => {
    void updateChatConfig({
      mentionKeywords: config.mentionKeywords.filter((k) => k !== kw),
    });
  };

  const handleClear = async () => {
    setEntries([]);
    try {
      await window.api.worldHub.clearChatHistory(selectedWorldKey || undefined);
      onToast('ok', w.chatClearedToast);
    } catch {
      onToast('err', w.chatClearedToast);
    }
  };

  const handleCopyLine = (text: string) => {
    if (censor) return;
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        onToast('ok', w.chatCopiedToast);
      })
      .catch(() => {});
  };

  return (
    <div className="h-full flex flex-col overflow-hidden p-3.5 gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="text-xs font-bold text-nordic-text">{w.chatTitle}</h2>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted">
            {entries.length}/250
          </span>
          {activeWorldKey ? (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 truncate max-w-[160px]">
              {activeWorldLabel || activeWorldKey}
            </span>
          ) : availableWorlds.length > 0 ? (
            <select
              value={selectedWorldKey}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedWorldKey(next);
                void loadHistory(next);
              }}
              aria-label={w.chatScopeLabel}
              className="px-1.5 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-[10px] text-nordic-text max-w-[160px]"
            >
              {availableWorlds.map((aw) => (
                <option key={aw.worldKey} value={aw.worldKey}>
                  {aw.worldLabel} ({aw.count})
                </option>
              ))}
            </select>
          ) : null}
          {mentionCount > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300">
              @{mentionCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void updateChatConfig({ mentionAlertEnabled: !config.mentionAlertEnabled })}
            className={`px-2 py-1 rounded-md border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
              config.mentionAlertEnabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {config.mentionAlertEnabled ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
            <span>{w.chatMentionAlertLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadHistory(selectedWorldKey || undefined)}
            disabled={loading}
            className="p-1.5 rounded-md bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
            title={t.overlayGameHub.refreshBtn}
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => void handleClear()}
            className="p-1.5 rounded-md bg-obsidian-card hover:bg-red-500/20 border border-obsidian-border hover:border-red-500/40 text-nordic-muted hover:text-red-300 cursor-pointer"
            title={w.chatClearBtn}
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-[140px]">
          <Search className="w-3.5 h-3.5 text-nordic-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={w.chatSearchPlaceholder}
            className="w-full pl-8 pr-2.5 py-1 rounded-lg bg-obsidian-surface border border-obsidian-border text-[11px] text-nordic-text focus:outline-none focus:border-emerald-primary"
          />
        </div>

        <div className="flex items-center gap-1">
          {(
            [
              ['all', w.chatFilterAll],
              ['player', w.chatFilterPlayer],
              ['system', w.chatFilterSystem],
              ['mentioned', w.chatFilterMention],
              ['whisper', w.chatFilterWhisper],
            ] as [FilterMode, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-2 py-1 rounded-md border text-[10px] font-semibold cursor-pointer ${
                filter === id
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                  : 'bg-obsidian-surface border-obsidian-border text-nordic-muted hover:text-nordic-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-2.5 py-1.5 rounded-lg bg-obsidian-surface/70 border border-obsidian-border flex flex-wrap items-center gap-1.5 shrink-0">
        <span className="text-[10px] text-nordic-muted shrink-0">{w.chatKeywordsLabel}:</span>
        {config.mentionKeywords.map((kw) => (
          <span
            key={kw}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-mono text-amber-200"
          >
            <span>{kw}</span>
            <button
              type="button"
              onClick={() => handleRemoveKeyword(kw)}
              className="hover:text-red-300 cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </span>
        ))}
        <div className="flex items-center gap-1 ml-auto">
          <input
            type="text"
            value={keywordDraft}
            onChange={(e) => setKeywordDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddKeyword();
            }}
            placeholder={w.chatKeywordPlaceholder}
            className="w-28 px-2 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-[10px] text-nordic-text focus:outline-none focus:border-emerald-primary"
          />
          <button
            type="button"
            onClick={handleAddKeyword}
            className="p-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
        {!connected && entries.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-1.5">
            <MessageSquare className="w-6 h-6 text-nordic-muted" />
            <div className="text-xs font-semibold text-nordic-text">{w.notConnectedTitle}</div>
            <p className="text-[11px] text-nordic-muted max-w-xs">{w.notConnectedDesc}</p>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-1.5">
            <MessageSquare className="w-6 h-6 text-nordic-muted" />
            <div className="text-xs font-semibold text-nordic-text">{w.chatEmptyTitle}</div>
            <p className="text-[11px] text-nordic-muted max-w-xs">{w.chatEmptyDesc}</p>
          </div>
        ) : (
          filteredEntries.map((entry) => (
            <div
              key={entry.id}
              className={`px-2.5 py-1.5 rounded-lg border flex items-start justify-between gap-2 group ${
                entry.mentioned
                  ? 'bg-amber-500/12 border-amber-500/45'
                  : 'bg-obsidian-surface/60 border-obsidian-border'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] font-mono text-nordic-muted shrink-0">
                    {formatClock(entry.timestampMs)}
                  </span>
                  <span
                    className={`text-[9px] font-mono uppercase px-1 rounded ${
                      entry.category === 'whisper'
                        ? 'bg-purple-500/20 text-purple-300'
                        : entry.category === 'system'
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {entry.category}
                  </span>
                  {entry.mentioned && (
                    <span className="text-[9px] font-mono px-1 rounded bg-amber-500/25 text-amber-200 font-bold">
                      MENTION
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-nordic-text break-words leading-snug">
                  {censor ? '••••••••••••••••••••••••' : entry.text}
                </div>
              </div>

              {!censor && (
                <button
                  type="button"
                  onClick={() => handleCopyLine(entry.text)}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-obsidian-hover text-nordic-muted hover:text-nordic-text cursor-pointer shrink-0 transition-opacity"
                  title={w.copyBtn}
                >
                  <Copy className="w-3 h-3" />
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
