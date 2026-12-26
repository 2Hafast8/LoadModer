import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  FolderPlus,
  Music,
  Pause,
  Pin,
  PinOff,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import { localMusicEngine, type LocalMusicSnapshot } from './localMusicEngine.js';
import { RealtimeSlider } from './RealtimeSlider.js';
import type {
  MusicHudConfig,
  MusicHudMaxWidth,
  MusicHudPosition,
  MusicHudStyle,
  MusicHudWorld3dMode,
  MusicSettingsConfig,
} from '../../../../overlay/protocol.js';

interface MusicPlayerPanelProps {
  world3dLyricsEnabled?: boolean;
  smtcSyncMode?: 'persistent' | 'on-demand' | 'off';
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

interface SmtcSnapshot {
  available: boolean;
  hasSession: boolean;
  title: string;
  artist: string;
  album: string;
  appId: string;
  playbackStatus: 'playing' | 'paused' | 'stopped' | 'unknown';
  canNext: boolean;
  canPrevious: boolean;
  canPlayPause: boolean;
  positionMs: number;
  durationMs: number;
  lastUpdatedMs: number;
}

interface SyncedLyricLine {
  timeMs: number;
  text: string;
}

interface TrackLyricsData {
  found: boolean;
  trackName: string;
  artistName: string;
  instrumental: boolean;
  syncedLines: SyncedLyricLine[];
  plainLines: string[];
  source: 'lrclib' | 'none';
}

const DEFAULT_MUSIC_HUD: MusicHudConfig = {
  pinned: false,
  position: 'bottom-center',
  compact: true,
  showLyrics: true,
  style: 'floating',
  world3dMode: 'camera',
  scale: 1.0,
  maxWidth: 'auto',
};

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function findActiveSyncedIndex(lines: SyncedLyricLine[], positionMs: number): number {
  if (lines.length === 0) return -1;
  const target = Math.max(0, positionMs + 250);
  let lo = 0;
  let hi = lines.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].timeMs <= target) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return idx;
}

export const MusicPlayerPanel: React.FC<MusicPlayerPanelProps> = ({
  world3dLyricsEnabled = false,
  smtcSyncMode = 'persistent',
  onToast,
}) => {
  const { t } = useLanguage();
  const s = t.overlaySocialHub;
  const [snap, setSnap] = useState<LocalMusicSnapshot>(() => localMusicEngine.getSnapshot());
  const [folders, setFolders] = useState<string[]>([]);
  const [musicHud, setMusicHud] = useState<MusicHudConfig>(DEFAULT_MUSIC_HUD);
  const [sourceMode, setSourceMode] = useState<'local' | 'smtc'>('local');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [smtc, setSmtc] = useState<SmtcSnapshot | null>(null);
  const [smtcBusy, setSmtcBusy] = useState(false);
  const [smtcEstPosMs, setSmtcEstPosMs] = useState(0);
  const [smtcVolume, setSmtcVolume] = useState<number>(100);
  const [smtcMuted, setSmtcMuted] = useState<boolean>(false);
  const [smtcVolumeAvailable, setSmtcVolumeAvailable] = useState<boolean>(false);
  const [smtcProcessName, setSmtcProcessName] = useState<string>('');
  const [lyrics, setLyrics] = useState<TrackLyricsData | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const lastFetchedLyricsKeyRef = useRef('');
  const lastVolAppIdRef = useRef('');
  const smtcVolThrottleRef = useRef<number>(0);
  const smtcPollTimerRef = useRef<number | null>(null);
  const activeLyricRowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (smtcPollTimerRef.current !== null) {
        window.clearTimeout(smtcPollTimerRef.current);
        smtcPollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return localMusicEngine.subscribe(setSnap);
  }, []);

  const loadLibrary = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const res = await window.api.socialHub.getMusicState(forceRefresh);
      if (res?.success) {
        const cfg: MusicSettingsConfig = res.settings;
        setFolders(cfg.folders || []);
        setSourceMode(cfg.sourceMode === 'smtc' ? 'smtc' : 'local');
        if (res.musicHud) setMusicHud(res.musicHud);
        localMusicEngine.hydrateSettings(cfg);
        localMusicEngine.setTracks(res.tracks || []);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLibrary(false);
  }, [loadLibrary]);

  const refreshSmtcVolume = useCallback(async (appId: string) => {
    if (!appId) {
      setSmtcVolumeAvailable(false);
      return;
    }
    try {
      const res = await window.api.socialHub.getSmtcVolume(appId);
      if (res?.found) {
        setSmtcVolumeAvailable(true);
        setSmtcVolume(Math.round(res.volume * 100));
        setSmtcMuted(Boolean(res.muted));
        setSmtcProcessName(res.processName || '');
      } else {
        setSmtcVolumeAvailable(false);
      }
    } catch {
      setSmtcVolumeAvailable(false);
    }
  }, []);

  const applySmtcSnap = useCallback(
    (next: SmtcSnapshot) => {
      setSmtc(next);
      const playing = next.playbackStatus === 'playing';
      const elapsed = playing ? Math.max(0, Date.now() - (next.lastUpdatedMs || Date.now())) : 0;
      const est =
        next.durationMs > 0
          ? Math.min(next.durationMs, (next.positionMs || 0) + elapsed)
          : (next.positionMs || 0) + elapsed;
      setSmtcEstPosMs(est);
      if (next.hasSession && next.appId && next.appId !== lastVolAppIdRef.current) {
        lastVolAppIdRef.current = next.appId;
        void refreshSmtcVolume(next.appId);
      } else if (!next.hasSession) {
        lastVolAppIdRef.current = '';
        setSmtcVolumeAvailable(false);
      }
    },
    [refreshSmtcVolume]
  );

  const pollSmtc = useCallback(async () => {
    if (smtcSyncMode === 'off') {
      setSmtc(null);
      return;
    }
    try {
      const res = await window.api.socialHub.getSmtcNowPlaying();
      if (res?.success && res.nowPlaying) {
        applySmtcSnap(res.nowPlaying);
      }
    } catch {}
  }, [applySmtcSnap, smtcSyncMode]);

  // Event-Driven Zero-Tax SMTC: zero 2.5s polling loop! Uses persistent WinRT events or 1x on-demand query.
  useEffect(() => {
    if (sourceMode !== 'smtc' || smtcSyncMode === 'off') {
      void window.api.socialHub.setMusicTabOpen?.(false);
      return;
    }
    void window.api.socialHub.setMusicTabOpen?.(true);
    void pollSmtc();
    const unsub = window.api.socialHub.onSmtcUpdated?.((snap: SmtcSnapshot) => {
      applySmtcSnap(snap);
    });
    return () => {
      unsub?.();
      void window.api.socialHub.setMusicTabOpen?.(false);
    };
  }, [applySmtcSnap, pollSmtc, smtcSyncMode, sourceMode]);

  // Smooth local 250ms timeline interpolation while SMTC is playing (zero IPC/CPU cost)
  useEffect(() => {
    if (sourceMode !== 'smtc' || !smtc?.hasSession || smtc.playbackStatus !== 'playing') return;
    const interp = window.setInterval(() => {
      const elapsed = Math.max(0, Date.now() - (smtc.lastUpdatedMs || Date.now()));
      const est =
        smtc.durationMs > 0
          ? Math.min(smtc.durationMs, (smtc.positionMs || 0) + elapsed)
          : (smtc.positionMs || 0) + elapsed;
      setSmtcEstPosMs(est);
    }, 250);
    return () => window.clearInterval(interp);
  }, [smtc, sourceMode]);

  const currentLocalTrack = snap.currentIndex >= 0 ? snap.tracks[snap.currentIndex] : null;
  const activeLyricsTrack = useMemo(() => {
    if (sourceMode === 'smtc') {
      if (!smtc?.hasSession || !smtc.title) return null;
      return {
        title: smtc.title,
        artist: smtc.artist || '',
        durationSec: smtc.durationMs > 0 ? smtc.durationMs / 1000 : undefined,
      };
    }
    if (!currentLocalTrack) return null;
    return {
      title: currentLocalTrack.title,
      artist: currentLocalTrack.artist === 'Local Audio' ? '' : currentLocalTrack.artist,
      durationSec: snap.duration > 0 ? snap.duration : undefined,
    };
  }, [currentLocalTrack, smtc, snap.duration, sourceMode]);

  const fetchLyricsForActive = useCallback(
    async (forceRefresh = false) => {
      if (!activeLyricsTrack || !activeLyricsTrack.title) {
        lastFetchedLyricsKeyRef.current = '';
        setLyrics(null);
        return;
      }
      const key = `${activeLyricsTrack.artist.toLowerCase()}::${activeLyricsTrack.title.toLowerCase()}`;
      if (!forceRefresh && key === lastFetchedLyricsKeyRef.current) return;
      lastFetchedLyricsKeyRef.current = key;
      setLyricsLoading(true);
      try {
        const res = await window.api.socialHub.getTrackLyrics(
          activeLyricsTrack.title,
          activeLyricsTrack.artist,
          activeLyricsTrack.durationSec,
          forceRefresh,
        );
        if (lastFetchedLyricsKeyRef.current === key && res?.success) {
          setLyrics(res.lyrics);
        }
      } catch {
      } finally {
        if (lastFetchedLyricsKeyRef.current === key) {
          setLyricsLoading(false);
        }
      }
    },
    [activeLyricsTrack],
  );

  useEffect(() => {
    void fetchLyricsForActive(false);
  }, [fetchLyricsForActive]);

  const currentPositionMs = sourceMode === 'smtc' ? smtcEstPosMs : Math.round(snap.currentTime * 1000);
  const activeLyricIndex = useMemo(() => {
    if (!lyrics || !lyrics.found || lyrics.syncedLines.length === 0) return -1;
    return findActiveSyncedIndex(lyrics.syncedLines, currentPositionMs);
  }, [currentPositionMs, lyrics]);

  // Auto-scroll active synced lyric row gently into view
  useEffect(() => {
    if (activeLyricIndex >= 0 && activeLyricRowRef.current) {
      activeLyricRowRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeLyricIndex]);

  // When playing LOCAL audio and Music HUD is pinned, forward active lyric window to Minecraft HUD
  useEffect(() => {
    if (!musicHud.pinned || sourceMode !== 'local' || !currentLocalTrack) return;
    let prevLine = '';
    let activeLine = '';
    let nextLine = '';
    if (musicHud.showLyrics && lyrics?.found) {
      if (lyrics.instrumental) {
        activeLine = '♪ Instrumental ♪';
      } else if (lyrics.syncedLines.length > 0) {
        if (activeLyricIndex >= 0) {
          prevLine = activeLyricIndex > 0 ? lyrics.syncedLines[activeLyricIndex - 1].text : '';
          activeLine = lyrics.syncedLines[activeLyricIndex].text;
          nextLine =
            activeLyricIndex + 1 < lyrics.syncedLines.length
              ? lyrics.syncedLines[activeLyricIndex + 1].text
              : '';
        } else {
          activeLine = '♪ ...';
          nextLine = lyrics.syncedLines[0]?.text || '';
        }
      } else if (lyrics.plainLines.length > 0) {
        activeLine = lyrics.plainLines[0] || '';
        nextLine = lyrics.plainLines[1] || '';
      }
    }
    void window.api.socialHub.pushLocalMusicHud({
      active: true,
      playing: snap.playing,
      title: currentLocalTrack.title,
      artist: currentLocalTrack.artist,
      source: 'local',
      prevLine,
      activeLine,
      nextLine,
    });
  }, [
    activeLyricIndex,
    currentLocalTrack,
    lyrics,
    musicHud.pinned,
    musicHud.showLyrics,
    snap.playing,
    sourceMode,
  ]);

  const persistMusicPatch = async (patch: Partial<MusicSettingsConfig>) => {
    try {
      await window.api.socialHub.updateMusicSettings(patch);
    } catch {}
  };

  const updateMusicHud = async (patch: Partial<MusicHudConfig>) => {
    const optimistic = { ...musicHud, ...patch };
    setMusicHud(optimistic);
    try {
      const res = await window.api.socialHub.setMusicHudConfig(patch);
      if (res?.musicHud) setMusicHud(res.musicHud);
      if (patch.pinned !== undefined) {
        onToast('ok', patch.pinned ? s.musicHudPinnedToast : s.musicHudUnpinnedToast);
      }
    } catch {}
  };

  const handleAddFolder = async () => {
    try {
      const res = await window.api.socialHub.pickMusicFolder();
      if (res?.success && !res.canceled) {
        setFolders(res.settings.folders || []);
        localMusicEngine.setTracks(res.tracks || []);
        onToast('ok', s.musicFolderAddedToast);
      }
    } catch {
      onToast('err', s.musicActionFailed);
    }
  };

  const handleRemoveFolder = async (folder: string) => {
    const nextFolders = folders.filter((f) => f !== folder);
    setFolders(nextFolders);
    await persistMusicPatch({ folders: nextFolders });
    await loadLibrary(true);
  };

  const handleSwitchMode = (nextMode: 'local' | 'smtc') => {
    setSourceMode(nextMode);
    void persistMusicPatch({ sourceMode: nextMode });
  };

  const handleToggleShuffle = () => {
    const next = !snap.shuffle;
    localMusicEngine.hydrateSettings({ shuffle: next });
    void persistMusicPatch({ shuffle: next });
  };

  const handleCycleRepeat = () => {
    const next: 'off' | 'all' | 'one' =
      snap.repeatMode === 'off' ? 'all' : snap.repeatMode === 'all' ? 'one' : 'off';
    localMusicEngine.hydrateSettings({ repeatMode: next });
    void persistMusicPatch({ repeatMode: next });
  };

  const handleToggleAutoMute = () => {
    const next = !snap.autoMuteGameMusic;
    localMusicEngine.hydrateSettings({ autoMuteGameMusic: next });
    void persistMusicPatch({ autoMuteGameMusic: next });
    onToast('ok', next ? s.musicAutoMuteOnToast : s.musicAutoMuteOffToast);
  };

  const handleSmtcAction = async (action: 'toggle' | 'next' | 'previous') => {
    if (smtcBusy) return;
    setSmtcBusy(true);
    try {
      const res = await window.api.socialHub.smtcCommand(action);
      if (!res?.success && res?.error) {
        onToast('err', res.error);
      }
      if (smtcPollTimerRef.current !== null) {
        window.clearTimeout(smtcPollTimerRef.current);
      }
      smtcPollTimerRef.current = window.setTimeout(() => {
        smtcPollTimerRef.current = null;
        void pollSmtc();
      }, 350);
    } catch (err: any) {
      onToast('err', err?.message || s.musicActionFailed);
    } finally {
      setSmtcBusy(false);
    }
  };

  const handleSmtcVolumeChange = (pct: number, commit = false) => {
    setSmtcVolume(pct);
    if (pct > 0 && smtcMuted) setSmtcMuted(false);
    const appId = smtc?.appId;
    if (!appId) return;
    const now = Date.now();
    if (!commit && now - smtcVolThrottleRef.current < 160) return;
    smtcVolThrottleRef.current = now;
    void window.api.socialHub.setSmtcVolume(appId, pct / 100, pct === 0 ? true : false);
  };

  const handleToggleSmtcMute = () => {
    const appId = smtc?.appId;
    if (!appId) return;
    const nextMuted = !smtcMuted;
    setSmtcMuted(nextMuted);
    void window.api.socialHub.setSmtcVolume(appId, undefined, nextMuted);
  };

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return snap.tracks.map((track, idx) => ({ track, idx }));
    return snap.tracks
      .map((track, idx) => ({ track, idx }))
      .filter(
        ({ track }) =>
          track.title.toLowerCase().includes(q) ||
          track.artist.toLowerCase().includes(q) ||
          track.fileName.toLowerCase().includes(q),
      );
  }, [searchQuery, snap.tracks]);

  const smtcProgressPct =
    smtc && smtc.durationMs > 0 ? Math.min(100, (smtcEstPosMs / smtc.durationMs) * 100) : 0;

  return (
    <div className="h-full flex flex-col overflow-hidden p-3.5 gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="inline-flex rounded-lg bg-obsidian-surface border border-obsidian-border p-0.5">
          <button
            type="button"
            onClick={() => handleSwitchMode('local')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
              sourceMode === 'local'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-nordic-muted hover:text-nordic-text border border-transparent'
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            <span>{s.musicTabLocal}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('smtc')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
              sourceMode === 'smtc'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-nordic-muted hover:text-nordic-text border border-transparent'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>{s.musicTabSmtc}</span>
          </button>
        </div>

        <label className="flex items-center gap-1.5 text-[11px] text-nordic-text cursor-pointer select-none">
          <input
            type="checkbox"
            checked={snap.autoMuteGameMusic}
            onChange={handleToggleAutoMute}
            className="accent-emerald-400"
          />
          <span>{s.musicAutoMuteMelodyLabel}</span>
        </label>
      </div>

      <div className="px-3 py-2 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void updateMusicHud({ pinned: !musicHud.pinned })}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                musicHud.pinned
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                  : 'bg-obsidian-card border-obsidian-border text-nordic-text hover:bg-obsidian-hover'
              }`}
            >
              {musicHud.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              <span>{musicHud.pinned ? s.musicUnpinHudBtn : s.musicPinHudBtn}</span>
            </button>

            <label className="flex items-center gap-1 text-[10px] text-nordic-muted cursor-pointer">
              <input
                type="checkbox"
                checked={musicHud.showLyrics}
                onChange={(e) => void updateMusicHud({ showLyrics: e.target.checked })}
                className="accent-emerald-400"
              />
              <span>{s.musicHudShowLyricsLabel}</span>
            </label>
          </div>

          <div className="flex items-center gap-1">
            {(['floating', 'world3d', 'card'] as MusicHudStyle[]).map((st) => {
              const is3dDisabled = st === 'world3d' && !world3dLyricsEnabled;
              return (
                <button
                  key={st}
                  type="button"
                  disabled={is3dDisabled}
                  title={is3dDisabled ? t.ultraLight.world3dDisabledHint : undefined}
                  onClick={() => void updateMusicHud({ style: st })}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border ${
                    is3dDisabled
                      ? 'bg-obsidian-bg/50 border-obsidian-border/50 text-nordic-muted/45 cursor-not-allowed'
                      : (musicHud.style || 'floating') === st
                      ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300 cursor-pointer'
                      : 'bg-obsidian-bg border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer'
                  }`}
                >
                  {st === 'floating'
                    ? s.musicHudStyleFloating
                    : st === 'world3d'
                    ? s.musicHudStyleWorld3d
                    : s.musicHudStyleCard}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-obsidian-border/60">
          <div className="flex items-center gap-1.5 min-w-[140px] flex-1 max-w-[200px]">
            <span className="text-[10px] text-nordic-muted shrink-0">
              {s.musicHudScaleLabel} {(musicHud.scale ?? 1.0).toFixed(2)}x
            </span>
            <RealtimeSlider
              min={0.75}
              max={1.5}
              step={0.05}
              value={musicHud.scale ?? 1.0}
              onChange={(val) => setMusicHud((prev) => ({ ...prev, scale: val }))}
              onCommit={(val) => void updateMusicHud({ scale: val })}
              ariaLabel={s.musicHudScaleLabel}
              className="flex-1"
            />
          </div>

          <div className="flex items-center gap-1">
            {(['auto', 'compact', 'medium', 'wide'] as MusicHudMaxWidth[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => void updateMusicHud({ maxWidth: w })}
                className={`px-1.5 py-0.5 rounded text-[9px] font-medium border cursor-pointer ${
                  (musicHud.maxWidth || 'auto') === w
                    ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                    : 'bg-obsidian-bg border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {w === 'auto' ? 'Auto' : w === 'compact' ? 'S' : w === 'medium' ? 'M' : 'L'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            {(
              ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as MusicHudPosition[]
            ).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => void updateMusicHud({ position: pos })}
                className={`px-1.5 py-0.5 rounded text-[9px] font-medium border cursor-pointer ${
                  musicHud.position === pos
                    ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                    : 'bg-obsidian-bg border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {pos === 'top-left'
                  ? 'TL'
                  : pos === 'top-center'
                  ? 'TC'
                  : pos === 'top-right'
                  ? 'TR'
                  : pos === 'bottom-left'
                  ? 'BL'
                  : pos === 'bottom-center'
                  ? 'BC'
                  : 'BR'}
              </button>
            ))}
          </div>
        </div>

        {(musicHud.style || 'floating') === 'world3d' && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-obsidian-border/60">
            <span className="text-[10px] text-emerald-300 font-semibold shrink-0">
              {s.musicHudWorld3dLabel}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {(['camera', 'horizon', 'overhead', 'sky'] as MusicHudWorld3dMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void updateMusicHud({ world3dMode: mode })}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                    (musicHud.world3dMode || 'camera') === mode
                      ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                      : 'bg-obsidian-bg border-obsidian-border text-nordic-muted hover:text-nordic-text'
                  }`}
                >
                  {mode === 'camera'
                    ? s.musicHudWorld3dCamera
                    : mode === 'horizon'
                    ? s.musicHudWorld3dHorizon
                    : mode === 'overhead'
                    ? s.musicHudWorld3dOverhead
                    : s.musicHudWorld3dSky}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {sourceMode === 'smtc' ? (
        /* Windows SMTC Now Playing + Synced Live Lyrics */
        <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
          <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                {s.musicSmtcTitle}
              </span>
              <button
                type="button"
                onClick={() => void pollSmtc()}
                className="px-2 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] text-nordic-muted hover:text-nordic-text flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t.overlayGameHub.refreshBtn}</span>
              </button>
            </div>

            {smtc?.hasSession ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-nordic-text truncate">
                      {smtc.title || s.musicSmtcUnknownTitle}
                    </div>
                    <div className="text-[11px] text-nordic-muted truncate">
                      {smtc.artist || smtc.album || smtc.appId}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={smtcBusy}
                      onClick={() => void handleSmtcAction('previous')}
                      className="p-2 rounded-full bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text cursor-pointer"
                    >
                      <SkipBack className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={smtcBusy}
                      onClick={() => void handleSmtcAction('toggle')}
                      className="p-2.5 rounded-full bg-emerald-primary hover:bg-emerald-active text-black cursor-pointer shadow"
                    >
                      {smtc.playbackStatus === 'playing' ? (
                        <Pause className="w-4 h-4" />
                      ) : (
                        <Play className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={smtcBusy}
                      onClick={() => void handleSmtcAction('next')}
                      className="p-2 rounded-full bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text cursor-pointer"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {smtc.durationMs > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-nordic-muted w-8 text-right">
                      {formatSec(smtcEstPosMs / 1000)}
                    </span>
                    <div className="flex-1 h-1.5 rounded-full bg-obsidian-bg overflow-hidden">
                      <div
                        className="h-full bg-emerald-primary transition-[width] duration-200"
                        style={{ width: `${smtcProgressPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-nordic-muted w-8">
                      {formatSec(smtc.durationMs / 1000)}
                    </span>
                  </div>
                )}

                {/* Per-App Online Volume Mixer Control (Windows Core Audio WASAPI) */}
                <div className="flex items-center gap-2 pt-1 border-t border-obsidian-border/50">
                  <button
                    type="button"
                    disabled={!smtcVolumeAvailable}
                    onClick={handleToggleSmtcMute}
                    className="text-nordic-muted hover:text-nordic-text disabled:opacity-40 cursor-pointer shrink-0"
                    title={s.musicSmtcVolumeLabel}
                  >
                    {smtcMuted || smtcVolume === 0 ? (
                      <VolumeX className="w-3.5 h-3.5 text-red-300" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                  </button>
                  <span className="text-[10px] text-nordic-muted shrink-0">
                    {s.musicSmtcVolumeLabel}
                    {smtcProcessName ? ` (${smtcProcessName})` : ''}
                  </span>
                  <RealtimeSlider
                    min={0}
                    max={100}
                    step={1}
                    value={smtcMuted ? 0 : smtcVolume}
                    disabled={!smtcVolumeAvailable}
                    onChange={(pct) => handleSmtcVolumeChange(pct, false)}
                    onCommit={(pct) => handleSmtcVolumeChange(pct, true)}
                    ariaLabel={s.musicSmtcVolumeLabel}
                    className="flex-1"
                  />
                  <span className="text-[10px] font-mono text-emerald-300 w-8 text-right shrink-0">
                    {smtcVolumeAvailable ? `${smtcMuted ? 0 : smtcVolume}%` : '--'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="py-4 text-center space-y-2">
                <Radio className="w-6 h-6 text-nordic-muted mx-auto" />
                <div className="text-xs font-semibold text-nordic-text">{s.musicSmtcEmptyTitle}</div>
                <p className="text-[11px] text-nordic-muted max-w-sm mx-auto">
                  {smtcSyncMode === 'off' ? t.ultraLight.smtcDisabledHint : s.musicSmtcEmptyDesc}
                </p>
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 rounded-xl bg-obsidian-surface/75 border border-obsidian-border flex flex-col overflow-hidden">
            <div className="px-3 py-1.5 border-b border-obsidian-border flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-[11px] font-bold text-nordic-text">{s.musicLyricsTitle}</span>
                {lyrics?.found && (
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                    {lyrics.syncedLines.length > 0 ? s.musicLyricsSyncedBadge : s.musicLyricsPlainBadge}
                  </span>
                )}
              </div>
              {activeLyricsTrack && (
                <button
                  type="button"
                  disabled={lyricsLoading}
                  onClick={() => void fetchLyricsForActive(true)}
                  className="text-[10px] text-nordic-muted hover:text-nordic-text flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${lyricsLoading ? 'animate-spin' : ''}`} />
                  <span>{s.musicLyricsRefetchBtn}</span>
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 text-center">
              {!activeLyricsTrack ? (
                <p className="text-[11px] text-nordic-muted py-6">{s.musicLyricsIdleHint}</p>
              ) : lyricsLoading ? (
                <p className="text-[11px] text-emerald-300 py-6">{s.musicLyricsLoading}</p>
              ) : !lyrics || !lyrics.found ? (
                <p className="text-[11px] text-nordic-muted py-6">{s.musicLyricsNotFound}</p>
              ) : lyrics.instrumental ? (
                <p className="text-xs font-semibold text-emerald-300 py-8">♪ Instrumental ♪</p>
              ) : lyrics.syncedLines.length > 0 ? (
                lyrics.syncedLines.map((line, idx) => {
                  const isActive = idx === activeLyricIndex;
                  const isPast = activeLyricIndex >= 0 && idx < activeLyricIndex;
                  return (
                    <div
                      key={`${line.timeMs}-${idx}`}
                      ref={isActive ? activeLyricRowRef : null}
                      className={`px-2 py-0.5 rounded-md transition-all duration-150 ${
                        isActive
                          ? 'text-sm font-bold text-emerald-300 bg-emerald-500/15 scale-[1.01]'
                          : isPast
                          ? 'text-[11px] text-nordic-muted/55'
                          : 'text-xs text-nordic-muted'
                      }`}
                    >
                      {line.text}
                    </div>
                  );
                })
              ) : (
                lyrics.plainLines.map((line, idx) => (
                  <div key={idx} className="text-xs text-nordic-text/90 leading-relaxed">
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Offline Streaming Local Music Player */
        <>
          <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-nordic-text truncate">
                  {currentLocalTrack ? currentLocalTrack.title : s.musicNoTrackSelected}
                </div>
                <div className="text-[10px] text-nordic-muted truncate">
                  {currentLocalTrack
                    ? `${currentLocalTrack.artist} • ${currentLocalTrack.ext.toUpperCase()}`
                    : s.musicStreamHint}
                </div>
                {snap.error && (
                  <div className="text-[10px] text-red-300 truncate mt-0.5">{snap.error}</div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const nextVol = snap.volume > 0 ? 0 : 0.7;
                    localMusicEngine.setVolume(nextVol);
                    void persistMusicPatch({ volume: nextVol });
                  }}
                  className="text-nordic-muted hover:text-nordic-text cursor-pointer"
                >
                  {snap.volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                <RealtimeSlider
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(snap.volume * 100)}
                  onChange={(pct) => localMusicEngine.setVolume(pct / 100)}
                  onCommit={(pct) => void persistMusicPatch({ volume: pct / 100 })}
                  ariaLabel="Local volume"
                  className="w-24"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-nordic-muted w-8 text-right">
                {formatSec(snap.currentTime)}
              </span>
              <RealtimeSlider
                min={0}
                max={Math.max(1, snap.duration)}
                step={0.5}
                value={snap.currentTime}
                disabled={snap.duration <= 0}
                onChange={(sec) => localMusicEngine.seek(sec)}
                ariaLabel="Track progress"
                className="flex-1"
              />
              <span className="text-[10px] font-mono text-nordic-muted w-8">{formatSec(snap.duration)}</span>
            </div>

            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleToggleShuffle}
                className={`p-1.5 rounded-md border cursor-pointer ${
                  snap.shuffle
                    ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
                title="Shuffle"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => localMusicEngine.previous()}
                className="p-1.5 rounded-md bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => localMusicEngine.togglePlayPause()}
                disabled={snap.tracks.length === 0}
                className="px-4 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-40 text-black font-bold text-xs flex items-center gap-1 cursor-pointer"
              >
                {snap.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{snap.playing ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => localMusicEngine.next()}
                className="p-1.5 rounded-md bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCycleRepeat}
                className={`p-1.5 rounded-md border cursor-pointer ${
                  snap.repeatMode !== 'off'
                    ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
                title={`Repeat: ${snap.repeatMode}`}
              >
                {snap.repeatMode === 'one' ? (
                  <Repeat1 className="w-3.5 h-3.5" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3.5 h-3.5 text-nordic-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={s.musicSearchPlaceholder}
                className="w-full pl-8 pr-2.5 py-1 rounded-lg bg-obsidian-surface border border-obsidian-border text-[11px] text-nordic-text focus:outline-none focus:border-emerald-primary"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleAddFolder()}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 flex items-center gap-1 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>{s.musicAddFolderBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadLibrary(true)}
              disabled={loading}
              className="p-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {folders.length > 0 && (
            <div className="flex flex-wrap gap-1 shrink-0">
              {folders.map((folder) => (
                <span
                  key={folder}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-obsidian-surface border border-obsidian-border text-[10px] text-nordic-muted"
                >
                  <span className="truncate max-w-[180px]" title={folder}>
                    {folder.split(/[\\/]/).pop() || folder}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveFolder(folder)}
                    className="hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
            {filteredTracks.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-1.5">
                <Music className="w-6 h-6 text-nordic-muted" />
                <div className="text-xs font-semibold text-nordic-text">{s.musicEmptyTitle}</div>
                <p className="text-[11px] text-nordic-muted max-w-xs">{s.musicEmptyDesc}</p>
              </div>
            ) : (
              filteredTracks.map(({ track, idx }) => {
                const isActive = idx === snap.currentIndex;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => localMusicEngine.playTrackAt(idx)}
                    className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                        : 'bg-obsidian-surface/60 hover:bg-obsidian-hover border-obsidian-border text-nordic-text'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold truncate">{track.title}</div>
                      <div className="text-[10px] text-nordic-muted truncate">{track.artist}</div>
                    </div>
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-nordic-muted shrink-0">
                      {track.ext}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
};
