import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Video,
  Square,
  Scissors,
  FolderOpen,
  RefreshCw,
  Radio,
  ShieldCheck,
  Pause,
  Link2,
  Unlink,
  History,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import { CustomSelect } from '../../components/CustomSelect.js';
import { overlayRecorderEngine, type RecorderRuntimeState } from './recorderEngine.js';

interface RecorderPanelProps {
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
  onRecordingStateChange?: (recording: boolean) => void;
}

const formatDuration = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/**
 * Isolated status badge synchronized across both OSR and Clean Capture windows via Main Process.
 * Zero continuous CSS animations (no animate-pulse) so OSR drops cleanly to idle FPS.
 */
const RecorderStatusBadge: React.FC = React.memo(() => {
  const { t } = useLanguage();
  const om = t.overlayMedia;
  const [state, setState] = useState<RecorderRuntimeState>(() => overlayRecorderEngine.getState());

  useEffect(() => {
    return overlayRecorderEngine.subscribe((next) => {
      setState(next);
    });
  }, []);

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded-full border ${
        state.mode === 'recording'
          ? 'bg-red-500/20 border-red-500/50 text-red-300'
          : state.mode === 'clipping'
          ? 'bg-sky-500/20 border-sky-500/50 text-sky-200'
          : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
      }`}
    >
      {state.mode !== 'idle' && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            state.mode === 'clipping' ? 'bg-sky-400' : 'bg-red-400'
          }`}
        />
      )}
      <span>
        {state.mode === 'recording'
          ? `${om.recStatusRecording} • ${formatDuration(state.elapsedSec)}`
          : state.mode === 'clipping'
          ? `${om.recStatusBufferArmed} • ${formatDuration(state.elapsedSec)} / ${formatDuration(state.clipDurationSec)}`
          : om.recStatusIdle}
      </span>
    </span>
  );
});

RecorderStatusBadge.displayName = 'RecorderStatusBadge';

export const RecorderPanel: React.FC<RecorderPanelProps> = React.memo(({
  onToast,
  onRecordingStateChange,
}) => {
  const { t } = useLanguage();
  const om = t.overlayMedia;

  const initialEngine = overlayRecorderEngine.getState();
  const [activeMode, setActiveMode] = useState<'idle' | 'recording' | 'clipping'>(initialEngine.mode);
  const prevBusyRef = useRef(initialEngine.mode !== 'idle');
  const onRecordingStateChangeRef = useRef(onRecordingStateChange);
  onRecordingStateChangeRef.current = onRecordingStateChange;

  const [settings, setSettings] = useState({
    fps: 60 as 30 | 60,
    bitrateMbps: 12,
    format: 'webm' as 'webm' | 'mp4',
    captureSystemAudio: true,
    captureMic: false,
    outputDir: '',
    replayDurationSec: 30 as 15 | 30 | 60 | 120,
    cleanCapture: true,
    restoreFullscreenAfterRecord: true,
  });
  const [sources, setSources] = useState<
    Array<{ id: string; name: string; type: 'screen' | 'window'; isMinecraft: boolean; isPrimaryDisplay?: boolean }>
  >([]);
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [loadingSources, setLoadingSources] = useState(false);

  const [obsForm, setObsForm] = useState({ host: '127.0.0.1', port: 4455, password: '' });
  const [obsStatus, setObsStatus] = useState<{
    connected: boolean;
    connecting: boolean;
    recording: boolean;
    paused: boolean;
    replayBufferActive: boolean;
    currentScene: string;
    scenes: string[];
    lastError?: string;
  }>({
    connected: false,
    connecting: false,
    recording: false,
    paused: false,
    replayBufferActive: false,
    currentScene: '',
    scenes: [],
  });

  const loadSources = useCallback(async (forceRefresh = false) => {
    setLoadingSources(true);
    try {
      const res = await window.api.media.getCaptureSources({ forceRefresh });
      if (res.success && Array.isArray(res.sources)) {
        setSources(res.sources);
        setSelectedSourceId((prev) => {
          if (prev && res.sources.some((s: any) => s.id === prev)) return prev;
          return res.sources[0]?.id || '';
        });
      }
    } finally {
      setLoadingSources(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const unsubRec = overlayRecorderEngine.subscribe((next) => {
      setActiveMode((prev) => (prev === next.mode ? prev : next.mode));
      const isNowBusy = next.mode !== 'idle';
      if (prevBusyRef.current !== isNowBusy) {
        prevBusyRef.current = isNowBusy;
        onRecordingStateChangeRef.current?.(isNowBusy);
      }
    });
    void window.api.media
      .getSettings()
      .then((res: any) => {
        if (active && res?.recorder) setSettings(res.recorder);
      })
      .catch(() => {});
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
    const unsubObs = window.api.obs.onStatusChanged((next: any) => {
      if (active && next) setObsStatus(next);
    });
    void loadSources(false);
    return () => {
      active = false;
      unsubRec();
      unsubObs();
    };
  }, [loadSources]);

  const updateRecorderSetting = async (patch: Partial<typeof settings>) => {
    const merged = { ...settings, ...patch };
    setSettings(merged);
    await window.api.media.updateSettings(merged).catch(() => {});
  };

  const handleToggleRecording = async () => {
    try {
      if (activeMode !== 'idle') {
        await overlayRecorderEngine.requestStop({
          format: settings.format,
          outputDir: settings.outputDir,
          restoreFullscreenAfterRecord: settings.restoreFullscreenAfterRecord,
        });
        return;
      }
      if (!selectedSourceId) {
        onToast('warn', om.recNoSources);
        return;
      }
      await overlayRecorderEngine.requestStartRecording({
        sourceId: selectedSourceId,
        fps: settings.fps,
        bitrateMbps: settings.bitrateMbps,
        format: settings.format,
        captureSystemAudio: settings.captureSystemAudio,
        captureMic: settings.captureMic,
        cleanCapture: settings.cleanCapture,
        restoreFullscreenAfterRecord: settings.restoreFullscreenAfterRecord,
        outputDir: settings.outputDir,
      });
    } catch (err: any) {
      onToast('err', om.recErrorToast.replace('{error}', err?.message || 'Capture failed'));
    }
  };

  const handleQuickClip = async () => {
    try {
      if (activeMode === 'clipping') {
        await overlayRecorderEngine.requestStop({
          format: settings.format,
          outputDir: settings.outputDir,
          restoreFullscreenAfterRecord: settings.restoreFullscreenAfterRecord,
        });
        return;
      }
      if (activeMode === 'recording') {
        onToast('warn', om.recStatusRecording);
        return;
      }
      if (!selectedSourceId) {
        onToast('warn', om.recNoSources);
        return;
      }
      await overlayRecorderEngine.requestQuickClip({
        sourceId: selectedSourceId,
        fps: settings.fps,
        bitrateMbps: settings.bitrateMbps,
        format: settings.format,
        captureSystemAudio: settings.captureSystemAudio,
        captureMic: settings.captureMic,
        cleanCapture: settings.cleanCapture,
        restoreFullscreenAfterRecord: settings.restoreFullscreenAfterRecord,
        durationSec: settings.replayDurationSec,
        outputDir: settings.outputDir,
      });
    } catch (err: any) {
      onToast('err', om.recErrorToast.replace('{error}', err?.message || 'Quick Clip failed'));
    }
  };

  const handleObsConnect = async () => {
    try {
      const res = await window.api.obs.connect({
        host: obsForm.host,
        port: Number(obsForm.port) || 4455,
        password: obsForm.password,
      });
      if (res.status) setObsStatus(res.status);
      if (res.success) {
        onToast('ok', om.obsConnectedToast);
      } else {
        onToast('err', res.error || 'OBS connection failed');
      }
    } catch (err: any) {
      onToast('err', err?.message || 'OBS connection failed');
    }
  };

  const handleObsAction = async (action: 'startRecord' | 'stopRecord' | 'togglePause' | 'saveReplay') => {
    try {
      const res = await window.api.obs.action(action);
      if (res.status) setObsStatus(res.status);
      if (res.success) {
        onToast('ok', om.obsActionToast);
      } else {
        onToast('err', res.error || 'OBS command failed');
      }
    } catch (err: any) {
      onToast('err', err?.message || 'OBS command failed');
    }
  };

  const formatSourceLabel = (s: { name: string; type: 'screen' | 'window'; isMinecraft: boolean; isPrimaryDisplay?: boolean }) => {
    if (s.type === 'screen') {
      return s.isPrimaryDisplay ? `★ ${s.name} (DXGI • Smooth & Clean)` : `${s.name} (Display)`;
    }
    return s.isMinecraft ? `${s.name} (Window)` : s.name;
  };

  return (
    <div className="h-full overflow-y-auto p-3.5 space-y-3.5 text-xs">
      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Video className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="font-bold text-nordic-text">{om.recSectionTitle}</h3>
          </div>
          <RecorderStatusBadge />
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <label className="text-[10px] text-nordic-muted block mb-1">{om.recSourceLabel}</label>
            <CustomSelect
              value={selectedSourceId}
              options={
                sources.length > 0
                  ? sources.map((s) => ({
                      value: s.id,
                      label: formatSourceLabel(s),
                    }))
                  : [{ value: '', label: om.recNoSources }]
              }
              onChange={setSelectedSourceId}
              className="w-full"
            />
          </div>
          <button
            type="button"
            disabled={loadingSources}
            onClick={() => void loadSources(true)}
            className="mt-4 px-2.5 py-1.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer disabled:opacity-50"
            title={om.recRefreshSources}
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(100px,1fr))] gap-2">
          <div>
            <label className="text-[10px] text-nordic-muted block mb-1">{om.recFpsLabel}</label>
            <CustomSelect
              value={String(settings.fps)}
              options={[
                { value: '30', label: '30 FPS' },
                { value: '60', label: '60 FPS' },
              ]}
              onChange={(v) => void updateRecorderSetting({ fps: v === '30' ? 30 : 60 })}
              className="w-full"
            />
          </div>
          <div>
            <label className="text-[10px] text-nordic-muted block mb-1">{om.recBitrateLabel}</label>
            <CustomSelect
              value={String(settings.bitrateMbps)}
              options={[
                { value: '6', label: '6 Mbps' },
                { value: '10', label: '10 Mbps' },
                { value: '12', label: '12 Mbps' },
                { value: '14', label: '14 Mbps' },
                { value: '18', label: '18 Mbps' },
                { value: '24', label: '24 Mbps' },
              ]}
              onChange={(v) => void updateRecorderSetting({ bitrateMbps: Number(v) || 12 })}
              className="w-full"
            />
          </div>
          <div>
            <label className="text-[10px] text-nordic-muted block mb-1">{om.recFormatLabel}</label>
            <CustomSelect
              value={settings.format}
              options={[
                { value: 'webm', label: '.webm (HW)' },
                { value: 'mp4', label: '.mp4 (H264)' },
              ]}
              onChange={(v) => void updateRecorderSetting({ format: v === 'mp4' ? 'mp4' : 'webm' })}
              className="w-full"
            />
          </div>
          <div>
            <label className="text-[10px] text-nordic-muted block mb-1">{om.recReplayLenLabel}</label>
            <CustomSelect
              value={String(settings.replayDurationSec)}
              options={[
                { value: '15', label: '15s' },
                { value: '30', label: '30s' },
                { value: '60', label: '60s' },
                { value: '120', label: '120s' },
              ]}
              onChange={(v) =>
                void updateRecorderSetting({ replayDurationSec: Number(v) as 15 | 30 | 60 | 120 })
              }
              className="w-full"
            />
          </div>
        </div>

        <div className="space-y-1.5 pt-1 border-t border-obsidian-border/60">
          <div className="flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-nordic-text cursor-pointer">
              <input
                type="checkbox"
                checked={settings.captureSystemAudio}
                onChange={(e) => void updateRecorderSetting({ captureSystemAudio: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>{om.recSystemAudio}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-nordic-text cursor-pointer">
              <input
                type="checkbox"
                checked={settings.captureMic}
                onChange={(e) => void updateRecorderSetting({ captureMic: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>{om.recMicAudio}</span>
            </label>
          </div>

          <label className="flex items-start gap-2 p-2 rounded-lg bg-obsidian-card/80 border border-emerald-primary/25 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.cleanCapture}
              onChange={(e) => void updateRecorderSetting({ cleanCapture: e.target.checked })}
              className="accent-emerald-500 mt-0.5"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{om.recCleanCapture}</span>
              </div>
              <div className="text-[10px] text-nordic-muted leading-snug">{om.recCleanCaptureDesc}</div>
            </div>
          </label>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-nordic-muted cursor-pointer">
            <input
              type="checkbox"
              checked={settings.restoreFullscreenAfterRecord}
              onChange={(e) =>
                void updateRecorderSetting({ restoreFullscreenAfterRecord: e.target.checked })
              }
              className="accent-emerald-500"
            />
            <span>{om.recRestoreFullscreen}</span>
          </label>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={activeMode === 'clipping'}
            onClick={() => void handleToggleRecording()}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 ${
              activeMode === 'recording'
                ? 'bg-red-500 hover:bg-red-400 text-white'
                : 'bg-emerald-primary hover:bg-emerald-active text-black'
            }`}
          >
            {activeMode === 'recording' ? <Square className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
            <span>{activeMode === 'recording' ? om.recStopBtn : om.recStartBtn}</span>
          </button>

          <button
            type="button"
            disabled={activeMode === 'recording'}
            onClick={() => void handleQuickClip()}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 ${
              activeMode === 'clipping'
                ? 'bg-sky-500/25 border-sky-400/60 text-sky-200 hover:bg-sky-500/35'
                : 'bg-obsidian-card hover:bg-obsidian-hover border-obsidian-border text-nordic-text'
            }`}
          >
            {activeMode === 'clipping' ? <Square className="w-3.5 h-3.5" /> : <Scissors className="w-3.5 h-3.5 text-sky-400" />}
            <span>
              {activeMode === 'clipping'
                ? om.recStopReplayBtn
                : om.recSaveReplayBtn.replace('{sec}', String(settings.replayDurationSec))}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void window.api.media.openRecordingsFolder(settings.outputDir).catch(() => {})}
            className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text text-xs flex items-center gap-1 cursor-pointer ml-auto"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{om.recOpenFolderBtn}</span>
          </button>
        </div>
      </section>

      <section className="p-3.5 rounded-xl bg-obsidian-surface/75 border border-obsidian-border space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-sky-400 shrink-0" />
            <h3 className="font-bold text-nordic-text">{om.obsSectionTitle}</h3>
          </div>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
              obsStatus.connected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {obsStatus.connected ? om.obsConnectedBadge : om.obsDisconnectedBadge}
          </span>
        </div>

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
                    .then((r: any) => r?.status && setObsStatus(r.status))
                    .catch(() => {})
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
                    if (r?.status) setObsStatus(r.status);
                    if (r?.success) onToast('ok', om.obsActionToast);
                  })
                  .catch(() => {});
              }}
              className="w-full"
            />
          </div>
        )}
      </section>
    </div>
  );
});

RecorderPanel.displayName = 'RecorderPanel';
