import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Play,
  Pause,
  Square,
  X,
  BookmarkPlus,
  FolderOpen,
  Settings,
  ListVideo,
  RefreshCw,
  Search,
  Trash2,
  FolderSearch,
  ExternalLink,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Radio,
  Link2,
  Unlink,
  History,
  Video,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import { CustomSelect } from '../../components/CustomSelect.js';
import type {
  FlashbackActionPayload,
  FlashbackConfigSnapshot,
  FlashbackReplayEntry,
  FlashbackStateSnapshot,
} from '../../../../overlay/protocol.js';

interface FlashbackPanelProps {
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

type ReplaySortKey = 'newest' | 'largest' | 'name';
type ConfigToggleKey = keyof Omit<FlashbackConfigSnapshot, 'hasSimpleVoiceChat'>;

type MarkerColorKey =
  | 'colorRed'
  | 'colorGreen'
  | 'colorBlue'
  | 'colorYellow'
  | 'colorOrange'
  | 'colorPurple';

const MARKER_COLORS: Array<{ hex: string; value: number; labelKey: MarkerColorKey }> = [
  { hex: '#EF4444', value: 0xef4444, labelKey: 'colorRed' },
  { hex: '#22C55E', value: 0x22c55e, labelKey: 'colorGreen' },
  { hex: '#3B82F6', value: 0x3b82f6, labelKey: 'colorBlue' },
  { hex: '#EAB308', value: 0xeab308, labelKey: 'colorYellow' },
  { hex: '#F97316', value: 0xf97316, labelKey: 'colorOrange' },
  { hex: '#A855F7', value: 0xa855f7, labelKey: 'colorPurple' },
];

const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

const EMPTY_CONFIG: FlashbackConfigSnapshot = {
  automaticallyStart: false,
  automaticallyFinish: false,
  showRecordingToasts: true,
  quicksave: false,
  markDimensionChanges: true,
  recordFirstPerson: false,
  recordVoiceChat: true,
  useSystemFFmpeg: false,
  hasSimpleVoiceChat: false,
};

const EMPTY_STATE: FlashbackStateSnapshot = {
  installed: true,
  mode: 'idle',
  inWorld: false,
  recordedTicks: 0,
  chunkCount: 0,
  markerCount: 0,
  markers: [],
  worldName: '',
  replayTick: 0,
  replayTotalTicks: 0,
  replayPaused: false,
  replayTickRate: 20,
  exportProgress: 0,
  exportTotal: 0,
  exportWidth: 0,
  exportHeight: 0,
  replayFolder: '',
  supportsDistantHorizons: false,
  isBobbyLoaded: false,
  incompatibleMods: [],
  config: EMPTY_CONFIG,
};

function formatDurationSec(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDurationTicks(ticks: number): string {
  return formatDurationSec(ticks / 20);
}

function formatSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function colourToHex(colour: number): string {
  return `#${(colour & 0xffffff).toString(16).padStart(6, '0')}`;
}

function formatDateShort(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

interface ObsStatusState {
  connected: boolean;
  connecting: boolean;
  recording: boolean;
  paused: boolean;
  replayBufferActive: boolean;
  currentScene: string;
  scenes: string[];
  lastError?: string;
}

const DEFAULT_OBS_STATUS: ObsStatusState = {
  connected: false,
  connecting: false,
  recording: false,
  paused: false,
  replayBufferActive: false,
  currentScene: '',
  scenes: [],
};

/**
 * Lazy OBS remote section: only fetches settings and subscribes to status IPC
 * while expanded so collapsed state keeps zero background cost.
 */
const CollapsibleObsSection: React.FC<{
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}> = React.memo(({ onToast }) => {
  const { t } = useLanguage();
  const fb = t.overlayFlashback;
  const om = t.overlayMedia;

  const [expanded, setExpanded] = useState(false);
  const [obsForm, setObsForm] = useState({ host: '127.0.0.1', port: 4455, password: '' });
  const [obsStatus, setObsStatus] = useState<ObsStatusState>(DEFAULT_OBS_STATUS);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void window.api.obs
      .getSettings()
      .then((res: any) => {
        if (!active) return;
        if (res?.settings) {
          setObsForm({
            host: res.settings.host || '127.0.0.1',
            port: res.settings.port || 4455,
            password: res.settings.password || '',
          });
        }
        if (res?.status) setObsStatus(res.status);
      })
      .catch(() => {});
    const unsub = window.api.obs.onStatusChanged((next: any) => {
      if (active && next) setObsStatus(next);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [expanded]);

  const handleObsConnect = async () => {
    try {
      const res = await window.api.obs.connect({
        host: obsForm.host,
        port: Number(obsForm.port) || 4455,
        password: obsForm.password,
      });
      if (!mountedRef.current) return;
      if (res.status) setObsStatus(res.status);
      if (res.success) {
        onToast('ok', om.obsConnectedToast);
      } else {
        onToast('err', res.error || fb.obsConnectFailed);
      }
    } catch (err: any) {
      if (!mountedRef.current) return;
      onToast('err', err?.message || fb.obsConnectFailed);
    }
  };

  const handleObsAction = async (action: 'startRecord' | 'stopRecord' | 'togglePause' | 'saveReplay') => {
    try {
      const res = await window.api.obs.action(action);
      if (!mountedRef.current) return;
      if (res.status) setObsStatus(res.status);
      if (res.success) {
        onToast('ok', om.obsActionToast);
      } else {
        onToast('err', res.error || fb.obsActionFailed);
      }
    } catch (err: any) {
      if (!mountedRef.current) return;
      onToast('err', err?.message || fb.obsActionFailed);
    }
  };

  return (
    <section className="rounded-xl bg-obsidian-surface/75 border border-obsidian-border overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-obsidian-hover/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-nordic-muted shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-nordic-muted shrink-0" />
          )}
          <Radio className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="font-bold text-nordic-text truncate">{fb.obsCollapseTitle}</span>
        </div>
        {expanded ? (
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${
              obsStatus.connected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {obsStatus.connected ? om.obsConnectedBadge : om.obsDisconnectedBadge}
          </span>
        ) : (
          <span className="text-[10px] text-nordic-muted truncate hidden sm:inline">
            {fb.obsCollapseHint}
          </span>
        )}
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-obsidian-border/60 space-y-2.5">
          <div className="grid grid-cols-[1fr_80px_1fr] gap-2">
            <div>
              <label className="text-[10px] text-nordic-muted block mb-1">{om.obsHostLabel}</label>
              <input
                type="text"
                value={obsForm.host}
                onChange={(e) => setObsForm((p) => ({ ...p, host: e.target.value }))}
                className="w-full px-2 py-1 rounded bg-obsidian-card border border-obsidian-border text-xs text-nordic-text focus:outline-none focus:border-emerald-primary"
              />
            </div>
            <div>
              <label className="text-[10px] text-nordic-muted block mb-1">{om.obsPortLabel}</label>
              <input
                type="number"
                value={obsForm.port}
                onChange={(e) => setObsForm((p) => ({ ...p, port: Number(e.target.value) || 4455 }))}
                className="w-full px-2 py-1 rounded bg-obsidian-card border border-obsidian-border text-xs text-nordic-text focus:outline-none focus:border-emerald-primary"
              />
            </div>
            <div>
              <label className="text-[10px] text-nordic-muted block mb-1">{om.obsPasswordLabel}</label>
              <input
                type="password"
                value={obsForm.password}
                onChange={(e) => setObsForm((p) => ({ ...p, password: e.target.value }))}
                className="w-full px-2 py-1 rounded bg-obsidian-card border border-obsidian-border text-xs text-nordic-text focus:outline-none focus:border-emerald-primary"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!obsStatus.connected ? (
              <button
                type="button"
                onClick={() => void handleObsConnect()}
                className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{om.obsConnectBtn}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleObsAction(obsStatus.recording ? 'stopRecord' : 'startRecord')}
                  className={`px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer ${
                    obsStatus.recording
                      ? 'bg-red-500 hover:bg-red-400 text-white'
                      : 'bg-emerald-primary hover:bg-emerald-active text-black'
                  }`}
                >
                  {obsStatus.recording ? <Square className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
                  <span>{obsStatus.recording ? om.obsStopRec : om.obsStartRec}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleObsAction('togglePause')}
                  className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-xs text-nordic-text flex items-center gap-1 cursor-pointer"
                >
                  <Pause className="w-3 h-3" />
                  <span>{om.obsPauseRec}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleObsAction('saveReplay')}
                  className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-xs text-emerald-300 flex items-center gap-1 cursor-pointer"
                >
                  <History className="w-3 h-3" />
                  <span>{om.obsSaveReplay}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void window.api.obs
                      .disconnect()
                      .then((r: any) => {
                        if (!mountedRef.current) return;
                        if (r?.status) setObsStatus(r.status);
                        if (r?.success === false) {
                          onToast('err', r.error || fb.obsActionFailed);
                        }
                      })
                      .catch((err: any) => {
                        if (!mountedRef.current) return;
                        onToast('err', err?.message || fb.obsActionFailed);
                      })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-red-500/20 border border-obsidian-border text-xs text-nordic-muted hover:text-red-300 flex items-center gap-1 cursor-pointer ml-auto"
                >
                  <Unlink className="w-3 h-3" />
                  <span>{om.obsDisconnectBtn}</span>
                </button>
              </>
            )}
          </div>

          {obsStatus.connected && obsStatus.scenes.length > 0 && (
            <div>
              <label className="text-[10px] text-nordic-muted block mb-1">{om.obsSceneLabel}</label>
              <CustomSelect
                value={obsStatus.currentScene}
                options={obsStatus.scenes.map((scene) => ({ value: scene, label: scene }))}
                onChange={(scene) => {
                  void window.api.obs
                    .setScene(scene)
                    .then((r: any) => {
                      if (!mountedRef.current) return;
                      if (r?.status) setObsStatus(r.status);
                      if (r?.success) {
                        onToast('ok', om.obsActionToast);
                      } else {
                        onToast('err', r?.error || fb.obsActionFailed);
                      }
                    })
                    .catch((err: any) => {
                      if (!mountedRef.current) return;
                      onToast('err', err?.message || fb.obsActionFailed);
                    });
                }}
                className="w-full"
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
});

CollapsibleObsSection.displayName = 'CollapsibleObsSection';

export const FlashbackPanel: React.FC<FlashbackPanelProps> = React.memo(({ onToast }) => {
  const { t } = useLanguage();
  const fb = t.overlayFlashback;

  const [state, setState] = useState<FlashbackStateSnapshot>(EMPTY_STATE);
  const [busyAction, setBusyAction] = useState(false);

  const [cancelArmed, setCancelArmed] = useState(false);
  const cancelTimerRef = useRef<number | null>(null);

  const [markerText, setMarkerText] = useState('');
  const [markerColor, setMarkerColor] = useState<number>(MARKER_COLORS[0].value);

  const [replays, setReplays] = useState<FlashbackReplayEntry[]>([]);
  const [loadingReplays, setLoadingReplays] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<ReplaySortKey>('newest');
  const [deleteArmedFile, setDeleteArmedFile] = useState<string | null>(null);
  const deleteTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const loadReplays = useCallback(async () => {
    const api = window.api.flashback;
    if (!api) return;
    setLoadingReplays(true);
    try {
      const res = await api.listReplays();
      if (mountedRef.current && res?.success && Array.isArray(res.replays)) {
        setReplays(res.replays as FlashbackReplayEntry[]);
      }
    } catch {
    } finally {
      if (mountedRef.current) setLoadingReplays(false);
    }
  }, []);

  useEffect(() => {
    if (state.mode !== 'recording' && state.mode !== 'paused') {
      if (cancelTimerRef.current !== null) {
        window.clearTimeout(cancelTimerRef.current);
        cancelTimerRef.current = null;
      }
      setCancelArmed(false);
    }
  }, [state.mode]);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    const api = window.api.flashback;
    if (!api) {
      return () => {
        mountedRef.current = false;
      };
    }

    void api
      .getState()
      .then((res: { state?: FlashbackStateSnapshot } | null | undefined) => {
        if (!active) return;
        const next = res?.state;
        if (next) setState(next);
      })
      .catch(() => {});

    const unsub = api.onStateChanged((next: FlashbackStateSnapshot) => {
      if (active && next) setState(next);
    });

    void loadReplays();

    return () => {
      mountedRef.current = false;
      active = false;
      unsub();
      if (cancelTimerRef.current !== null) window.clearTimeout(cancelTimerRef.current);
      if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
    };
  }, [loadReplays]);

  const dispatchAction = useCallback(
    async (payload: FlashbackActionPayload, successToast?: string): Promise<boolean> => {
      const api = window.api.flashback;
      if (!api) {
        onToast('err', fb.toastBridgeError);
        return false;
      }
      setBusyAction(true);
      try {
        const res = await api.action(payload);
        if (res?.state) setState(res.state as FlashbackStateSnapshot);
        if (res?.success) {
          if (successToast) onToast('ok', successToast);
          return true;
        }
        onToast(
          'err',
          res?.error
            ? fb.toastErrorDetail.replace('{error}', res.error)
            : fb.toastActionFailed
        );
        return false;
      } catch (err: any) {
        onToast(
          'err',
          err?.message
            ? fb.toastErrorDetail.replace('{error}', err.message)
            : fb.toastActionFailed
        );
        return false;
      } finally {
        setBusyAction(false);
      }
    },
    [fb.toastActionFailed, fb.toastBridgeError, fb.toastErrorDetail, onToast]
  );

  const handleCancelClick = async () => {
    if (!cancelArmed) {
      setCancelArmed(true);
      if (cancelTimerRef.current !== null) window.clearTimeout(cancelTimerRef.current);
      cancelTimerRef.current = window.setTimeout(() => {
        cancelTimerRef.current = null;
        setCancelArmed(false);
      }, 3000);
      return;
    }
    if (cancelTimerRef.current !== null) {
      window.clearTimeout(cancelTimerRef.current);
      cancelTimerRef.current = null;
    }
    setCancelArmed(false);
    await dispatchAction({ action: 'cancel' }, fb.toastCancelled);
  };

  const handleFinish = async () => {
    const ok = await dispatchAction({ action: 'finish' }, fb.toastFinished);
    if (ok) {
      void loadReplays();
    }
  };

  const handleAddMarker = async () => {
    const ok = await dispatchAction(
      {
        action: 'add-marker',
        colour: markerColor,
        description: markerText.trim() || undefined,
      },
      fb.toastMarkerAdded
    );
    if (ok) setMarkerText('');
  };

  const handleToggleConfig = async (key: ConfigToggleKey, nextValue: boolean) => {
    setState((prev) => ({
      ...prev,
      config: { ...prev.config, [key]: nextValue },
    }));
    const ok = await dispatchAction(
      { action: 'update-config', configKey: key, configValue: nextValue },
      fb.toastConfigSaved
    );
    if (!ok) {
      setState((prev) => ({
        ...prev,
        config: { ...prev.config, [key]: !nextValue },
      }));
    }
  };

  const handleOpenReplaysFolder = async () => {
    const api = window.api.flashback;
    if (!api) return;
    try {
      const res = await api.openReplaysFolder();
      if (!res?.success && res?.error) {
        onToast('err', fb.toastErrorDetail.replace('{error}', res.error));
      }
    } catch (err: any) {
      onToast('err', err?.message || fb.toastActionFailed);
    }
  };

  const handleRevealReplay = async (fileName: string) => {
    const api = window.api.flashback;
    if (!api) return;
    try {
      const res = await api.revealReplay(fileName);
      if (!res?.success && res?.error) {
        onToast('err', fb.toastErrorDetail.replace('{error}', res.error));
      }
    } catch (err: any) {
      onToast('err', err?.message || fb.toastActionFailed);
    }
  };

  const handleDeleteReplay = async (entry: FlashbackReplayEntry) => {
    if (deleteArmedFile !== entry.fileName) {
      setDeleteArmedFile(entry.fileName);
      if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = window.setTimeout(() => {
        deleteTimerRef.current = null;
        setDeleteArmedFile(null);
      }, 3000);
      return;
    }
    if (deleteTimerRef.current !== null) {
      window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }
    setDeleteArmedFile(null);
    const api = window.api.flashback;
    if (!api) return;
    try {
      const res = await api.deleteReplay(entry.fileName);
      if (res?.success) {
        setReplays((prev) => prev.filter((item) => item.fileName !== entry.fileName));
        onToast('ok', fb.toastReplayDeleted.replace('{name}', entry.name || entry.fileName));
      } else {
        onToast(
          'err',
          res?.error
            ? fb.toastErrorDetail.replace('{error}', res.error)
            : fb.toastActionFailed
        );
      }
    } catch (err: any) {
      onToast('err', err?.message || fb.toastActionFailed);
    }
  };

  const isRecordingOrPaused = state.mode === 'recording' || state.mode === 'paused';

  const exportPercent =
    state.exportTotal > 0
      ? Math.min(100, Math.max(0, Math.round((state.exportProgress / state.exportTotal) * 100)))
      : 0;

  const replayPercent =
    state.replayTotalTicks > 0
      ? Math.min(100, Math.max(0, Math.round((state.replayTick / state.replayTotalTicks) * 100)))
      : 0;

  const currentSpeedMult = state.replayTickRate > 0 ? state.replayTickRate / 20 : 1;

  const badgeMeta = (() => {
    switch (state.mode) {
      case 'recording':
        return {
          cls: 'bg-red-500/20 border-red-500/50 text-red-300',
          dot: 'bg-red-400',
          label: `${fb.statusRecording} • ${formatDurationTicks(state.recordedTicks)}`,
        };
      case 'paused':
        return {
          cls: 'bg-amber-500/20 border-amber-500/50 text-amber-300',
          dot: 'bg-amber-400',
          label: fb.statusPaused,
        };
      case 'in-replay':
        return {
          cls: 'bg-sky-500/20 border-sky-500/50 text-sky-200',
          dot: 'bg-sky-400',
          label: fb.statusInReplay,
        };
      case 'exporting':
        return {
          cls: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300',
          dot: 'bg-emerald-400',
          label: `${fb.statusExporting} ${exportPercent}%`,
        };
      default:
        return {
          cls: 'bg-obsidian-card border-obsidian-border text-nordic-muted',
          dot: null,
          label: fb.statusIdle,
        };
    }
  })();

  const configItems: Array<{ key: ConfigToggleKey; label: string; visible: boolean }> = [
    { key: 'automaticallyStart', label: fb.cfgAutoStart, visible: true },
    { key: 'automaticallyFinish', label: fb.cfgAutoFinish, visible: true },
    { key: 'quicksave', label: fb.cfgQuicksave, visible: true },
    { key: 'showRecordingToasts', label: fb.cfgToasts, visible: true },
    { key: 'recordFirstPerson', label: fb.cfgFirstPerson, visible: true },
    {
      key: 'recordVoiceChat',
      label: fb.cfgVoiceChat,
      visible: Boolean(state.config.hasSimpleVoiceChat),
    },
    { key: 'markDimensionChanges', label: fb.cfgMarkDimensions, visible: true },
    { key: 'useSystemFFmpeg', label: fb.cfgSystemFFmpeg, visible: true },
  ];

  const filteredReplays = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? replays.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.worldName.toLowerCase().includes(q) ||
            r.fileName.toLowerCase().includes(q) ||
            r.versionString.toLowerCase().includes(q)
        )
      : [...replays];
    list.sort((a, b) => {
      if (sortBy === 'largest') return b.sizeBytes - a.sizeBytes;
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return b.modifiedAtMs - a.modifiedAtMs;
    });
    return list;
  }, [replays, searchQuery, sortBy]);

  const recentMarkers = state.markers.slice(-5).reverse();

  return (
    <div className="h-full overflow-y-auto p-3.5 space-y-3.5 text-xs">
      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="font-bold text-nordic-text truncate">{fb.title}</h3>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${badgeMeta.cls}`}
          >
            {badgeMeta.dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${badgeMeta.dot}`} />}
            <span>{badgeMeta.label}</span>
          </span>
        </div>

        {state.incompatibleMods.length > 0 && (
          <div className="px-2.5 py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 flex items-start gap-2 text-[11px]">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="leading-snug">
              {fb.incompatibleWarning.replace('{mods}', state.incompatibleMods.join(', '))}
            </span>
          </div>
        )}

        {(state.supportsDistantHorizons || state.isBobbyLoaded || state.config.hasSimpleVoiceChat) && (
          <div className="flex flex-wrap gap-1.5">
            {state.supportsDistantHorizons && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                Distant Horizons
              </span>
            )}
            {state.isBobbyLoaded && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                Bobby
              </span>
            )}
            {state.config.hasSimpleVoiceChat && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300">
                Simple Voice Chat
              </span>
            )}
          </div>
        )}

        {isRecordingOrPaused && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="px-2.5 py-1.5 rounded-lg bg-obsidian-card border border-obsidian-border min-w-0">
              <div className="text-[10px] text-nordic-muted">{fb.statWorld}</div>
              <div className="font-mono font-semibold text-nordic-text truncate">
                {state.worldName || '—'}
              </div>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-obsidian-card border border-obsidian-border">
              <div className="text-[10px] text-nordic-muted">{fb.statDuration}</div>
              <div className="font-mono font-semibold text-emerald-300">
                {formatDurationTicks(state.recordedTicks)}
              </div>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-obsidian-card border border-obsidian-border">
              <div className="text-[10px] text-nordic-muted">{fb.statChunks}</div>
              <div className="font-mono font-semibold text-nordic-text">{state.chunkCount}</div>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-obsidian-card border border-obsidian-border">
              <div className="text-[10px] text-nordic-muted">{fb.statMarkers}</div>
              <div className="font-mono font-semibold text-nordic-text">{state.markerCount}</div>
            </div>
          </div>
        )}

        {state.mode === 'idle' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction || !state.inWorld}
              onClick={() => void dispatchAction({ action: 'start' }, fb.toastStarted)}
              className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-45 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{fb.startBtn}</span>
            </button>
            {!state.inWorld && (
              <span className="text-[11px] text-nordic-muted">{fb.notInWorldHint}</span>
            )}
          </div>
        )}

        {state.mode === 'recording' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void dispatchAction({ action: 'pause' }, fb.toastPaused)}
              className="px-3 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Pause className="w-3.5 h-3.5 text-amber-400" />
              <span>{fb.pauseBtn}</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleFinish()}
              className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{fb.finishBtn}</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleCancelClick()}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ml-auto disabled:opacity-45 ${
                cancelArmed
                  ? 'bg-red-500 border-red-400 text-white'
                  : 'bg-obsidian-card hover:bg-red-500/20 border-obsidian-border text-nordic-muted hover:text-red-300'
              }`}
            >
              <X className="w-3.5 h-3.5" />
              <span>{cancelArmed ? fb.cancelConfirmBtn : fb.cancelBtn}</span>
            </button>
          </div>
        )}

        {state.mode === 'paused' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void dispatchAction({ action: 'resume' }, fb.toastResumed)}
              className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{fb.resumeBtn}</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleFinish()}
              className="px-3 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-emerald-primary/40 text-emerald-300 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{fb.finishBtn}</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleCancelClick()}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ml-auto disabled:opacity-45 ${
                cancelArmed
                  ? 'bg-red-500 border-red-400 text-white'
                  : 'bg-obsidian-card hover:bg-red-500/20 border-obsidian-border text-nordic-muted hover:text-red-300'
              }`}
            >
              <X className="w-3.5 h-3.5" />
              <span>{cancelArmed ? fb.cancelConfirmBtn : fb.cancelBtn}</span>
            </button>
          </div>
        )}

        {state.mode === 'in-replay' && (
          <div className="space-y-2.5 pt-1 border-t border-obsidian-border/60">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-nordic-muted">
                <span>
                  {state.replayTick} / {state.replayTotalTicks} ticks
                </span>
                <span>{replayPercent}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-obsidian-bg overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all duration-150"
                  style={{ width: `${replayPercent}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void dispatchAction({ action: 'replay-toggle-pause' })}
                className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                {state.replayPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{state.replayPaused ? fb.playBtn : fb.replayPauseBtn}</span>
              </button>

              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[10px] text-nordic-muted mr-1">{fb.replaySpeedLabel}:</span>
                {REPLAY_SPEEDS.map((spd) => {
                  const active = Math.abs(currentSpeedMult - spd) < 0.05;
                  return (
                    <button
                      key={spd}
                      type="button"
                      disabled={busyAction}
                      onClick={() => void dispatchAction({ action: 'replay-set-speed', speed: spd })}
                      className={`px-2 py-1 rounded border text-[10px] font-mono cursor-pointer transition-colors ${
                        active
                          ? 'bg-emerald-tint border-emerald-primary/55 text-emerald-300 font-bold'
                          : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                      }`}
                    >
                      {spd}x
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {state.mode === 'exporting' && (
          <div className="space-y-1.5 pt-1 border-t border-obsidian-border/60">
            <div className="flex items-center justify-between text-[11px] font-mono text-nordic-text">
              <span>
                {state.exportProgress} / {state.exportTotal} ({exportPercent}%)
              </span>
              {state.exportWidth > 0 && state.exportHeight > 0 && (
                <span className="text-nordic-muted">
                  {fb.exportResolution.replace('{res}', `${state.exportWidth}x${state.exportHeight}`)}
                </span>
              )}
            </div>
            <div className="h-2 rounded-full bg-obsidian-bg overflow-hidden">
              <div
                className="h-full bg-emerald-primary transition-all duration-150"
                style={{ width: `${exportPercent}%` }}
              />
            </div>
          </div>
        )}

        {isRecordingOrPaused && (
          <div className="pt-2.5 border-t border-obsidian-border/60 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-nordic-text">
              <BookmarkPlus className="w-3.5 h-3.5 text-emerald-400" />
              <span>{fb.markerSectionTitle}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={markerText}
                onChange={(e) => setMarkerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !busyAction) void handleAddMarker();
                }}
                placeholder={fb.markerPlaceholder}
                className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-obsidian-card border border-obsidian-border text-xs text-nordic-text placeholder:text-nordic-muted/70 focus:outline-none focus:border-emerald-primary"
              />
              <div className="flex items-center gap-1">
                {MARKER_COLORS.map((c) => {
                  const selected = markerColor === c.value;
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      title={fb[c.labelKey]}
                      onClick={() => setMarkerColor(c.value)}
                      style={{ backgroundColor: c.hex }}
                      className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                        selected ? 'ring-2 ring-white scale-110' : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleAddMarker()}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-primary/20 hover:bg-emerald-primary/30 border border-emerald-primary/50 text-emerald-300 font-semibold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>{fb.addMarkerBtn}</span>
              </button>
            </div>

            {recentMarkers.length > 0 ? (
              <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                {recentMarkers.map((m, idx) => (
                  <div
                    key={`${m.tick}-${idx}`}
                    className="flex items-center gap-2 px-2 py-1 rounded bg-obsidian-card/70 border border-obsidian-border/70 text-[11px]"
                  >
                    <span className="font-mono text-[10px] text-nordic-muted shrink-0">
                      {formatDurationTicks(m.tick)}
                    </span>
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: colourToHex(m.colour) }}
                    />
                    <span className="text-nordic-text truncate">
                      {m.description || '—'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[10px] text-nordic-muted">{fb.markerRecentEmpty}</div>
            )}
          </div>
        )}
      </section>

      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-3">
        <div className="flex items-center gap-2">
          <Settings className="w-4 h-4 text-emerald-400 shrink-0" />
          <h3 className="font-bold text-nordic-text">{fb.settingsSectionTitle}</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {configItems
            .filter((item) => item.visible)
            .map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-obsidian-card border border-obsidian-border cursor-pointer hover:border-emerald-primary/35 transition-colors"
              >
                <span className="text-[11px] text-nordic-text truncate">{item.label}</span>
                <input
                  type="checkbox"
                  disabled={busyAction}
                  checked={Boolean(state.config[item.key])}
                  onChange={(e) => void handleToggleConfig(item.key, e.target.checked)}
                  className="accent-emerald-500 shrink-0 disabled:opacity-45"
                />
              </label>
            ))}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void dispatchAction({ action: 'open-replays-screen' })}
            className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <ListVideo className="w-3.5 h-3.5 text-emerald-400" />
            <span>{fb.openReplaysScreenBtn}</span>
          </button>
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void dispatchAction({ action: 'open-config-screen' })}
            className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Settings className="w-3.5 h-3.5 text-sky-400" />
            <span>{fb.openConfigScreenBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleOpenReplaysFolder()}
            className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text text-[11px] flex items-center gap-1.5 cursor-pointer ml-auto"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{fb.openReplaysFolderBtn}</span>
          </button>
        </div>
      </section>

      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ListVideo className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="font-bold text-nordic-text">{fb.libraryTitle}</h3>
          </div>
          <span className="text-[10px] font-mono text-nordic-muted">{filteredReplays.length}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[140px]">
            <Search className="w-3.5 h-3.5 text-nordic-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={fb.librarySearchPlaceholder}
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-obsidian-card border border-obsidian-border text-xs text-nordic-text placeholder:text-nordic-muted/70 focus:outline-none focus:border-emerald-primary"
            />
          </div>
          <div className="w-28 shrink-0">
            <CustomSelect
              value={sortBy}
              options={[
                { value: 'newest', label: fb.sortNewest },
                { value: 'largest', label: fb.sortLargest },
                { value: 'name', label: fb.sortName },
              ]}
              onChange={(v) => setSortBy(v as ReplaySortKey)}
              className="w-full"
            />
          </div>
          <button
            type="button"
            disabled={loadingReplays}
            onClick={() => void loadReplays()}
            title={fb.refreshBtn}
            className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingReplays ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {loadingReplays && replays.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-nordic-muted">{fb.libraryLoading}</div>
        ) : filteredReplays.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-nordic-muted border border-dashed border-obsidian-border rounded-lg">
            {fb.libraryEmpty}
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {filteredReplays.map((entry) => {
              const armed = deleteArmedFile === entry.fileName;
              return (
                <div
                  key={entry.fileName}
                  className="p-2 rounded-lg bg-obsidian-card border border-obsidian-border flex items-center gap-2.5"
                >
                  {entry.iconDataUrl ? (
                    <img
                      src={entry.iconDataUrl}
                      alt={entry.name}
                      className="w-12 h-12 rounded-md object-cover border border-obsidian-border shrink-0 bg-obsidian-bg"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-md border border-obsidian-border bg-obsidian-bg flex items-center justify-center shrink-0">
                      <Film className="w-5 h-5 text-nordic-muted/70" />
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="font-semibold text-nordic-text truncate">{entry.name}</div>
                    <div className="text-[10px] text-nordic-muted truncate">
                      {[entry.worldName, entry.versionString].filter(Boolean).join(' • ') || entry.fileName}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono text-nordic-muted">
                      <span>{formatDurationSec(entry.durationSec)}</span>
                      <span>{fb.markersCount.replace('{count}', String(entry.markerCount))}</span>
                      <span>{formatSizeMb(entry.sizeBytes)}</span>
                      <span>{formatDateShort(entry.modifiedAtMs)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction || isRecordingOrPaused}
                      title={isRecordingOrPaused ? fb.openDisabledWhileRecording : fb.openInMcBtn}
                      onClick={() =>
                        void dispatchAction(
                          { action: 'open-replay-file', fileName: entry.fileName },
                          fb.toastReplayOpened
                        )
                      }
                      className="px-2 py-1 rounded bg-emerald-primary/15 hover:bg-emerald-primary/25 border border-emerald-primary/40 text-emerald-300 text-[10px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span className="hidden md:inline">{fb.openInMcBtn}</span>
                    </button>
                    <button
                      type="button"
                      title={fb.revealBtn}
                      onClick={() => void handleRevealReplay(entry.fileName)}
                      className="p-1.5 rounded bg-obsidian-surface hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
                    >
                      <FolderSearch className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title={armed ? fb.deleteConfirmBtn : fb.deleteBtn}
                      onClick={() => void handleDeleteReplay(entry)}
                      className={`px-1.5 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                        armed
                          ? 'bg-red-500 border-red-400 text-white'
                          : 'bg-obsidian-surface hover:bg-red-500/20 border-obsidian-border text-nordic-muted hover:text-red-300'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      {armed && <span>{fb.deleteConfirmBtn}</span>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <CollapsibleObsSection onToast={onToast} />
    </div>
  );
});

FlashbackPanel.displayName = 'FlashbackPanel';
