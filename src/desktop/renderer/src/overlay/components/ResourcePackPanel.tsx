import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image as ImageIcon,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  Plus,
  Minus,
  Check,
  Search,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { RuntimeResourcePackEntry } from '../../../../overlay/protocol.js';

interface ResourcePackPanelProps {
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

export const ResourcePackPanel: React.FC<ResourcePackPanelProps> = React.memo(({ onToast }) => {
  const { t } = useLanguage();
  const og = t.overlayGameHub;

  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [packs, setPacks] = useState<RuntimeResourcePackEntry[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false);

  const loadPacks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.api.gameHub.listResourcePacks();
      if (res?.success) {
        const list: RuntimeResourcePackEntry[] = Array.isArray(res.packs) ? res.packs : [];
        setLiveConnected(Boolean(res.live));
        setPacks(list);
        // Active packs displayed top-to-bottom (highest priority first)
        const activeIds = list
          .filter((p) => p.selected)
          .sort((a, b) => b.orderIndex - a.orderIndex)
          .map((p) => p.id);
        setSelectedOrder(activeIds);
        setDirty(false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPacks();
  }, [loadPacks]);

  const packMap = useMemo(() => {
    const map = new Map<string, RuntimeResourcePackEntry>();
    for (const p of packs) map.set(p.id, p);
    return map;
  }, [packs]);

  const qLower = query.trim().toLowerCase();

  const activeList = useMemo(() => {
    return selectedOrder
      .map((id) => packMap.get(id))
      .filter((p): p is RuntimeResourcePackEntry => Boolean(p))
      .filter((p) => !qLower || p.title.toLowerCase().includes(qLower) || p.id.toLowerCase().includes(qLower));
  }, [selectedOrder, packMap, qLower]);

  const availableList = useMemo(() => {
    const activeSet = new Set(selectedOrder);
    return packs
      .filter((p) => !activeSet.has(p.id))
      .filter((p) => !qLower || p.title.toLowerCase().includes(qLower) || p.id.toLowerCase().includes(qLower));
  }, [packs, selectedOrder, qLower]);

  const enablePack = (id: string) => {
    setSelectedOrder((prev) => {
      if (prev.includes(id)) return prev;
      return [id, ...prev];
    });
    setDirty(true);
  };

  const disablePack = (id: string) => {
    const info = packMap.get(id);
    if (info?.required) return;
    setSelectedOrder((prev) => prev.filter((item) => item !== id));
    setDirty(true);
  };

  const movePack = (id: string, delta: -1 | 1) => {
    setSelectedOrder((prev) => {
      const idx = prev.indexOf(id);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [removed] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, removed);
      return copy;
    });
    setDirty(true);
  };

  const handleApplyLive = async () => {
    setApplying(true);
    try {
      // Minecraft stores resourcePacks lowest-priority -> highest-priority; UI displays highest first
      const mcOrder = [...selectedOrder].reverse();
      const res = await window.api.gameHub.applyResourcePacks(mcOrder);
      if (res?.success) {
        setDirty(false);
        onToast('ok', res.live ? og.rpAppliedLive : og.rpSavedOffline);
        void loadPacks();
      } else {
        onToast('err', res?.error || og.rpApplyFailed);
      }
    } catch (err: any) {
      onToast('err', err?.message || og.rpApplyFailed);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden text-xs">
      <div className="p-2.5 border-b border-obsidian-border bg-obsidian-surface/65 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 text-nordic-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={og.rpSearchPlaceholder}
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-obsidian-bg border border-obsidian-border text-xs text-nordic-text placeholder:text-nordic-muted focus:outline-none focus:border-emerald-primary"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={applying || !dirty}
            onClick={() => void handleApplyLive()}
            className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-45 text-black font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>
              {applying ? og.applyingLabel : liveConnected ? og.rpApplyLiveBtn : og.rpSaveOfflineBtn}
            </span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPacks()}
            className="p-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
            title={og.refreshBtn}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 overflow-hidden">
        <div className="border-b md:border-b-0 md:border-r border-obsidian-border flex flex-col min-h-0 overflow-hidden">
          <div className="px-3 py-1.5 bg-obsidian-surface/50 border-b border-obsidian-border/70 flex items-center justify-between shrink-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              {og.rpActiveColumn} ({activeList.length})
            </span>
            <span className="text-[9px] font-mono text-nordic-muted">{og.rpPriorityHint}</span>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {activeList.map((pack) => {
              const fullIdx = selectedOrder.indexOf(pack.id);
              return (
              <div
                key={pack.id}
                className="p-2 rounded-lg bg-emerald-950/20 border border-emerald-500/35 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] font-mono text-emerald-400">#{fullIdx + 1}</span>
                    <span className="font-semibold text-nordic-text truncate">{pack.title}</span>
                    {!pack.compatible && (
                      <span title={og.rpIncompatibleWarn}>
                        <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                      </span>
                    )}
                    {pack.required && <Lock className="w-3 h-3 text-nordic-muted shrink-0" />}
                  </div>
                  {pack.description && (
                    <div className="text-[10px] text-nordic-muted truncate mt-0.5">{pack.description}</div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={fullIdx <= 0 || pack.fixedPosition}
                    onClick={() => movePack(pack.id, -1)}
                    className="p-1 rounded bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-35 border border-obsidian-border text-nordic-text cursor-pointer"
                    title="Up"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={fullIdx < 0 || fullIdx >= selectedOrder.length - 1 || pack.fixedPosition}
                    onClick={() => movePack(pack.id, 1)}
                    className="p-1 rounded bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-35 border border-obsidian-border text-nordic-text cursor-pointer"
                    title="Down"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={pack.required}
                    onClick={() => disablePack(pack.id)}
                    className="p-1 rounded bg-red-500/15 hover:bg-red-500/25 disabled:opacity-30 border border-red-500/35 text-red-300 cursor-pointer"
                    title="Disable"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col min-h-0 overflow-hidden">
          <div className="px-3 py-1.5 bg-obsidian-surface/50 border-b border-obsidian-border/70 shrink-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-nordic-muted">
              {og.rpAvailableColumn} ({availableList.length})
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {availableList.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center text-nordic-muted gap-2">
                <ImageIcon className="w-5 h-5 text-nordic-faint" />
                <span className="text-[11px]">{og.rpNoAvailable}</span>
              </div>
            ) : (
              availableList.map((pack) => (
                <div
                  key={pack.id}
                  className="p-2 rounded-lg bg-obsidian-surface/65 border border-obsidian-border flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-nordic-text truncate">{pack.title}</span>
                      {!pack.compatible && (
                        <span title={og.rpIncompatibleWarn}>
                          <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                        </span>
                      )}
                    </div>
                    {pack.description && (
                      <div className="text-[10px] text-nordic-muted truncate mt-0.5">{pack.description}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => enablePack(pack.id)}
                    className="px-2 py-1 rounded bg-emerald-tint hover:bg-emerald-500/25 border border-emerald-primary/45 text-emerald-300 font-semibold text-[10px] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{og.rpEnableBtn}</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

ResourcePackPanel.displayName = 'ResourcePackPanel';
