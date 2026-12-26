import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Download,
  MapPin,
  Pin,
  PinOff,
  Plus,
  Skull,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type {
  HudCornerPosition,
  OverlayTelemetry,
  PrivacyGuardConfig,
  WaypointDimension,
  WaypointEntry,
  WaypointHudConfig,
} from '../../../../overlay/protocol.js';

interface WaypointsPanelProps {
  privacyGuard: PrivacyGuardConfig;
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

const DEFAULT_WP_HUD: WaypointHudConfig = {
  pinned: false,
  position: 'top-right',
  compact: true,
  autoDeathPin: true,
  activeWaypointId: '',
};

const COLOR_PRESETS = ['#34D399', '#38BDF8', '#FBBF24', '#F87171', '#C084FC', '#FFFFFF'];

function normalizeDimFromTelemetry(raw?: string): WaypointDimension {
  const s = (raw || '').toLowerCase();
  if (s.includes('nether')) return 'the_nether';
  if (s.includes('end')) return 'the_end';
  return 'overworld';
}

export const WaypointsPanel: React.FC<WaypointsPanelProps> = ({
  privacyGuard,
  onToast,
}) => {
  const { t } = useLanguage();
  const w = t.overlayWorldHub;
  const [waypoints, setWaypoints] = useState<WaypointEntry[]>([]);
  const [hud, setHud] = useState<WaypointHudConfig>(DEFAULT_WP_HUD);
  const [xaeroDetected, setXaeroDetected] = useState(false);
  const [xaeroFileCount, setXaeroFileCount] = useState(0);
  const [activeScope, setActiveScope] = useState<{
    inWorld: boolean;
    worldKey: string;
    worldLabel: string;
    scopeKind: string;
    xaeroDirHint: string;
  }>({ inWorld: false, worldKey: '', worldLabel: '', scopeKind: 'none', xaeroDirHint: '' });
  const [selectedWorldKey, setSelectedWorldKey] = useState('');
  const selectedWorldKeyRef = useRef(selectedWorldKey);
  selectedWorldKeyRef.current = selectedWorldKey;
  const activeScopeWorldKeyRef = useRef(activeScope.worldKey);
  activeScopeWorldKeyRef.current = activeScope.worldKey;
  const [selectedSubWorldId, setSelectedSubWorldId] = useState('all');
  const [availableScopes, setAvailableScopes] = useState<
    Array<{ worldKey: string; label: string; kind: string; count: number; xaeroWorldDir?: string }>
  >([]);
  const [matchedXaeroGroup, setMatchedXaeroGroup] = useState<{
    worldDirName: string;
    displayLabel: string;
    subWorlds: Array<{ fileName: string; subWorldId: string; label: string }>;
  } | null>(null);
  const [telemetry, setTelemetry] = useState<OverlayTelemetry | null>(null);
  const [dimFilter, setDimFilter] = useState<'all' | WaypointDimension>('all');
  const [showAddForm, setShowAddForm] = useState(false);

  const [nameDraft, setNameDraft] = useState('');
  const [xDraft, setXDraft] = useState('0');
  const [yDraft, setYDraft] = useState('64');
  const [zDraft, setZDraft] = useState('0');
  const [dimDraft, setDimDraft] = useState<WaypointDimension>('overworld');
  const [colorDraft, setColorDraft] = useState('#34D399');

  const loadWaypoints = useCallback(async (opts?: { worldKey?: string; subWorldId?: string }) => {
    try {
      const [wpRes, status] = await Promise.all([
        window.api.worldHub.getWaypoints(opts),
        window.api.overlay.getStatus().catch(() => null),
      ]);
      if (wpRes?.success) {
        setWaypoints(wpRes.waypoints || []);
        if (wpRes.waypointHud) setHud(wpRes.waypointHud);
        setXaeroDetected(Boolean(wpRes.xaeroDetected));
        setXaeroFileCount(Number(wpRes.xaeroFileCount || 0));
        if (wpRes.activeScope) setActiveScope(wpRes.activeScope);
        setSelectedWorldKey(wpRes.selectedWorldKey || '');
        setSelectedSubWorldId(wpRes.selectedSubWorldId || 'all');
        setAvailableScopes(wpRes.availableScopes || []);
        setMatchedXaeroGroup(wpRes.matchedXaeroGroup || null);
      }
      if (status?.telemetry) {
        setTelemetry(status.telemetry);
      }
    } catch {}
  }, []);

  useEffect(() => {
    void loadWaypoints();
    const unsubWp = window.api.worldHub.onWaypointsChanged((payload: any) => {
      if (payload?.waypointHud) setHud(payload.waypointHud);
      if (Array.isArray(payload?.waypoints)) {
        if (
          !payload.worldKey ||
          payload.worldKey === selectedWorldKeyRef.current ||
          activeScopeWorldKeyRef.current === payload.worldKey
        ) {
          setWaypoints(payload.waypoints);
        }
      }
    });
    const unsubCtx = window.api.worldHub.onWorldContextChanged(() => {
      void loadWaypoints();
    });
    const unsubTel = window.api.overlay.onTelemetry((tel: any) => {
      setTelemetry(tel);
    });
    return () => {
      unsubWp();
      unsubCtx();
      unsubTel();
    };
  }, [loadWaypoints]);

  const censorCoords = privacyGuard.enabled && privacyGuard.censorCoords;

  const updateHud = async (patch: Partial<WaypointHudConfig>) => {
    setHud((prev) => ({ ...prev, ...patch }));
    try {
      const res = await window.api.worldHub.setWaypointHudConfig(patch);
      if (res?.waypointHud) setHud(res.waypointHud);
    } catch {}
  };

  const handleUseCurrentPos = () => {
    if (!telemetry?.inWorld) {
      onToast('warn', w.wpNotInWorldWarn);
      return;
    }
    setXDraft(String(Math.round(telemetry.x ?? 0)));
    setYDraft(String(Math.round(telemetry.y ?? 64)));
    setZDraft(String(Math.round(telemetry.z ?? 0)));
    setDimDraft(normalizeDimFromTelemetry(telemetry.dimension));
  };

  const handleAddWaypoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWorldKey) {
      onToast('warn', w.wpNotInWorldWarn);
      return;
    }
    const cleanName = nameDraft.trim() || 'Waypoint';
    try {
      const res = await window.api.worldHub.upsertWaypoint({
        name: cleanName,
        x: Math.round(Number(xDraft) || 0),
        y: Math.round(Number(yDraft) || 64),
        z: Math.round(Number(zDraft) || 0),
        dimension: dimDraft,
        color: colorDraft,
        worldKey: selectedWorldKey,
        subWorldId: selectedSubWorldId !== 'all' ? selectedSubWorldId : undefined,
      });
      if (res?.success) {
        setWaypoints(res.waypoints || []);
        setNameDraft('');
        setShowAddForm(false);
        onToast('ok', w.wpSavedToast.replace('{name}', cleanName));
      }
    } catch {
      onToast('err', w.wpActionFailed);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await window.api.worldHub.deleteWaypoint(id, selectedWorldKey || undefined);
      if (res?.success) {
        setWaypoints(res.waypoints || []);
        if (res.waypointHud) setHud(res.waypointHud);
      }
    } catch {}
  };

  const selectedSubWorldFile = useMemo(() => {
    if (!matchedXaeroGroup || selectedSubWorldId === 'all') return undefined;
    return matchedXaeroGroup.subWorlds.find((s) => s.subWorldId === selectedSubWorldId)?.fileName;
  }, [matchedXaeroGroup, selectedSubWorldId]);

  const handleImportXaero = async () => {
    try {
      const res = await window.api.worldHub.importXaeroWaypoints({
        worldKey: selectedWorldKey || undefined,
        xaeroWorldDir: matchedXaeroGroup?.worldDirName || activeScope.xaeroDirHint || undefined,
        xaeroSubWorldFile: selectedSubWorldFile,
      });
      if (res?.success) {
        setWaypoints(res.waypoints || []);
        setXaeroDetected(Boolean(res.xaeroDetected));
        onToast('ok', w.wpXaeroImportedToast.replace('{count}', String(res.importedCount || 0)));
        void loadWaypoints({ worldKey: selectedWorldKey, subWorldId: selectedSubWorldId });
      } else {
        onToast('warn', res?.error || w.wpActionFailed);
      }
    } catch {
      onToast('err', w.wpActionFailed);
    }
  };

  const handleExportXaero = async () => {
    try {
      const res = await window.api.worldHub.exportXaeroWaypoints({
        worldKey: selectedWorldKey || undefined,
        xaeroWorldDir: matchedXaeroGroup?.worldDirName || activeScope.xaeroDirHint || undefined,
        xaeroSubWorldFile: selectedSubWorldFile,
      });
      if (res?.success) {
        onToast('ok', w.wpXaeroExportedToast.replace('{count}', String(res.exportedCount || 0)));
        void loadWaypoints({ worldKey: selectedWorldKey, subWorldId: selectedSubWorldId });
      } else {
        onToast('warn', res?.error || w.wpActionFailed);
      }
    } catch {
      onToast('err', w.wpActionFailed);
    }
  };

  const filteredWaypoints = useMemo(() => {
    if (dimFilter === 'all') return waypoints;
    return waypoints.filter((wp) => wp.dimension === dimFilter);
  }, [dimFilter, waypoints]);

  const computeDistanceLabel = (wp: WaypointEntry): string | null => {
    if (!telemetry?.inWorld || telemetry.x === undefined || telemetry.z === undefined) return null;
    const playerDim = normalizeDimFromTelemetry(telemetry.dimension);
    if (playerDim !== wp.dimension) return null;
    const d = Math.round(Math.hypot(wp.x - telemetry.x, wp.z - telemetry.z));
    return `${d}m`;
  };

  return (
    <div className="h-full flex flex-col overflow-hidden p-3.5 gap-2.5">
      <div className="px-3 py-2 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void updateHud({ pinned: !hud.pinned })}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                hud.pinned
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                  : 'bg-obsidian-card border-obsidian-border text-nordic-text hover:bg-obsidian-hover'
              }`}
            >
              {hud.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              <span>{hud.pinned ? w.wpUnpinHudBtn : w.wpPinHudBtn}</span>
            </button>

            <label className="flex items-center gap-1.5 text-[10px] text-nordic-text cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hud.autoDeathPin}
                onChange={(e) => void updateHud({ autoDeathPin: e.target.checked })}
                className="accent-emerald-400"
              />
              <Skull className="w-3 h-3 text-red-400" />
              <span>{w.wpAutoDeathLabel}</span>
            </label>
          </div>

          <div className="flex items-center gap-1">
            {(['top-left', 'top-right', 'bottom-left', 'bottom-right'] as HudCornerPosition[]).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => void updateHud({ position: pos })}
                className={`px-1.5 py-0.5 rounded text-[9px] font-medium border cursor-pointer ${
                  hud.position === pos
                    ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                    : 'bg-obsidian-bg border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {pos === 'top-left' ? 'TL' : pos === 'top-right' ? 'TR' : pos === 'bottom-left' ? 'BL' : 'BR'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-obsidian-border/60">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] min-w-0">
            <span className="text-nordic-muted shrink-0">
              {activeScope.inWorld ? w.scopeActiveLabel : w.scopeHomescreenLabel}:
            </span>
            {activeScope.inWorld ? (
              <span className="font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 truncate max-w-[200px]">
                {activeScope.worldLabel || activeScope.worldKey}
              </span>
            ) : availableScopes.length > 0 ? (
              <select
                value={selectedWorldKey}
                onChange={(e) => {
                  const nextKey = e.target.value;
                  setSelectedWorldKey(nextKey);
                  setSelectedSubWorldId('all');
                  void loadWaypoints({ worldKey: nextKey, subWorldId: 'all' });
                }}
                className="px-1.5 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-[10px] text-nordic-text max-w-[180px]"
              >
                {availableScopes.map((sc) => (
                  <option key={sc.worldKey} value={sc.worldKey}>
                    {sc.label} ({sc.kind})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-nordic-muted italic">{w.scopeNoneSaved}</span>
            )}

            {matchedXaeroGroup && matchedXaeroGroup.subWorlds.length > 1 && (
              <select
                value={selectedSubWorldId}
                onChange={(e) => {
                  const nextSub = e.target.value;
                  setSelectedSubWorldId(nextSub);
                  void loadWaypoints({ worldKey: selectedWorldKey, subWorldId: nextSub });
                }}
                title={w.scopeSubWorldLabel}
                className="px-1.5 py-0.5 rounded bg-obsidian-bg border border-emerald-500/35 text-[10px] text-emerald-200 max-w-[140px]"
              >
                <option value="all">{w.scopeSubWorldAll}</option>
                {matchedXaeroGroup.subWorlds.map((sw) => (
                  <option key={sw.subWorldId} value={sw.subWorldId}>
                    {sw.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                matchedXaeroGroup
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-obsidian-bg border-obsidian-border text-nordic-muted'
              }`}
              title={matchedXaeroGroup ? matchedXaeroGroup.worldDirName : w.wpXaeroStandalone}
            >
              {matchedXaeroGroup
                ? `Xaero (${xaeroFileCount})`
                : xaeroDetected
                ? `${w.wpXaeroFound} (0)`
                : w.wpXaeroStandalone}
            </span>
            <button
              type="button"
              disabled={!selectedWorldKey && !matchedXaeroGroup}
              onClick={() => void handleImportXaero()}
              className="px-2 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-40 border border-obsidian-border text-[10px] font-semibold text-nordic-text flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3 text-emerald-400" />
              <span>{w.wpXaeroImportBtn}</span>
            </button>
            <button
              type="button"
              disabled={waypoints.length === 0 || !selectedWorldKey}
              onClick={() => void handleExportXaero()}
              className="px-2 py-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-40 border border-obsidian-border text-[10px] font-semibold text-nordic-text flex items-center gap-1 cursor-pointer"
            >
              <Upload className="w-3 h-3 text-sky-400" />
              <span>{w.wpXaeroExportBtn}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          {(
            [
              ['all', w.wpDimAll],
              ['overworld', 'Overworld'],
              ['the_nether', 'Nether'],
              ['the_end', 'The End'],
            ] as ['all' | WaypointDimension, string][]
          ).map(([d, label]) => (
            <button
              key={d}
              type="button"
              onClick={() => setDimFilter(d)}
              className={`px-2 py-1 rounded-md border text-[10px] font-semibold cursor-pointer ${
                dimFilter === d
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                  : 'bg-obsidian-surface border-obsidian-border text-nordic-muted hover:text-nordic-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            if (!showAddForm && telemetry?.inWorld) {
              setXDraft(String(Math.round(telemetry.x ?? 0)));
              setYDraft(String(Math.round(telemetry.y ?? 64)));
              setZDraft(String(Math.round(telemetry.z ?? 0)));
              setDimDraft(normalizeDimFromTelemetry(telemetry.dimension));
            }
            setShowAddForm((prev) => !prev);
          }}
          className="px-2.5 py-1 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-[11px] flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{w.wpAddBtn}</span>
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={(e) => void handleAddWaypoint(e)}
          className="p-2.5 rounded-xl bg-obsidian-surface/90 border border-emerald-500/40 space-y-2 shrink-0"
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder={w.wpNamePlaceholder}
              className="flex-1 min-w-[130px] px-2.5 py-1 rounded bg-obsidian-bg border border-obsidian-border text-[11px] text-nordic-text focus:outline-none focus:border-emerald-primary"
            />
            <select
              value={dimDraft}
              onChange={(e) => setDimDraft(e.target.value as WaypointDimension)}
              className="px-2 py-1 rounded bg-obsidian-bg border border-obsidian-border text-[11px] text-nordic-text"
            >
              <option value="overworld">Overworld</option>
              <option value="the_nether">Nether</option>
              <option value="the_end">The End</option>
            </select>
            <button
              type="button"
              onClick={handleUseCurrentPos}
              className="px-2 py-1 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] font-semibold text-emerald-300 flex items-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-3 h-3" />
              <span>{w.wpUseCurrentPosBtn}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['X', 'Y', 'Z'] as const).map((axis) => {
              const val = axis === 'X' ? xDraft : axis === 'Y' ? yDraft : zDraft;
              const setter = axis === 'X' ? setXDraft : axis === 'Y' ? setYDraft : setZDraft;
              return (
                <label key={axis} className="flex items-center gap-1 text-[10px] font-mono text-nordic-muted">
                  <span>{axis}</span>
                  <input
                    type="number"
                    value={val}
                    onChange={(e) => setter(e.target.value)}
                    className="w-16 px-1.5 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-[11px] text-nordic-text"
                  />
                </label>
              );
            })}

            <div className="flex items-center gap-1 ml-1">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColorDraft(c)}
                  className={`w-4 h-4 rounded-full border-2 cursor-pointer ${
                    colorDraft === c ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>

            <button
              type="submit"
              className="ml-auto px-3 py-1 rounded bg-emerald-primary hover:bg-emerald-active text-black font-bold text-[11px] cursor-pointer"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
        {filteredWaypoints.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-1.5">
            <MapPin className="w-6 h-6 text-nordic-muted" />
            <div className="text-xs font-semibold text-nordic-text">{w.wpEmptyTitle}</div>
            <p className="text-[11px] text-nordic-muted max-w-xs">{w.wpEmptyDesc}</p>
          </div>
        ) : (
          filteredWaypoints.map((wp) => {
            const isTracked = hud.activeWaypointId === wp.id;
            const dist = computeDistanceLabel(wp);
            return (
              <div
                key={wp.id}
                className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                  isTracked
                    ? 'bg-emerald-500/12 border-emerald-500/50'
                    : 'bg-obsidian-surface/65 border-obsidian-border'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: wp.color || '#34D399' }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {wp.isDeath && <Skull className="w-3 h-3 text-red-400 shrink-0" />}
                      <span className="text-xs font-bold text-nordic-text truncate">{wp.name}</span>
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-nordic-muted">
                        {wp.dimension === 'the_nether' ? 'Nether' : wp.dimension === 'the_end' ? 'End' : 'Overworld'}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-nordic-muted">
                      {censorCoords ? 'XYZ: [HIDDEN]' : `X: ${wp.x}  Y: ${wp.y}  Z: ${wp.z}`}
                      {dist && <span className="text-emerald-300 ml-2">• {dist}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void updateHud({
                        activeWaypointId: isTracked ? '' : wp.id,
                        pinned: isTracked ? hud.pinned : true,
                      })
                    }
                    className={`px-2 py-1 rounded-md border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                      isTracked
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                        : 'bg-obsidian-card hover:bg-obsidian-hover border-obsidian-border text-nordic-text'
                    }`}
                  >
                    <Compass className="w-3 h-3" />
                    <span>{isTracked ? w.wpTrackingBtn : w.wpTrackBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(wp.id)}
                    className="p-1.5 rounded-md bg-obsidian-card hover:bg-red-500/20 border border-obsidian-border hover:border-red-500/40 text-nordic-muted hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
