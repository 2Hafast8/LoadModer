import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Box,
  Cpu,
  Flame,
  MapPin,
  Play,
  RefreshCw,
  Square,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type {
  LagChunkHotspot,
  LagDiagnosticsSnapshot,
  PrivacyGuardConfig,
  WaypointDimension,
} from '../../../../overlay/protocol.js';

function normalizeDimension(raw?: string): WaypointDimension {
  const s = (raw || '').toLowerCase();
  if (s.includes('nether')) return 'the_nether';
  if (s.includes('end')) return 'the_end';
  return 'overworld';
}

interface LagFinderPanelProps {
  privacyGuard: PrivacyGuardConfig;
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

export const LagFinderPanel: React.FC<LagFinderPanelProps> = ({
  privacyGuard,
  onToast,
}) => {
  const { t } = useLanguage();
  const w = t.overlayWorldHub;
  const [scan, setScan] = useState<LagDiagnosticsSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sparkBusy, setSparkBusy] = useState(false);

  const runScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.api.perfHub.runLagScan();
      setConnected(Boolean(res?.connected));
      if (res?.success && res.scan) {
        setScan(res.scan);
      } else {
        setScan(null);
        setError(res?.error || null);
      }
    } catch (err: any) {
      setError(err?.message || w.lagScanFailed);
    } finally {
      setLoading(false);
    }
  }, [w.lagScanFailed]);

  // On-demand scan strictly on mount (zero background polling when closed!)
  useEffect(() => {
    void runScan();
  }, [runScan]);

  const censorCoords = privacyGuard.enabled && privacyGuard.censorCoords;

  const handleSparkCmd = async (cmd: string) => {
    if (sparkBusy) return;
    setSparkBusy(true);
    try {
      const res = await window.api.perfHub.runSparkCommand(cmd);
      if (res?.success) {
        onToast('ok', w.lagSparkCmdSent.replace('{cmd}', cmd));
      } else {
        onToast('err', res?.error || w.lagScanFailed);
      }
    } catch (err: any) {
      onToast('err', err?.message || w.lagScanFailed);
    } finally {
      setSparkBusy(false);
    }
  };

  const handlePinHotspot = async (kind: 'Entity' | 'BlockEntity', spot: LagChunkHotspot) => {
    try {
      const status = await window.api.overlay.getStatus().catch(() => null);
      const tel = status?.telemetry;
      const dimension = normalizeDimension(tel?.dimension);
      const y = typeof tel?.y === 'number' && Number.isFinite(tel.y) ? Math.round(tel.y) : 70;
      const label = `${kind} Lag (${spot.count}x ${spot.topType})`;
      const res = await window.api.worldHub.upsertWaypoint({
        name: label,
        x: spot.blockX,
        y,
        z: spot.blockZ,
        dimension,
        color: '#FBBF24',
      });
      if (res?.success && res.saved?.id) {
        await window.api.worldHub.setWaypointHudConfig({
          pinned: true,
          activeWaypointId: res.saved.id,
        });
        onToast('ok', w.lagHotspotPinnedToast);
      }
    } catch {
      onToast('err', w.wpActionFailed);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-amber-400" />
          <h2 className="text-xs font-bold text-nordic-text">{w.lagTitle}</h2>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
            On-Demand (0% Idle)
          </span>
        </div>

        <button
          type="button"
          onClick={() => void runScan()}
          disabled={loading}
          className="px-2.5 py-1 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-50 text-black font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{w.lagScanNowBtn}</span>
        </button>
      </div>

      {!connected ? (
        <div className="py-10 text-center space-y-2">
          <Activity className="w-7 h-7 text-nordic-muted mx-auto" />
          <div className="text-xs font-semibold text-nordic-text">{w.notConnectedTitle}</div>
          <p className="text-[11px] text-nordic-muted max-w-xs mx-auto">{error || w.notConnectedDesc}</p>
        </div>
      ) : !scan || !scan.inWorld ? (
        <div className="py-10 text-center space-y-2">
          <Activity className="w-7 h-7 text-nordic-muted mx-auto" />
          <div className="text-xs font-semibold text-nordic-text">{w.serverNotInWorldTitle}</div>
          <p className="text-[11px] text-nordic-muted max-w-xs mx-auto">{w.lagNotInWorldDesc}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-xl bg-obsidian-surface/80 border border-obsidian-border">
              <div className="text-[9px] text-nordic-muted uppercase">FPS / TPS</div>
              <div className="text-xs font-mono font-bold text-emerald-300 mt-0.5">
                {scan.fps} FPS • {scan.estimatedTps.toFixed(1)} TPS
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-obsidian-surface/80 border border-obsidian-border">
              <div className="text-[9px] text-nordic-muted uppercase">JVM Heap</div>
              <div className="text-xs font-mono font-bold text-nordic-text mt-0.5">
                {scan.memoryUsedMb}/{scan.memoryMaxMb} MB ({scan.memoryPercent}%)
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-obsidian-surface/80 border border-obsidian-border">
              <div className="text-[9px] text-nordic-muted uppercase">{w.lagEntitiesLabel}</div>
              <div className="text-xs font-mono font-bold text-amber-300 mt-0.5">
                {scan.totalEntities} ({scan.loadedChunksScanned} chunks)
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-obsidian-surface/80 border border-obsidian-border">
              <div className="text-[9px] text-nordic-muted uppercase">{w.lagBlockEntitiesLabel}</div>
              <div className="text-xs font-mono font-bold text-sky-300 mt-0.5">
                {scan.totalBlockEntities}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-xs font-bold text-nordic-text">{w.lagSparkTitle}</span>
                <span
                  className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                    scan.spark.installed
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-obsidian-bg border-obsidian-border text-nordic-muted'
                  }`}
                >
                  {scan.spark.installed ? w.lagSparkDetected : w.lagSparkOptional}
                </span>
              </div>

              {scan.spark.installed && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    disabled={sparkBusy}
                    onClick={() => void handleSparkCmd('/spark tps')}
                    className="px-2 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] font-mono text-emerald-300 cursor-pointer"
                  >
                    /spark tps
                  </button>
                  <button
                    type="button"
                    disabled={sparkBusy}
                    onClick={() => void handleSparkCmd('/sparkc profiler start')}
                    className="px-2 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] font-mono text-amber-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-2.5 h-2.5" />
                    <span>Profiler</span>
                  </button>
                  <button
                    type="button"
                    disabled={sparkBusy}
                    onClick={() => void handleSparkCmd('/sparkc profiler stop')}
                    className="px-2 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] font-mono text-red-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Square className="w-2.5 h-2.5" />
                    <span>Stop</span>
                  </button>
                </div>
              )}
            </div>

            {scan.spark.apiAvailable ? (
              <div className="grid grid-cols-3 gap-2 text-[10px] font-mono">
                <div className="px-2 py-1 rounded bg-obsidian-bg/60 border border-obsidian-border">
                  <span className="text-nordic-muted block">Spark TPS (10s/1m)</span>
                  <span className="text-emerald-300 font-bold">
                    {scan.spark.tps10s?.toFixed(1) ?? '-'} / {scan.spark.tps1m?.toFixed(1) ?? '-'}
                  </span>
                </div>
                <div className="px-2 py-1 rounded bg-obsidian-bg/60 border border-obsidian-border">
                  <span className="text-nordic-muted block">MSPT (Mean/95th)</span>
                  <span className="text-amber-300 font-bold">
                    {scan.spark.msptMean?.toFixed(1) ?? '-'} / {scan.spark.mspt95th?.toFixed(1) ?? '-'} ms
                  </span>
                </div>
                <div className="px-2 py-1 rounded bg-obsidian-bg/60 border border-obsidian-border">
                  <span className="text-nordic-muted block">Process CPU</span>
                  <span className="text-sky-300 font-bold">
                    {scan.spark.cpuProcessPercent !== undefined
                      ? `${scan.spark.cpuProcessPercent.toFixed(1)}%`
                      : '-'}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-[10px] text-nordic-muted">{w.lagSparkHint}</p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-nordic-text">
                <Cpu className="w-3.5 h-3.5 text-amber-400" />
                <span>{w.lagTopEntitiesTitle}</span>
              </div>

              <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                {scan.topEntities.length === 0 ? (
                  <p className="text-[10px] text-nordic-muted">{w.lagNoneFound}</p>
                ) : (
                  scan.topEntities.map((item) => (
                    <div
                      key={item.type}
                      className="px-2 py-1 rounded bg-obsidian-bg/60 border border-obsidian-border flex items-center justify-between text-[11px]"
                    >
                      <span className="text-nordic-text truncate font-mono">{item.type}</span>
                      <span className="font-mono font-bold text-amber-300 shrink-0">{item.count}x</span>
                    </div>
                  ))
                )}
              </div>

              {scan.topEntityChunks.length > 0 && (
                <div className="pt-1.5 border-t border-obsidian-border/60 space-y-1">
                  <div className="text-[10px] font-semibold text-nordic-muted">{w.lagHotspotChunksTitle}</div>
                  {scan.topEntityChunks.map((spot) => (
                    <div
                      key={`ent-${spot.chunkX}-${spot.chunkZ}`}
                      className="px-2 py-1 rounded bg-obsidian-bg/60 border border-obsidian-border flex items-center justify-between gap-1.5 text-[10px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-nordic-text truncate">
                          {censorCoords ? '[HIDDEN CHUNK]' : `X:${spot.blockX} Z:${spot.blockZ}`} ({spot.distanceBlocks}m)
                        </div>
                        <div className="text-[9px] text-nordic-muted truncate">
                          {spot.count}x • top: {spot.topType}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handlePinHotspot('Entity', spot)}
                        className="px-1.5 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[9px] font-semibold text-emerald-300 flex items-center gap-0.5 cursor-pointer shrink-0"
                      >
                        <MapPin className="w-2.5 h-2.5" />
                        <span>Pin</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-nordic-text">
                <Box className="w-3.5 h-3.5 text-sky-400" />
                <span>{w.lagTopBlockEntitiesTitle}</span>
              </div>

              <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                {scan.topBlockEntities.length === 0 ? (
                  <p className="text-[10px] text-nordic-muted">{w.lagNoneFound}</p>
                ) : (
                  scan.topBlockEntities.map((item) => (
                    <div
                      key={item.type}
                      className="px-2 py-1 rounded bg-obsidian-bg/60 border border-obsidian-border flex items-center justify-between text-[11px]"
                    >
                      <span className="text-nordic-text truncate font-mono">{item.type}</span>
                      <span className="font-mono font-bold text-sky-300 shrink-0">{item.count}x</span>
                    </div>
                  ))
                )}
              </div>

              {scan.topBlockEntityChunks.length > 0 && (
                <div className="pt-1.5 border-t border-obsidian-border/60 space-y-1">
                  <div className="text-[10px] font-semibold text-nordic-muted">{w.lagHotspotChunksTitle}</div>
                  {scan.topBlockEntityChunks.map((spot) => (
                    <div
                      key={`be-${spot.chunkX}-${spot.chunkZ}`}
                      className="px-2 py-1 rounded bg-obsidian-bg/60 border border-obsidian-border flex items-center justify-between gap-1.5 text-[10px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-nordic-text truncate">
                          {censorCoords ? '[HIDDEN CHUNK]' : `X:${spot.blockX} Z:${spot.blockZ}`} ({spot.distanceBlocks}m)
                        </div>
                        <div className="text-[9px] text-nordic-muted truncate">
                          {spot.count}x • top: {spot.topType}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handlePinHotspot('BlockEntity', spot)}
                        className="px-1.5 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[9px] font-semibold text-emerald-300 flex items-center gap-0.5 cursor-pointer shrink-0"
                      >
                        <MapPin className="w-2.5 h-2.5" />
                        <span>Pin</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
