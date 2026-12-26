import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Search,
  FolderOpen,
  Copy,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';

interface ScreenshotItem {
  fileName: string;
  fullPath: string;
  sizeBytes: number;
  mtimeMs: number;
  createdAt: string;
}

interface ScreenshotGalleryPanelProps {
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
  initialPreviewFile?: string | null;
  onClearInitialPreview?: () => void;
}

export const ScreenshotGalleryPanel: React.FC<ScreenshotGalleryPanelProps> = ({
  onToast,
  initialPreviewFile,
  onClearInitialPreview,
}) => {
  const { t } = useLanguage();
  const om = t.overlayMedia;

  const [items, setItems] = useState<ScreenshotItem[]>([]);
  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [thumbCache, setThumbCache] = useState<Record<string, string>>({});
  const attemptedThumbsRef = useRef<Set<string>>(new Set());
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.api.screenshots.list({ query, dateFilter });
      setItems(Array.isArray(res?.items) ? res.items : []);
    } finally {
      setLoading(false);
    }
  }, [query, dateFilter]);

  useEffect(() => {
    void loadList();
    const unsub = window.api.screenshots.onAdded(() => {
      void loadList();
    });
    return () => unsub();
  }, [loadList]);

  useEffect(() => {
    // Lazy-load thumbnails for the top 24 visible screenshots to cap memory usage
    let cancelled = false;
    const toLoad = items.slice(0, 24).filter((it) => !attemptedThumbsRef.current.has(it.fileName));
    if (toLoad.length === 0) return;

    for (const it of toLoad) {
      attemptedThumbsRef.current.add(it.fileName);
    }

    void (async () => {
      for (const it of toLoad) {
        if (cancelled) break;
        try {
          const res = await window.api.screenshots.readDataUrl(it.fileName);
          if (!cancelled && res.success && res.dataUrl) {
            setThumbCache((prev) => ({ ...prev, [it.fileName]: res.dataUrl! }));
          }
        } catch {
          attemptedThumbsRef.current.delete(it.fileName);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [items]);

  const activePreview = previewIndex !== null ? items[previewIndex] : null;

  useEffect(() => {
    if (!activePreview) return;
    const fileName = activePreview.fileName;
    if (thumbCache[fileName] || attemptedThumbsRef.current.has(fileName)) return;
    attemptedThumbsRef.current.add(fileName);
    let cancelled = false;
    void window.api.screenshots
      .readDataUrl(fileName)
      .then((res: any) => {
        if (!cancelled && res?.success && res.dataUrl) {
          setThumbCache((prev) => ({ ...prev, [fileName]: res.dataUrl! }));
        }
      })
      .catch(() => {
        attemptedThumbsRef.current.delete(fileName);
      });
    return () => {
      cancelled = true;
    };
  }, [activePreview, thumbCache]);

  useEffect(() => {
    if (previewIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPreviewIndex(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewIndex]);

  useEffect(() => {
    if (!initialPreviewFile || items.length === 0) return;
    const idx = items.findIndex((i) => i.fileName === initialPreviewFile);
    if (idx >= 0) {
      setPreviewIndex(idx);
      onClearInitialPreview?.();
    }
  }, [initialPreviewFile, items, onClearInitialPreview]);

  const handleCopy = async (fileName: string) => {
    try {
      const res = await window.api.screenshots.copyToClipboard(fileName);
      if (res.success) {
        onToast('ok', om.ssCopiedToast);
      } else {
        onToast('err', res.error || 'Copy failed');
      }
    } catch (err: any) {
      onToast('err', err?.message || 'Copy failed');
    }
  };

  const handleDelete = async (fileName: string) => {
    try {
      const res = await window.api.screenshots.delete(fileName);
      if (res.success) {
        attemptedThumbsRef.current.delete(fileName);
        onToast('ok', om.ssDeletedToast.replace('{file}', fileName));
        setPreviewIndex(null);
        void loadList();
      } else {
        onToast('err', res.error || 'Delete failed');
      }
    } catch (err: any) {
      onToast('err', err?.message || 'Delete failed');
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden text-xs">
      <div className="p-3 border-b border-obsidian-border bg-obsidian-surface/70 flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[140px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-nordic-muted pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={om.ssSearchPlaceholder}
            className="w-full pl-8 pr-2.5 py-1.5 rounded bg-obsidian-card border border-obsidian-border text-xs text-nordic-text placeholder-nordic-muted focus:outline-none focus:border-emerald-primary"
          />
        </div>

        <div className="flex items-center gap-1">
          {(['all', 'today', '7d', '30d'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setDateFilter(f)}
              className={`px-2 py-1 rounded text-[10px] font-medium border cursor-pointer transition-colors ${
                dateFilter === f
                  ? 'bg-emerald-tint border-emerald-primary/45 text-emerald-300'
                  : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
              }`}
            >
              {f === 'all'
                ? om.ssFilterAll
                : f === 'today'
                ? om.ssFilterToday
                : f === '7d'
                ? om.ssFilter7d
                : om.ssFilter30d}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadList()}
          className="p-1.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={() => void window.api.screenshots.openFolder().catch(() => {})}
          className="px-2.5 py-1.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text flex items-center gap-1 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
          <span>{om.ssOpenFolder}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-nordic-muted gap-2 py-10">
            <Camera className="w-8 h-8 opacity-40" />
            <p className="text-xs max-w-xs">{om.ssEmpty}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-2.5">
            {items.map((item, idx) => (
              <div
                key={item.fileName}
                className="group rounded-lg overflow-hidden bg-obsidian-card border border-obsidian-border hover:border-emerald-primary/50 transition-colors flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setPreviewIndex(idx)}
                  className="aspect-video w-full bg-obsidian-bg overflow-hidden relative cursor-pointer"
                >
                  {thumbCache[item.fileName] ? (
                    <img
                      src={thumbCache[item.fileName]}
                      alt={item.fileName}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-nordic-muted text-[10px]">
                      ...
                    </div>
                  )}
                </button>
                <div className="p-2 flex items-center justify-between gap-1.5">
                  <span className="text-[10px] font-mono text-nordic-text truncate" title={item.fileName}>
                    {item.fileName}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopy(item.fileName)}
                      className="p-1 rounded hover:bg-obsidian-hover text-nordic-muted hover:text-emerald-400 cursor-pointer"
                      title={om.ssCopyBtn}
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.fileName)}
                      className="p-1 rounded hover:bg-red-500/20 text-nordic-muted hover:text-red-300 cursor-pointer"
                      title={om.ssDeleteBtn}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {activePreview &&
        previewIndex !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9650] bg-black/85 backdrop-blur-sm flex flex-col p-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="min-w-0">
                <div className="text-xs font-mono font-bold text-white truncate">
                  {activePreview.fileName}
                </div>
                <div className="text-[10px] text-nordic-muted">
                  {new Date(activePreview.mtimeMs).toLocaleString()} • {Math.round(activePreview.sizeBytes / 1024)} KB
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopy(activePreview.fileName)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{om.ssCopyBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(activePreview.fileName)}
                  className="px-2.5 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/35 border border-red-500/40 text-red-200 text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{om.ssDeleteBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewIndex(null)}
                  className="p-1.5 rounded-lg bg-obsidian-card border border-obsidian-border text-nordic-text hover:bg-obsidian-hover cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center relative py-3">
              {previewIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setPreviewIndex(previewIndex - 1)}
                  className="absolute left-2 p-2 rounded-full bg-obsidian-card/90 border border-obsidian-border text-white hover:border-emerald-primary cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {thumbCache[activePreview.fileName] ? (
                <img
                  src={thumbCache[activePreview.fileName]}
                  alt={activePreview.fileName}
                  className="max-w-full max-h-full object-contain rounded-lg border border-white/15 shadow-2xl"
                />
              ) : (
                <div className="text-xs text-nordic-muted">...</div>
              )}
              {previewIndex < items.length - 1 && (
                <button
                  type="button"
                  onClick={() => setPreviewIndex(previewIndex + 1)}
                  className="absolute right-2 p-2 rounded-full bg-obsidian-card/90 border border-obsidian-border text-white hover:border-emerald-primary cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
