import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  RefreshCw,
  Trash2,
  Package,
  CheckCircle2,
  HardDrive,
  AlertCircle,
  ArrowUpCircle,
  Sparkles,
  Palette,
  Boxes,
  FolderOpen,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  FolderTree,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';
import { CustomSelect } from '../components/CustomSelect.js';

interface ModItem {
  name: string;
  fileName: string;
  subfolder?: string;
  enabled: boolean;
  size: number;
  formattedSize: string;
}

interface PackItem {
  fileName: string;
  size: number;
  formattedSize: string;
}

interface UpdateItem {
  currentFile: string;
  nextVersion: string;
  nextFileName: string;
  size: number;
}

interface PendingRelaunchOp {
  id: string;
  action: 'toggle' | 'remove';
  modsDir: string;
  fileName: string;
  enable?: boolean;
  createdAt: string;
}

interface ModsViewProps {
  onGoToExplore?: () => void;
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const ModsView: React.FC<ModsViewProps> = ({ onGoToExplore }) => {
  const { t } = useLanguage();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const relaunchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [assetType, setAssetType] = useState<'mods' | 'shaders' | 'resourcepacks'>('mods');
  const [mods, setMods] = useState<ModItem[]>([]);
  const [packs, setPacks] = useState<PackItem[]>([]);
  const [updates, setUpdates] = useState<Record<string, UpdateItem>>({});
  const [loading, setLoading] = useState(true);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updatingAll, setUpdatingAll] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled' | 'updates'>('all');
  const [storageUsage, setStorageUsage] = useState('0 B');
  const [activeCount, setActiveCount] = useState(0);
  const [actionMessage, setActionMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // New Features: Modpack Mode, Sorting & Pagination
  const [isModpackMode, setIsModpackMode] = useState(false);
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('loadmoder_include_subfolders');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [sortBy, setSortBy] = useState<'name-asc' | 'name-desc' | 'size-desc' | 'size-asc'>('name-asc');
  const [pageSize, setPageSize] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // In-app Delete Confirmation Modal (solves search bar freeze bug completely)
  const [deleteTarget, setDeleteTarget] = useState<{ fileName: string; type: 'mod' | 'shader' | 'resourcepack' } | null>(null);
  const [deletingFile, setDeletingFile] = useState(false);
  const [confirmUpdateAllOpen, setConfirmUpdateAllOpen] = useState(false);
  const [pendingOps, setPendingOps] = useState<PendingRelaunchOp[]>([]);
  const [relaunching, setRelaunching] = useState(false);

  const assetTypeName = useMemo(() => {
    if (assetType === 'mods') return t.topbar.mods;
    if (assetType === 'shaders') return t.mods.tabShaders;
    return t.mods.tabResourcepacks;
  }, [assetType, t]);

  const fetchMods = async () => {
    setLoading(true);
    try {
      const instData = await window.api.instances.getAll();
      setIsModpackMode(instData?.active?.mode === 'modpack');

      if (assetType === 'mods') {
        const data = await window.api.mods.list(undefined, includeSubfolders);
        setMods(data.items ?? []);
        setActiveCount(data.activeCount ?? 0);
        setStorageUsage(data.storageUsage ?? '0 B');
      } else {
        const folderName = assetType === 'shaders' ? 'shaderpacks' : 'resourcepacks';
        const items = await window.api.mods.listPacks(folderName);
        const packList: PackItem[] = items ?? [];
        setPacks(packList);
        const totalBytes = packList.reduce((sum, p) => sum + (p.size || 0), 0);
        setStorageUsage(formatByteSize(totalBytes));
      }
    } catch (err: any) {
      console.error('Failed to load assets:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMods();
    const unsubscribe = window.api.mods.onChanged?.(() => {
      fetchMods();
    });
    return () => {
      unsubscribe?.();
    };
  }, [assetType, includeSubfolders]);

  useEffect(() => {
    let mounted = true;
    window.api.overlay
      ?.getStatus?.()
      .then((st: any) => {
        if (mounted && Array.isArray(st?.pendingLockedOps)) {
          setPendingOps(st.pendingLockedOps);
        }
      })
      .catch(() => {});

    const unsubOverlay = window.api.overlay?.onStatusChanged?.((st: any) => {
      if (Array.isArray(st?.pendingLockedOps)) {
        setPendingOps(st.pendingLockedOps);
        if (st.pendingLockedOps.length === 0) {
          setRelaunching(false);
          if (relaunchTimeoutRef.current) {
            clearTimeout(relaunchTimeoutRef.current);
            relaunchTimeoutRef.current = null;
          }
        }
      }
    });
    return () => {
      mounted = false;
      unsubOverlay?.();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      if (relaunchTimeoutRef.current) {
        clearTimeout(relaunchTimeoutRef.current);
        relaunchTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!confirmUpdateAllOpen && !deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteTarget && !deletingFile) {
        setDeleteTarget(null);
      } else if (confirmUpdateAllOpen) {
        setConfirmUpdateAllOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmUpdateAllOpen, deleteTarget, deletingFile]);

  const pendingByFile = useMemo(() => {
    const map = new Map<string, PendingRelaunchOp>();
    for (const op of pendingOps) {
      map.set(op.fileName.replace(/\\/g, '/').toLowerCase(), op);
    }
    return map;
  }, [pendingOps]);

  const handleCancelPendingOp = async (op: PendingRelaunchOp) => {
    try {
      const res = await window.api.overlay.cancelPendingOp(op.id);
      if (res?.success) {
        showNotification(t.relaunchQueue.cancelledNotice.replace('{file}', op.fileName));
      }
    } catch (err: any) {
      showNotification(err?.message || t.relaunchQueue.cancelFailedNotice, 'error');
    }
  };

  const handleRelaunchFromMods = async () => {
    if (relaunching) return;
    setRelaunching(true);
    if (relaunchTimeoutRef.current) {
      clearTimeout(relaunchTimeoutRef.current);
    }
    relaunchTimeoutRef.current = setTimeout(() => {
      setRelaunching(false);
      relaunchTimeoutRef.current = null;
    }, 22000);
    try {
      const res = await window.api.overlay.relaunchMinecraft();
      if (res?.success) {
        showNotification(t.relaunchQueue.applyingNotice.replace('{count}', String(pendingOps.length)));
      } else {
        if (relaunchTimeoutRef.current) {
          clearTimeout(relaunchTimeoutRef.current);
          relaunchTimeoutRef.current = null;
        }
        setRelaunching(false);
        showNotification(t.relaunchQueue.notConnectedNotice, 'error');
      }
    } catch (err: any) {
      if (relaunchTimeoutRef.current) {
        clearTimeout(relaunchTimeoutRef.current);
        relaunchTimeoutRef.current = null;
      }
      setRelaunching(false);
      showNotification(err?.message || t.relaunchQueue.relaunchFailedNotice, 'error');
    }
  };

  const handleToggleSubfolders = () => {
    setIncludeSubfolders((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('loadmoder_include_subfolders', String(next));
      } catch {}
      setUpdates({});
      if (statusFilter === 'updates') {
        setStatusFilter('all');
      }
      return next;
    });
  };

  // Reset page to 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, assetType, sortBy, pageSize]);

  const showNotification = (text: string, type: 'success' | 'error' = 'success') => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setActionMessage({ text, type });
    noticeTimerRef.current = setTimeout(() => {
      setActionMessage(null);
      noticeTimerRef.current = null;
    }, 3000);
  };

  const handleOpenFolder = async () => {
    try {
      const data = await window.api.instances.getAll();
      const active = data?.active;
      if (!active?.rootDir) {
        showNotification(t.mods.noActiveInstance, 'error');
        return;
      }
      let folderToOpen = active.modsDir;
      const baseDir =
        active.mode === 'modpack' && active.modsDir
          ? active.modsDir.substring(0, Math.max(active.modsDir.lastIndexOf('\\'), active.modsDir.lastIndexOf('/')))
          : active.rootDir;

      if (assetType === 'shaders') {
        folderToOpen = active.mode === 'modpack' ? `${baseDir}\\shaderpacks` : (active.shaderpacksDir || `${active.rootDir}\\shaderpacks`);
      } else if (assetType === 'resourcepacks') {
        folderToOpen = active.mode === 'modpack' ? `${baseDir}\\resourcepacks` : (active.resourcepacksDir || `${active.rootDir}\\resourcepacks`);
      }
      const res = await window.api.instances.openFolder(folderToOpen);
      if (!res.success && res.error) {
        showNotification(res.error, 'error');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  const handleToggle = async (mod: ModItem) => {
    const normKey = mod.fileName.replace(/\\/g, '/').toLowerCase();
    const queuedOp = pendingByFile.get(normKey);
    if (queuedOp && queuedOp.action === 'toggle' && queuedOp.enable === false) {
      await handleCancelPendingOp(queuedOp);
      return;
    }

    const nextState = !mod.enabled;
    try {
      const res: any = await window.api.mods.toggle(mod.fileName, nextState);
      if (res.success) {
        if (!res.queuedForRelaunch && !res.cancelledPendingOp) {
          setMods((prev) =>
            prev.map((m) =>
              m.fileName === mod.fileName
                ? {
                    ...m,
                    enabled: nextState,
                    fileName: nextState
                      ? m.fileName.replace(/\.disabled$/, '')
                      : `${m.fileName}.disabled`,
                  }
                : m
            )
          );
          setActiveCount((c) => (nextState ? c + 1 : Math.max(0, c - 1)));
        }
        const msg =
          res.message ||
          (nextState
            ? t.mods.statusEnabled.replace('{name}', mod.name)
            : t.mods.statusDisabled.replace('{name}', mod.name));
        showNotification(msg);
      } else {
        showNotification(res.error ?? t.mods.toggleFailed, 'error');
        fetchMods();
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
      fetchMods();
    }
  };

  const initiateDelete = (fileName: string) => {
    const type = assetType === 'mods' ? 'mod' : assetType === 'shaders' ? 'shader' : 'resourcepack';
    setDeleteTarget({ fileName, type });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingFile(true);
    try {
      const res: any = await window.api.mods.remove(deleteTarget.fileName, true, undefined, deleteTarget.type);
      if (res.success) {
        showNotification(res.message || t.mods.deleteSuccess.replace('{file}', deleteTarget.fileName));
        if (!res.queuedForRelaunch) {
          if (deleteTarget.type === 'mod') {
            const removedMod = mods.find((m) => m.fileName === deleteTarget.fileName);
            setMods((prev) => prev.filter((m) => m.fileName !== deleteTarget.fileName));
            if (removedMod?.enabled) {
              setActiveCount((c) => Math.max(0, c - 1));
            }
          } else {
            setPacks((prev) => {
              const next = prev.filter((p) => p.fileName !== deleteTarget.fileName);
              const totalBytes = next.reduce((sum, p) => sum + (p.size || 0), 0);
              setStorageUsage(formatByteSize(totalBytes));
              return next;
            });
          }
        }
      } else {
        showNotification(res.error ?? t.mods.deleteFailed, 'error');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setDeletingFile(false);
      setDeleteTarget(null);
      // Restore search input focus smoothly without freezing
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  };

  const cancelDelete = () => {
    setDeleteTarget(null);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 50);
  };

  const handleCheckUpdates = async () => {
    if (isModpackMode) return;
    setCheckingUpdates(true);
    try {
      const res = await window.api.mods.checkUpdates(includeSubfolders);
      const list: UpdateItem[] = Array.isArray(res) ? res : (res?.updates ?? []);
      const map: Record<string, UpdateItem> = {};
      for (const item of list) {
        map[item.currentFile] = item;
      }
      setUpdates(map);

      if (list.length === 0) {
        const info = (!Array.isArray(res) && res?.gameVersion) ? ` (${res.gameVersion} • ${res.loader})` : '';
        showNotification(t.mods.allUpToDate.replace('{count}', String(mods.length)).replace('{info}', info));
      } else {
        showNotification(t.mods.updatesFound.replace('{count}', String(list.length)));
        setStatusFilter('updates');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleApplyUpdate = async (item: UpdateItem) => {
    try {
      const res = await window.api.mods.applyUpdate(item.currentFile);
      if (res.success) {
        showNotification(res.message || t.mods.updateSuccess.replace('{file}', item.nextFileName));
        setUpdates((prev) => {
          const next = { ...prev };
          delete next[item.currentFile];
          return next;
        });
        fetchMods();
      } else {
        showNotification(res.error ?? t.mods.updateFailed, 'error');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    }
  };

  const handleApplyAllUpdates = () => {
    if (isModpackMode) return;
    const updateCount = Object.keys(updates).length;
    if (updateCount === 0) return;
    setConfirmUpdateAllOpen(true);
  };

  const executeApplyAllUpdates = async () => {
    setConfirmUpdateAllOpen(false);
    setUpdatingAll(true);
    try {
      const res = await window.api.mods.applyAllUpdates(includeSubfolders);
      if (res.success) {
        showNotification(
          t.mods.updateAllSuccess.replace('{count}', String(res.updatedCount))
        );
        setUpdates({});
        if (statusFilter === 'updates') {
          setStatusFilter('all');
        }
        await fetchMods();
      } else {
        showNotification(res.error ?? t.mods.updateFailed, 'error');
      }
    } catch (err: any) {
      showNotification(err.message, 'error');
    } finally {
      setUpdatingAll(false);
    }
  };

  // Filter and Sort mods
  const filteredAndSortedMods = useMemo(() => {
    const list = mods.filter((m) => {
      const matchesSearch =
        m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.fileName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (m.subfolder ? m.subfolder.toLowerCase().includes(searchQuery.toLowerCase()) : false);
      if (!matchesSearch) return false;

      if (statusFilter === 'active') return m.enabled;
      if (statusFilter === 'disabled') return !m.enabled;
      if (statusFilter === 'updates') return !!updates[m.fileName];
      return true;
    });

    if (sortBy === 'name-asc') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === 'name-desc') {
      list.sort((a, b) => b.name.localeCompare(a.name));
    } else if (sortBy === 'size-desc') {
      list.sort((a, b) => b.size - a.size);
    } else if (sortBy === 'size-asc') {
      list.sort((a, b) => a.size - b.size);
    }

    return list;
  }, [mods, searchQuery, statusFilter, updates, sortBy]);

  // Filter and Sort packs
  const filteredAndSortedPacks = useMemo(() => {
    const list = packs.filter((p) =>
      p.fileName.toLowerCase().includes(searchQuery.toLowerCase())
    );

    if (sortBy === 'name-asc') {
      list.sort((a, b) => a.fileName.localeCompare(b.fileName));
    } else if (sortBy === 'name-desc') {
      list.sort((a, b) => b.fileName.localeCompare(a.fileName));
    } else if (sortBy === 'size-desc') {
      list.sort((a, b) => b.size - a.size);
    } else if (sortBy === 'size-asc') {
      list.sort((a, b) => a.size - b.size);
    }

    return list;
  }, [packs, searchQuery, sortBy]);

  // Pagination calculation
  const totalItems = assetType === 'mods' ? filteredAndSortedMods.length : filteredAndSortedPacks.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedMods = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredAndSortedMods.slice(start, start + pageSize);
  }, [filteredAndSortedMods, safeCurrentPage, pageSize]);

  const paginatedPacks = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredAndSortedPacks.slice(start, start + pageSize);
  }, [filteredAndSortedPacks, safeCurrentPage, pageSize]);

  const startItemIdx = totalItems === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endItemIdx = Math.min(safeCurrentPage * pageSize, totalItems);

  return (
    <div className="flex flex-col h-full bg-obsidian-bg">
      {/* Top Toolbar */}
      <div className="p-3.5 cq-pad-compact border-b border-obsidian-border bg-obsidian-surface flex flex-wrap items-center justify-between gap-2.5">
        {/* Asset Type Tabs */}
        <div className="flex items-center max-w-full">
          <div className="flex flex-wrap items-center bg-obsidian-card border border-obsidian-border rounded p-0.5 text-xs gap-0.5">
            <button
              onClick={() => setAssetType('mods')}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded cursor-pointer transition-colors ${
                assetType === 'mods'
                  ? 'bg-emerald-primary text-obsidian-bg font-semibold'
                  : 'text-nordic-muted hover:text-nordic-text'
              }`}
            >
              <Boxes className="w-3.5 h-3.5" />
              <span>{t.mods.tabMods}</span>
            </button>
            <button
              onClick={() => setAssetType('shaders')}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded cursor-pointer transition-colors ${
                assetType === 'shaders'
                  ? 'bg-emerald-primary text-obsidian-bg font-semibold'
                  : 'text-nordic-muted hover:text-nordic-text'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t.mods.tabShaders}</span>
            </button>
            <button
              onClick={() => setAssetType('resourcepacks')}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded cursor-pointer transition-colors ${
                assetType === 'resourcepacks'
                  ? 'bg-emerald-primary text-obsidian-bg font-semibold'
                  : 'text-nordic-muted hover:text-nordic-text'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>{t.mods.tabResourcepacks}</span>
            </button>
          </div>
        </div>

        {/* Search input */}
        <div data-tour="mods-search-input" className="relative flex-1 min-w-[160px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-nordic-muted pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.mods.searchPlaceholder.replace('{type}', assetTypeName)}
            className="w-full bg-obsidian-card border border-obsidian-border rounded pl-9 pr-3 py-1.5 text-xs text-nordic-text placeholder-nordic-muted focus:outline-none focus:border-emerald-primary transition-colors select-text"
          />
        </div>

        {/* Sort & Filter controls */}
        <div data-tour="mods-sort-pagination" className="flex flex-wrap items-center gap-2">
          <CustomSelect
            value={sortBy}
            onChange={(val) => setSortBy(val as any)}
            title={t.mods.sortBy}
            prefixIcon={<ArrowUpDown className="w-3.5 h-3.5 text-nordic-muted shrink-0" />}
            options={[
              { value: 'name-asc', label: t.mods.sortNameAsc },
              { value: 'name-desc', label: t.mods.sortNameDesc },
              { value: 'size-desc', label: t.mods.sortSizeDesc },
              { value: 'size-asc', label: t.mods.sortSizeAsc },
            ]}
          />

          {assetType === 'mods' && (
            <>
              <button
                type="button"
                onClick={handleToggleSubfolders}
                className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded border text-xs transition-colors cursor-pointer ${
                  includeSubfolders
                    ? 'bg-emerald-primary/15 border-emerald-primary/50 text-emerald-active font-semibold'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text hover:border-emerald-primary/40'
                }`}
                title={t.mods.includeSubfoldersTooltip}
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>{t.mods.includeSubfolders}</span>
              </button>

              {/* Status filter tabs */}
              <div className="flex flex-wrap items-center bg-obsidian-card border border-obsidian-border rounded p-0.5 text-xs gap-0.5 max-w-full">
                <button
                  onClick={() => setStatusFilter('all')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    statusFilter === 'all'
                      ? 'bg-emerald-primary text-obsidian-bg font-semibold'
                      : 'text-nordic-muted hover:text-nordic-text'
                  }`}
                >
                  {t.mods.filterAll} ({mods.length})
                </button>
                <button
                  onClick={() => setStatusFilter('active')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    statusFilter === 'active'
                      ? 'bg-emerald-primary text-obsidian-bg font-semibold'
                      : 'text-nordic-muted hover:text-nordic-text'
                  }`}
                >
                  {t.mods.filterActive} ({activeCount})
                </button>
                <button
                  onClick={() => setStatusFilter('disabled')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    statusFilter === 'disabled'
                      ? 'bg-emerald-primary text-obsidian-bg font-semibold'
                      : 'text-nordic-muted hover:text-nordic-text'
                  }`}
                >
                  {t.mods.filterDisabled} ({mods.length - activeCount})
                </button>
                {Object.keys(updates).length > 0 && !isModpackMode && (
                  <button
                    onClick={() => setStatusFilter('updates')}
                    className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                      statusFilter === 'updates'
                        ? 'bg-status-warning text-obsidian-bg font-semibold'
                        : 'text-status-warning hover:bg-status-warning/10'
                    }`}
                  >
                    {t.mods.filterUpdates.replace('{count}', String(Object.keys(updates).length))}
                  </button>
                )}
              </div>

              {/* Modpack Mode Guard: Hide Check Updates if in modpack mode */}
              {isModpackMode ? (
                <div
                  className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-mono font-medium cursor-help"
                  title={t.mods.modpackUpdateDisabled}
                >
                  <Package className="w-3.5 h-3.5 text-amber-400" />
                  <span>{t.mods.modpackModeBadge}</span>
                </div>
              ) : (
                <>
                  <button
                    onClick={handleCheckUpdates}
                    disabled={checkingUpdates || updatingAll}
                    className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded bg-obsidian-card border border-obsidian-border text-xs text-nordic-muted hover:text-nordic-text hover:border-emerald-primary/40 transition-colors cursor-pointer disabled:opacity-50"
                    title={t.mods.checkUpdatesTooltip}
                  >
                    <ArrowUpCircle className={`w-3.5 h-3.5 ${checkingUpdates ? 'animate-spin text-emerald-primary' : ''}`} />
                    <span>{t.mods.checkUpdates}</span>
                  </button>

                  {Object.keys(updates).length > 0 && (
                    <button
                      onClick={handleApplyAllUpdates}
                      disabled={updatingAll || checkingUpdates}
                      className="flex items-center space-x-1 px-2.5 py-1.5 rounded bg-status-warning/20 border border-status-warning/40 text-xs text-status-warning hover:bg-status-warning hover:text-obsidian-bg transition-colors cursor-pointer disabled:opacity-50 font-semibold"
                      title={t.mods.updateAllTooltip}
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${updatingAll ? 'animate-spin' : ''}`} />
                      <span>
                        {updatingAll
                          ? t.mods.updatingAll
                          : t.mods.updateAll.replace('{count}', String(Object.keys(updates).length))}
                      </span>
                    </button>
                  )}
                </>
              )}
            </>
          )}

          <button
            onClick={handleOpenFolder}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded bg-obsidian-card border border-obsidian-border text-xs text-nordic-muted hover:text-emerald-primary hover:border-emerald-primary/40 transition-colors cursor-pointer"
            title={t.mods.openFolderTooltip.replace('{type}', assetTypeName)}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{t.mods.openFolder}</span>
          </button>

          <button
            onClick={fetchMods}
            disabled={loading}
            className="p-1.5 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted hover:text-nordic-text hover:border-emerald-primary/40 transition-colors cursor-pointer"
            title={t.mods.refreshTooltip}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {actionMessage && (
        <div
          className={`px-4 py-2 text-xs flex items-center space-x-2 border-b ${
            actionMessage.type === 'success'
              ? 'bg-emerald-dark/30 border-emerald-primary text-emerald-active'
              : 'bg-status-danger/10 border-status-danger text-status-danger'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{actionMessage.text}</span>
        </div>
      )}

      {assetType === 'mods' && pendingOps.length > 0 && (
        <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/35 flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
              <RotateCw className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{t.relaunchQueue.bannerTitle.replace('{count}', String(pendingOps.length))}</span>
              <span className="text-[11px] font-normal text-amber-300/80">
                {t.relaunchQueue.bannerSub}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pendingOps.map((op) => {
                const isRemove = op.action === 'remove';
                return (
                  <span
                    key={op.id}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono border ${
                      isRemove
                        ? 'bg-red-500/15 border-red-500/35 text-red-200'
                        : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                    }`}
                  >
                    <span>{isRemove ? t.relaunchQueue.chipRemove : t.relaunchQueue.chipDisable}</span>
                    <span className="max-w-[200px] truncate">{op.fileName}</span>
                    <button
                      type="button"
                      onClick={() => handleCancelPendingOp(op)}
                      title={t.relaunchQueue.cancelTooltip}
                      className="hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            disabled={relaunching}
            onClick={handleRelaunchFromMods}
            className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-55 text-black font-bold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <RotateCw className={`w-3.5 h-3.5 ${relaunching ? 'animate-spin' : ''}`} />
            <span>
              {relaunching
                ? t.relaunchQueue.relaunchingBtn
                : t.relaunchQueue.applyBtn.replace('{count}', String(pendingOps.length))}
            </span>
          </button>
        </div>
      )}

      {/* Main Asset Table View */}
      <div data-tour="mods-card-list" className="flex-1 overflow-y-auto p-3.5 cq-pad-compact">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-48 space-y-2 text-nordic-muted">
            <RefreshCw className="w-6 h-6 animate-spin text-emerald-primary" />
            <span className="text-xs">{t.mods.scanning.replace('{type}', assetTypeName)}</span>
          </div>
        ) : assetType === 'mods' ? (
          filteredAndSortedMods.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-56 space-y-3 text-center">
              <Package className="w-10 h-10 text-nordic-muted/50" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-nordic-text">
                  {searchQuery ? t.mods.emptySearchTitle : t.mods.emptyModsTitle}
                </p>
                <p className="text-xs text-nordic-muted max-w-sm">
                  {searchQuery ? t.mods.emptySearchDesc : t.mods.emptyModsDesc}
                </p>
              </div>
              {!searchQuery && onGoToExplore && (
                <button
                  onClick={onGoToExplore}
                  className="mt-2 px-3 py-1.5 rounded bg-emerald-primary text-obsidian-bg text-xs font-semibold hover:bg-emerald-active transition-colors cursor-pointer"
                >
                  {t.mods.browseCatalogue}
                </button>
              )}
            </div>
          ) : (
            <div className="border border-obsidian-border rounded overflow-x-auto bg-obsidian-card">
              <table className="w-full table-fixed text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-obsidian-border bg-obsidian-surface text-nordic-muted font-mono uppercase text-[10px]">
                    <th className="py-2.5 px-2.5 w-12 text-center">{t.mods.colStatus}</th>
                    <th className="py-2.5 px-2.5">{t.mods.colName}</th>
                    <th className="py-2.5 px-2.5 w-28 text-center cq-hide-below-600">{t.mods.colUpdate}</th>
                    <th className="py-2.5 px-2.5 w-24 text-right cq-hide-below-600">{t.mods.colSize}</th>
                    <th className="py-2.5 px-2.5 w-16 text-center">{t.mods.colAction}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-obsidian-border">
                  {paginatedMods.map((mod) => {
                    const updateInfo = updates[mod.fileName];
                    const pendingOp = pendingByFile.get(mod.fileName.replace(/\\/g, '/').toLowerCase());
                    const isQueuedRemove = pendingOp?.action === 'remove';
                    const isQueuedDisable = pendingOp?.action === 'toggle' && pendingOp.enable === false;

                    return (
                      <tr
                        key={mod.fileName}
                        className={`transition-colors ${
                          isQueuedRemove
                            ? 'bg-red-500/5 hover:bg-red-500/10'
                            : isQueuedDisable
                            ? 'bg-amber-500/5 hover:bg-amber-500/10'
                            : 'hover:bg-obsidian-hover/50'
                        }`}
                      >
                        <td className="py-2 px-3 text-center">
                          <button
                            onClick={() => handleToggle(mod)}
                            disabled={isQueuedRemove}
                            className={`w-7 h-4 rounded-full transition-colors relative cursor-pointer disabled:opacity-40 ${
                              isQueuedDisable
                                ? 'bg-amber-500/60'
                                : mod.enabled
                                ? 'bg-emerald-primary'
                                : 'bg-nordic-muted/30'
                            }`}
                            title={
                              isQueuedDisable
                                ? t.relaunchQueue.toggleCancelDisableTooltip
                                : mod.enabled
                                ? t.mods.toggleDisable
                                : t.mods.toggleEnable
                            }
                          >
                            <div
                              className={`w-3 h-3 rounded-full bg-white absolute top-0.5 transition-transform ${
                                mod.enabled && !isQueuedDisable ? 'left-3.5' : 'left-0.5'
                              }`}
                            />
                          </button>
                        </td>

                        <td className="py-2 px-2.5 min-w-0">
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                              <span
                                className={`font-medium truncate max-w-full ${
                                  isQueuedRemove
                                    ? 'text-red-300 line-through'
                                    : isQueuedDisable
                                    ? 'text-amber-200 line-through'
                                    : mod.enabled
                                    ? 'text-nordic-text'
                                    : 'text-nordic-muted line-through'
                                }`}
                              >
                                {mod.name}
                              </span>
                              {mod.subfolder && (
                                <span className="px-1.5 py-0.5 rounded bg-obsidian-surface border border-obsidian-border text-[10px] font-mono text-emerald-primary shrink-0">
                                  {mod.subfolder}
                                </span>
                              )}
                              {isQueuedRemove && (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/40 text-[10px] font-mono text-red-300 shrink-0">
                                  {t.relaunchQueue.badgeQueuedRemove}
                                </span>
                              )}
                              {isQueuedDisable && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-mono text-amber-300 shrink-0">
                                  {t.relaunchQueue.badgeQueuedDisable}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-nordic-muted truncate">
                              {mod.fileName}
                            </span>
                            <div className="cq-show-below-600 items-center flex-wrap gap-1.5 mt-1 text-[10px] font-mono text-nordic-muted">
                              <span>{mod.formattedSize}</span>
                              {updateInfo && !isModpackMode && !isQueuedRemove && (
                                <button
                                  onClick={() => handleApplyUpdate(updateInfo)}
                                  disabled={updatingAll}
                                  className="px-1.5 py-0.5 rounded bg-status-warning/20 border border-status-warning/40 text-status-warning hover:bg-status-warning hover:text-obsidian-bg text-[10px] font-mono font-semibold transition-colors cursor-pointer disabled:opacity-50"
                                  title={t.mods.updateTo.replace('{version}', updateInfo.nextFileName)}
                                >
                                  ⬆ {updateInfo.nextVersion}
                                </button>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="py-2 px-2.5 text-center cq-hide-below-600">
                          {updateInfo && !isModpackMode && !isQueuedRemove ? (
                            <button
                              onClick={() => handleApplyUpdate(updateInfo)}
                              disabled={updatingAll}
                              className="px-2 py-0.5 rounded bg-status-warning/20 border border-status-warning/40 text-status-warning hover:bg-status-warning hover:text-obsidian-bg text-[10px] font-mono font-semibold transition-colors cursor-pointer disabled:opacity-50"
                              title={t.mods.updateTo.replace('{version}', updateInfo.nextFileName)}
                            >
                              ⬆ {updateInfo.nextVersion}
                            </button>
                          ) : (
                            <span className="text-[10px] font-mono text-nordic-muted/60">-</span>
                          )}
                        </td>

                        <td className="py-2 px-2.5 text-right font-mono text-nordic-muted cq-hide-below-600">
                          {mod.formattedSize}
                        </td>

                        <td className="py-2 px-3 text-center">
                          {pendingOp ? (
                            <button
                              onClick={() => handleCancelPendingOp(pendingOp)}
                              className="px-1.5 py-1 rounded text-amber-300 hover:text-white hover:bg-amber-500/20 text-[10px] font-mono inline-flex items-center gap-1 transition-colors cursor-pointer"
                              title={t.relaunchQueue.cancelTooltip}
                            >
                              <Undo2 className="w-3 h-3" />
                              <span>{t.common.cancel}</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => initiateDelete(mod.fileName)}
                              className="p-1 rounded text-nordic-muted hover:text-status-danger hover:bg-status-danger/10 transition-colors cursor-pointer"
                              title={t.mods.deleteTooltip}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          filteredAndSortedPacks.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 space-y-2 text-center text-nordic-muted">
              {assetType === 'shaders' ? (
                <Sparkles className="w-8 h-8 opacity-40" />
              ) : (
                <Palette className="w-8 h-8 opacity-40" />
              )}
              <span className="text-xs">
                {t.mods.emptyPacksDesc.replace('{type}', assetTypeName)}
              </span>
            </div>
          ) : (
            <div className="border border-obsidian-border rounded overflow-x-auto bg-obsidian-card">
              <table className="w-full table-fixed text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-obsidian-border bg-obsidian-surface text-nordic-muted font-mono uppercase text-[10px]">
                    <th className="py-2.5 px-3">{t.mods.colPackFile}</th>
                    <th className="py-2.5 px-3 w-24 text-right">{t.mods.colSize}</th>
                    <th className="py-2.5 px-3 w-16 text-center">{t.mods.colAction}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-obsidian-border">
                  {paginatedPacks.map((pack) => (
                    <tr key={pack.fileName} className="hover:bg-obsidian-hover/50 transition-colors">
                      <td className="py-2 px-3 font-medium text-nordic-text font-mono truncate" title={pack.fileName}>
                        {pack.fileName}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-nordic-muted">
                        {pack.formattedSize}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <button
                          onClick={() => initiateDelete(pack.fileName)}
                          className="p-1 rounded text-nordic-muted hover:text-status-danger hover:bg-status-danger/10 transition-colors cursor-pointer"
                          title={t.mods.deletePackTooltip}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* Pagination Controls */}
      {totalItems > 0 && (
        <div className="px-4 py-2 border-t border-obsidian-border bg-obsidian-surface/60 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center space-x-2 text-nordic-muted font-mono text-[11px]">
            <span>{t.mods.showingItems.replace('{start}', String(startItemIdx)).replace('{end}', String(endItemIdx)).replace('{total}', String(totalItems))}</span>
            <span>•</span>
            <div className="flex items-center space-x-1">
              <span>{t.mods.pageSize}:</span>
              <div className="flex items-center space-x-1 bg-obsidian-card border border-obsidian-border rounded px-1.5 py-0.5">
                {[25, 50, 100].map((size) => (
                  <button
                    key={size}
                    onClick={() => setPageSize(size)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                      pageSize === size
                        ? 'bg-emerald-primary text-black font-bold'
                        : 'text-nordic-muted hover:text-nordic-text'
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safeCurrentPage <= 1}
              className="p-1 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted hover:text-nordic-text hover:border-emerald-primary/40 transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              title={t.tour.prev}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-nordic-text px-1">
              {t.mods.pageIndicator.replace('{current}', String(safeCurrentPage)).replace('{total}', String(totalPages))}
            </span>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safeCurrentPage >= totalPages}
              className="p-1 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted hover:text-nordic-text hover:border-emerald-primary/40 transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              title={t.tour.next}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Summary Bar */}
      <div className="min-h-7 py-1 border-t border-obsidian-border bg-obsidian-surface px-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-nordic-muted font-mono">
        <div className="flex items-center space-x-3">
          {assetType === 'mods' ? (
            <>
              <span>{t.mods.footerModsCount.replace('{count}', String(mods.length))}</span>
              <span>•</span>
              <span className="text-emerald-active">{t.mods.footerActive.replace('{count}', String(activeCount))}</span>
              <span>•</span>
              <span>{t.mods.footerDisabled.replace('{count}', String(mods.length - activeCount))}</span>
            </>
          ) : (
            <span>{t.mods.footerPacksCount.replace('{count}', String(packs.length)).replace('{type}', assetTypeName)}</span>
          )}
        </div>
        <div className="flex items-center space-x-1.5">
          <HardDrive className="w-3.5 h-3.5" />
          <span>{t.mods.footerDiskUsage.replace('{size}', storageUsage)}</span>
        </div>
      </div>

      {confirmUpdateAllOpen && createPortal(
        <div className="fixed inset-0 z-[8000] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-obsidian-surface border border-obsidian-border rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-tint border border-emerald-primary/30 flex items-center justify-center text-emerald-primary shrink-0 mt-0.5">
                <ArrowUpCircle className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-bold text-nordic-text">
                  {t.mods.updateAll.replace('{count}', String(Object.keys(updates).length))}
                </h3>
                <p className="text-xs text-nordic-muted mt-1 leading-relaxed">
                  {t.mods.updateAllConfirm.replace('{count}', String(Object.keys(updates).length))}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-obsidian-border">
              <button
                type="button"
                onClick={() => setConfirmUpdateAllOpen(false)}
                className="px-3 py-1.5 rounded text-xs text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover transition-colors cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={executeApplyAllUpdates}
                className="px-4 py-1.5 rounded bg-emerald-primary hover:bg-emerald-active text-obsidian-bg font-semibold text-xs transition-colors cursor-pointer"
              >
                {t.mods.updateAll.replace('{count}', String(Object.keys(updates).length))}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Non-blocking in-app Delete Confirmation Dialog (solves Chromium input freeze) */}
      {deleteTarget && createPortal(
        <div className="fixed inset-0 z-[8000] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-obsidian-surface border border-obsidian-border rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-9 h-9 rounded-lg bg-red-950/50 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0 mt-0.5">
                <Trash2 className="w-4 h-4 text-red-400" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-bold text-nordic-text">
                  {t.mods.confirmDeleteModalTitle}
                </h3>
                <p className="text-xs text-nordic-muted mt-1 leading-relaxed break-words font-mono">
                  {t.mods.confirmDeleteModalDesc.replace('{file}', deleteTarget.fileName)}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-obsidian-border">
              <button
                onClick={cancelDelete}
                disabled={deletingFile}
                className="px-3 py-1.5 rounded text-xs text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover transition-colors cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                onClick={confirmDelete}
                disabled={deletingFile}
                className="px-4 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white font-semibold text-xs transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                {deletingFile ? t.common.loading : t.mods.deleteTooltip}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
