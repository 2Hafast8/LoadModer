import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Layers,
  List,
  RefreshCw,
  FolderOpen,
  Search,
  CheckSquare,
  Square,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Info,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import { CustomSelect } from '../../components/CustomSelect.js';
import {
  createOnDemandVoxel3dRenderer,
  type OnDemandVoxel3dRenderer,
} from './voxelWebglRenderer.js';
import type { PowerProfileId } from '../../../../overlay/protocol.js';

type ViewerMode = '2d' | '3d' | 'list';
type SliceAxisView = 'y+' | 'y-' | 'x+' | 'x-' | 'z+' | 'z-';

interface SchematicFileItem {
  fileName: string;
  relPath: string;
  format: 'litematic' | 'schem' | 'schematic';
  sizeBytes: number;
  mtimeMs: number;
}

interface SchematicMaterial {
  blockId: string;
  displayName: string;
  color: [number, number, number];
  count: number;
  shulkers: number;
  stacks: number;
  remainder: number;
}

interface ParsedSchematic {
  fileName: string;
  relPath: string;
  name: string;
  author: string;
  format: 'litematic' | 'schem' | 'schematic';
  width: number;
  height: number;
  length: number;
  regionCount: number;
  totalBlocks: number;
  nonAirBlocks: number;
  materials: SchematicMaterial[];
  previewWidth: number;
  previewHeight: number;
  previewLength: number;
  previewScale: number;
  palette: Array<{ blockId: string; displayName: string; color: [number, number, number] }>;
  voxels: number[];
}

interface HoverBlockInfo {
  displayName: string;
  blockId: string;
  x: number;
  y: number;
  z: number;
  totalCount?: number;
}

interface RealtimeLayerScrubberProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}

/**
 * Pointer-captured realtime scrubber bar: never loses drag when cursor moves fast
 * outside the track in OSR or Native Overlay mode, and coalesces updates via rAF.
 */
const RealtimeLayerScrubber: React.FC<RealtimeLayerScrubberProps> = ({
  label,
  value,
  min,
  max,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const pendingValRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastEmittedRef = useRef<number>(value);

  useEffect(() => {
    lastEmittedRef.current = value;
  }, [value]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const safeMax = Math.max(min, max);
  const span = Math.max(1, safeMax - min);
  const pct = safeMax === min ? 100 : ((value - min) / span) * 100;

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1 : -1;
      onChange(Math.max(min, Math.min(safeMax, lastEmittedRef.current + delta)));
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [min, onChange, safeMax]);

  const scheduleFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const next = Math.round(min + ratio * (safeMax - min));
    if (next === lastEmittedRef.current) return;
    pendingValRef.current = next;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingValRef.current !== null && pendingValRef.current !== lastEmittedRef.current) {
          lastEmittedRef.current = pendingValRef.current;
          onChange(pendingValRef.current);
        }
      });
    }
  };

  return (
    <div className="flex items-center gap-1.5 flex-1 min-w-0 select-none">
      <span className="text-[10px] font-mono text-nordic-muted shrink-0">{label}</span>
      <button
        type="button"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="p-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-35 border border-obsidian-border text-nordic-text cursor-pointer shrink-0"
      >
        <ChevronLeft className="w-3 h-3" />
      </button>
      <div
        ref={trackRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          scheduleFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          scheduleFromClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {}
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="relative flex-1 h-5 flex items-center cursor-ew-resize touch-none"
      >
        <div className="w-full h-1.5 rounded-full bg-obsidian-bg border border-obsidian-border overflow-hidden">
          <div
            className="h-full bg-emerald-primary"
            style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
          />
        </div>
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-emerald-300 border-2 border-[#070B09] shadow pointer-events-none"
          style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
        />
      </div>
      <button
        type="button"
        disabled={value >= safeMax}
        onClick={() => onChange(Math.min(safeMax, value + 1))}
        className="p-0.5 rounded bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-35 border border-obsidian-border text-nordic-text cursor-pointer shrink-0"
      >
        <ChevronRight className="w-3 h-3" />
      </button>
      <span className="text-[10px] font-mono text-emerald-300 shrink-0 min-w-[44px] text-right">
        {value + 1}/{safeMax + 1}
      </span>
    </div>
  );
};

interface LitematicaViewerPanelProps {
  powerProfile?: PowerProfileId;
  defaultMode?: '2d' | '3d' | 'list';
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

function getSliceDimensions(s: ParsedSchematic, axis: SliceAxisView): {
  uMax: number;
  vMax: number;
  depthMax: number;
  uLabel: string;
  vLabel: string;
  depthAxis: 'Y' | 'X' | 'Z';
} {
  if (axis === 'y+' || axis === 'y-') {
    return {
      uMax: s.previewWidth,
      vMax: s.previewLength,
      depthMax: s.previewHeight,
      uLabel: 'X',
      vLabel: 'Z',
      depthAxis: 'Y',
    };
  }
  if (axis === 'x+' || axis === 'x-') {
    return {
      uMax: s.previewLength,
      vMax: s.previewHeight,
      depthMax: s.previewWidth,
      uLabel: 'Z',
      vLabel: 'Y',
      depthAxis: 'X',
    };
  }
  return {
    uMax: s.previewWidth,
    vMax: s.previewHeight,
    depthMax: s.previewLength,
    uLabel: 'X',
    vLabel: 'Y',
    depthAxis: 'Z',
  };
}

function mapSliceToVoxelCoords(
  s: ParsedSchematic,
  axis: SliceAxisView,
  u: number,
  v: number,
  sliceIdx: number
): [number, number, number] {
  const w = s.previewWidth;
  const h = s.previewHeight;
  const l = s.previewLength;
  switch (axis) {
    case 'y+':
      return [u, sliceIdx, v];
    case 'y-':
      return [u, h - 1 - sliceIdx, l - 1 - v];
    case 'x+':
      // Side view looking from +X: Y points up on screen (v=0 is top -> y=h-1)
      return [sliceIdx, h - 1 - v, l - 1 - u];
    case 'x-':
      return [w - 1 - sliceIdx, h - 1 - v, u];
    case 'z+':
      return [u, h - 1 - v, sliceIdx];
    case 'z-':
      return [w - 1 - u, h - 1 - v, l - 1 - sliceIdx];
  }
}

export const LitematicaViewerPanel: React.FC<LitematicaViewerPanelProps> = React.memo(
  ({ powerProfile = 'balanced', defaultMode, onToast }) => {
    const { t } = useLanguage();
    const og = t.overlayGameHub;

    const [files, setFiles] = useState<SchematicFileItem[]>([]);
    const [selectedRelPath, setSelectedRelPath] = useState<string>('');
    const [loadingList, setLoadingList] = useState(false);
    const [loadingFile, setLoadingFile] = useState(false);
    const [litematicaInstalled, setLitematicaInstalled] = useState(false);
    const [schematic, setSchematic] = useState<ParsedSchematic | null>(null);
    const [checklist, setChecklist] = useState<Record<string, boolean>>({});
    const [materialQuery, setMaterialQuery] = useState('');

    // Eco / iGPU Safe defaults automatically to lightweight 2D Layer Slice (or user's preferred defaultMode)
    const [viewMode, setViewMode] = useState<ViewerMode>(() =>
      defaultMode ?? (powerProfile === 'high-end' ? '3d' : '2d')
    );
    const [sliceAxis, setSliceAxis] = useState<SliceAxisView>('y+');
    const [sliceIndex, setSliceIndex] = useState<number>(0);
    const [sliceAllBelow, setSliceAllBelow] = useState<boolean>(true);
    const [hoverBlock, setHoverBlock] = useState<HoverBlockInfo | null>(null);
    const [rendererBackend, setRendererBackend] = useState<'webgl' | 'canvas2d' | null>(null);

    const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
    const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
    const glRendererRef = useRef<OnDemandVoxel3dRenderer | null>(null);
    const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });

    const loadFileList = useCallback(async () => {
      setLoadingList(true);
      try {
        const res = await window.api.gameHub.listSchematics();
        if (res?.success) {
          const list: SchematicFileItem[] = Array.isArray(res.files) ? res.files : [];
          setFiles(list);
          setLitematicaInstalled(Boolean(res.litematicaInstalled));
          if (list.length > 0) {
            setSelectedRelPath((prev) =>
              prev && list.some((f) => f.relPath === prev) ? prev : list[0].relPath
            );
          }
        }
      } catch {
      } finally {
        setLoadingList(false);
      }
    }, []);

    useEffect(() => {
      void loadFileList();
    }, [loadFileList]);

    useEffect(() => {
      if (!selectedRelPath) {
        setSchematic(null);
        return;
      }
      let active = true;
      setLoadingFile(true);
      void window.api.gameHub
        .loadSchematic(selectedRelPath)
        .then((res: any) => {
          if (!active) return;
          if (res?.success && res.schematic) {
            setSchematic(res.schematic);
            setChecklist(res.checklist || {});
            const dims = getSliceDimensions(res.schematic, sliceAxis);
            setSliceIndex(Math.max(0, dims.depthMax - 1));
          } else {
            onToast('err', res?.error || og.litematicaParseError);
          }
        })
        .catch((err: any) => {
          if (active) onToast('err', err?.message || og.litematicaParseError);
        })
        .finally(() => {
          if (active) setLoadingFile(false);
        });
      return () => {
        active = false;
      };
    }, [selectedRelPath, onToast, og.litematicaParseError]);

    // Keep sliceIndex clamped when axis changes
    const sliceDims = useMemo(
      () => (schematic ? getSliceDimensions(schematic, viewMode === '3d' ? 'y+' : sliceAxis) : null),
      [schematic, sliceAxis, viewMode]
    );

    useEffect(() => {
      if (!sliceDims) return;
      setSliceIndex((prev) => Math.max(0, Math.min(sliceDims.depthMax - 1, prev)));
    }, [sliceDims]);

    const materialCountById = useMemo(() => {
      const map = new Map<string, number>();
      if (schematic) {
        for (const m of schematic.materials) map.set(m.blockId, m.count);
      }
      return map;
    }, [schematic]);

    // 2D Multi-Axis Layer Slice Canvas Renderer (Y+/Y- Top/Bottom & X+/X-/Z+/Z- Side/Around)
    useEffect(() => {
      if (viewMode !== '2d' || !schematic || !canvas2dRef.current || !sliceDims) return;
      const canvas = canvas2dRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { uMax, vMax, depthMax } = sliceDims;
      const depth = Math.max(0, Math.min(depthMax - 1, sliceIndex));
      const cw = canvas.width;
      const ch = canvas.height;
      const w = schematic.previewWidth;
      const l = schematic.previewLength;
      const layerSize = w * l;

      ctx.fillStyle = '#090D0B';
      ctx.fillRect(0, 0, cw, ch);

      const cell = Math.max(2, Math.floor(Math.min((cw - 20) / Math.max(1, uMax), (ch - 20) / Math.max(1, vMax))));
      const ox = Math.floor((cw - cell * uMax) / 2);
      const oy = Math.floor((ch - cell * vMax) / 2);

      // Subtle ghost reference of the previous slice for spatial context
      if (depth > 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        for (let v = 0; v < vMax; v++) {
          for (let u = 0; u < uMax; u++) {
            const [vx, vy, vz] = mapSliceToVoxelCoords(schematic, sliceAxis, u, v, depth - 1);
            const prevSlot = schematic.voxels[vy * layerSize + vz * w + vx];
            if (prevSlot) {
              ctx.fillRect(ox + u * cell, oy + v * cell, cell, cell);
            }
          }
        }
      }

      for (let v = 0; v < vMax; v++) {
        for (let u = 0; u < uMax; u++) {
          const [vx, vy, vz] = mapSliceToVoxelCoords(schematic, sliceAxis, u, v, depth);
          const slot = schematic.voxels[vy * layerSize + vz * w + vx];
          if (!slot) continue;
          const pal = schematic.palette[slot - 1];
          const [r, g, b] = pal?.color ?? [160, 160, 160];
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(ox + u * cell, oy + v * cell, cell, cell);
          if (cell >= 6) {
            ctx.strokeStyle = 'rgba(0,0,0,0.28)';
            ctx.strokeRect(ox + u * cell + 0.5, oy + v * cell + 0.5, cell - 1, cell - 1);
          }
        }
      }
    }, [viewMode, schematic, sliceAxis, sliceIndex, sliceDims]);

    // WebGL 3D renderer with automatic Canvas2D fallback for OSR/iGPU
    useEffect(() => {
      if (viewMode !== '3d' || !schematic || !canvas3dRef.current) {
        if (glRendererRef.current) {
          glRendererRef.current.dispose();
          glRendererRef.current = null;
        }
        setRendererBackend(null);
        return;
      }

      try {
        const renderer = createOnDemandVoxel3dRenderer(canvas3dRef.current);
        glRendererRef.current = renderer;
        setRendererBackend(renderer.backend);
      } catch (err: any) {
        onToast('warn', err?.message || '3D Preview unavailable — switched to 2D Slice');
        setViewMode('2d');
      }

      return () => {
        if (glRendererRef.current) {
          glRendererRef.current.dispose();
          glRendererRef.current = null;
        }
      };
    }, [viewMode, schematic, onToast]);

    useEffect(() => {
      if (viewMode !== '3d' || !schematic || !glRendererRef.current) return;
      const clampedY = Math.max(0, Math.min(schematic.previewHeight - 1, sliceIndex));
      glRendererRef.current.setVolume(
        {
          width: schematic.previewWidth,
          height: schematic.previewHeight,
          length: schematic.previewLength,
          palette: schematic.palette,
          voxels: schematic.voxels,
        },
        sliceAllBelow ? clampedY : schematic.previewHeight - 1
      );
    }, [sliceIndex, sliceAllBelow, viewMode, schematic]);

    useEffect(() => {
      if (viewMode !== '3d') return;
      const canvas = canvas3dRef.current;
      if (!canvas) return;
      const handleWheel = (e: WheelEvent) => {
        if (!glRendererRef.current) return;
        e.preventDefault();
        glRendererRef.current.zoom = Math.max(
          0.3,
          Math.min(3.5, glRendererRef.current.zoom * (e.deltaY > 0 ? 0.9 : 1.1))
        );
        glRendererRef.current.render();
      };
      canvas.addEventListener('wheel', handleWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', handleWheel);
    }, [viewMode, schematic]);

    const handle2dMouseMove = (ev: React.MouseEvent<HTMLCanvasElement>) => {
      if (!schematic || !canvas2dRef.current || !sliceDims) return;
      const rect = canvas2dRef.current.getBoundingClientRect();
      const sx = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * canvas2dRef.current.width;
      const sy = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * canvas2dRef.current.height;
      const { uMax, vMax, depthMax } = sliceDims;
      const cell = Math.max(
        2,
        Math.floor(
          Math.min(
            (canvas2dRef.current.width - 20) / Math.max(1, uMax),
            (canvas2dRef.current.height - 20) / Math.max(1, vMax)
          )
        )
      );
      const ox = Math.floor((canvas2dRef.current.width - cell * uMax) / 2);
      const oy = Math.floor((canvas2dRef.current.height - cell * vMax) / 2);
      const gu = Math.floor((sx - ox) / cell);
      const gv = Math.floor((sy - oy) / cell);
      if (gu < 0 || gu >= uMax || gv < 0 || gv >= vMax) {
        setHoverBlock(null);
        return;
      }
      const depth = Math.max(0, Math.min(depthMax - 1, sliceIndex));
      const [vx, vy, vz] = mapSliceToVoxelCoords(schematic, sliceAxis, gu, gv, depth);
      const w = schematic.previewWidth;
      const l = schematic.previewLength;
      const slot = schematic.voxels[vy * (w * l) + vz * w + vx];
      if (!slot) {
        setHoverBlock(null);
        return;
      }
      const pal = schematic.palette[slot - 1];
      const blockId = pal?.blockId ?? 'minecraft:unknown';
      setHoverBlock({
        displayName: pal?.displayName ?? 'Block',
        blockId,
        x: vx * schematic.previewScale,
        y: vy * schematic.previewScale,
        z: vz * schematic.previewScale,
        totalCount: materialCountById.get(blockId),
      });
    };

    const toggleMaterialCheck = async (blockId: string) => {
      if (!schematic) return;
      const next = { ...checklist, [blockId]: !checklist[blockId] };
      setChecklist(next);
      await window.api.gameHub.saveSchematicChecklist(schematic.relPath, next).catch(() => {});
    };

    const resetChecklist = async () => {
      if (!schematic) return;
      setChecklist({});
      await window.api.gameHub.saveSchematicChecklist(schematic.relPath, {}).catch(() => {});
    };

    const filteredMaterials = useMemo(() => {
      if (!schematic) return [];
      const q = materialQuery.trim().toLowerCase();
      if (!q) return schematic.materials;
      return schematic.materials.filter(
        (m) => m.displayName.toLowerCase().includes(q) || m.blockId.toLowerCase().includes(q)
      );
    }, [schematic, materialQuery]);

    const checkedCount = useMemo(() => {
      if (!schematic) return 0;
      return schematic.materials.filter((m) => Boolean(checklist[m.blockId])).length;
    }, [schematic, checklist]);

    const checklistPercent = useMemo(() => {
      if (!schematic || schematic.materials.length === 0) return 0;
      return Math.round((checkedCount / schematic.materials.length) * 100);
    }, [schematic, checkedCount]);

    const formatCountBreakdown = (m: SchematicMaterial): string => {
      const parts: string[] = [];
      if (m.shulkers > 0) parts.push(`${m.shulkers} SB`);
      if (m.stacks > 0) parts.push(`${m.stacks}×64`);
      if (m.remainder > 0 || parts.length === 0) parts.push(`${m.remainder}`);
      return `${m.count.toLocaleString()} (${parts.join(' + ')})`;
    };

    const axisOptions: Array<{ id: SliceAxisView; label: string }> = [
      { id: 'y+', label: 'Y+ (Top)' },
      { id: 'y-', label: 'Y- (Bot)' },
      { id: 'x+', label: 'X+ (Side)' },
      { id: 'x-', label: 'X- (Side)' },
      { id: 'z+', label: 'Z+ (Front)' },
      { id: 'z-', label: 'Z- (Back)' },
    ];

    const fillDensityPct = schematic && schematic.totalBlocks > 0
      ? Math.round((schematic.nonAirBlocks / schematic.totalBlocks) * 1000) / 10
      : 0;

    return (
      <div className="h-full flex flex-col overflow-hidden text-xs">
        <div className="p-2.5 border-b border-obsidian-border bg-obsidian-surface/65 flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex-1 min-w-[170px]">
            <CustomSelect
              value={selectedRelPath}
              options={
                files.length === 0
                  ? [{ value: '', label: og.litematicaNoFiles }]
                  : files.map((f) => ({
                      value: f.relPath,
                      label: `${f.relPath} (.${f.format})`,
                    }))
              }
              onChange={(val) => setSelectedRelPath(val)}
              className="w-full"
            />
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: '2d' as const, label: og.litematicaMode2d, icon: <Layers className="w-3 h-3" /> },
                { id: '3d' as const, label: og.litematicaMode3d, icon: <Box className="w-3 h-3" /> },
                { id: 'list' as const, label: og.litematicaModeList, icon: <List className="w-3 h-3" /> },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setViewMode(btn.id)}
                className={`px-2 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                  viewMode === btn.id
                    ? 'bg-emerald-tint border-emerald-primary/55 text-emerald-300'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {btn.icon}
                <span>{btn.label}</span>
              </button>
            ))}
          </div>

          <span
            className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
              litematicaInstalled
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {litematicaInstalled ? 'Litematica OK' : 'Standalone Viewer'}
          </span>

          <button
            type="button"
            onClick={() => void window.api.gameHub.openSchematicsFolder().catch(() => {})}
            className="p-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
            title={og.litematicaOpenFolderBtn}
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadFileList()}
            className="p-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
            title={og.refreshBtn}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {schematic && (
          <div className="px-3 py-2 border-b border-obsidian-border bg-obsidian-surface/40 flex flex-wrap items-center justify-between gap-2 text-[10px] shrink-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span className="font-bold text-nordic-text flex items-center gap-1 truncate">
                <Info className="w-3 h-3 text-emerald-400 shrink-0" />
                <span>{schematic.name}</span>
              </span>
              <span className="font-mono text-nordic-muted">
                {og.litematicaAuthorLabel}: <strong className="text-nordic-text">{schematic.author || 'Unknown'}</strong>
              </span>
              <span className="font-mono text-nordic-muted">
                {schematic.width}×{schematic.height}×{schematic.length}
                {schematic.previewScale > 1 && ` (1:${schematic.previewScale})`}
              </span>
              <span className="font-mono text-emerald-300">
                {schematic.nonAirBlocks.toLocaleString()} / {schematic.totalBlocks.toLocaleString()} {og.litematicaBlocksUnit} ({fillDensityPct}%)
              </span>
              <span className="font-mono text-nordic-muted">
                {schematic.regionCount} {og.litematicaRegionsLabel} • {schematic.materials.length} {og.litematicaTypesLabel}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-20 h-1.5 rounded-full bg-obsidian-bg border border-obsidian-border overflow-hidden">
                <div
                  className="h-full bg-emerald-primary transition-all"
                  style={{ width: `${checklistPercent}%` }}
                />
              </div>
              <span className="font-mono text-emerald-300">{checklistPercent}%</span>
            </div>
          </div>
        )}

        {!schematic ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-nordic-muted gap-2">
            <Box className="w-7 h-7 text-nordic-faint" />
            <div className="text-xs font-semibold text-nordic-text">
              {loadingFile ? og.loadingLabel : og.litematicaEmptyTitle}
            </div>
            <p className="text-[11px] max-w-xs leading-relaxed">{og.litematicaEmptyDesc}</p>
          </div>
        ) : (
          <div
            className={`flex-1 min-h-0 grid overflow-hidden ${
              viewMode === 'list' ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-12'
            }`}
          >
            {viewMode !== 'list' && (
              <div className="md:col-span-6 border-b md:border-b-0 md:border-r border-obsidian-border flex flex-col min-h-[220px] overflow-hidden bg-obsidian-bg">
                {viewMode === '2d' && (
                  <div className="px-2.5 py-1.5 border-b border-obsidian-border bg-obsidian-surface/60 flex flex-wrap items-center justify-between gap-1.5 text-[10px] shrink-0">
                    <div className="flex flex-wrap items-center gap-1">
                      {axisOptions.map((ax) => (
                        <button
                          key={ax.id}
                          type="button"
                          onClick={() => {
                            setSliceAxis(ax.id);
                            setHoverBlock(null);
                          }}
                          className={`px-1.5 py-0.5 rounded font-mono border cursor-pointer ${
                            sliceAxis === ax.id
                              ? 'bg-emerald-tint border-emerald-primary/55 text-emerald-300 font-semibold'
                              : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                          }`}
                        >
                          {ax.label}
                        </button>
                      ))}
                    </div>
                    {sliceDims && (
                      <span className="font-mono text-nordic-muted text-[9px]">
                        {sliceDims.uLabel}×{sliceDims.vLabel}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden p-2">
                  {viewMode === '2d' ? (
                    <canvas
                      ref={canvas2dRef}
                      width={380}
                      height={270}
                      onMouseMove={handle2dMouseMove}
                      onMouseLeave={() => setHoverBlock(null)}
                      className="max-w-full max-h-full rounded border border-obsidian-border/80"
                    />
                  ) : (
                    <canvas
                      ref={canvas3dRef}
                      width={380}
                      height={270}
                      onMouseDown={(e) => {
                        dragRef.current = { active: true, x: e.clientX, y: e.clientY };
                      }}
                      onMouseUp={() => {
                        dragRef.current.active = false;
                      }}
                      onMouseLeave={() => {
                        dragRef.current.active = false;
                      }}
                      onMouseMove={(e) => {
                        if (!dragRef.current.active || !glRendererRef.current) return;
                        const dx = e.clientX - dragRef.current.x;
                        const dy = e.clientY - dragRef.current.y;
                        dragRef.current.x = e.clientX;
                        dragRef.current.y = e.clientY;
                        glRendererRef.current.yaw += dx * 0.012;
                        glRendererRef.current.pitch += dy * 0.012;
                        glRendererRef.current.render();
                      }}
                      className="max-w-full max-h-full rounded border border-obsidian-border/80 cursor-grab active:cursor-grabbing"
                    />
                  )}

                  {hoverBlock && viewMode === '2d' && (
                    <div className="absolute bottom-3 left-3 right-3 px-2.5 py-1.5 rounded-lg bg-obsidian-surface/95 border border-emerald-primary/45 text-[10px] font-mono text-emerald-200 pointer-events-none flex flex-wrap items-center justify-between gap-2">
                      <span className="truncate">
                        <strong className="text-nordic-text">{hoverBlock.displayName}</strong>{' '}
                        <span className="text-nordic-muted">({hoverBlock.blockId})</span>
                      </span>
                      <span className="shrink-0">
                        XYZ ({hoverBlock.x}, {hoverBlock.y}, {hoverBlock.z})
                        {typeof hoverBlock.totalCount === 'number' && ` • Total ${hoverBlock.totalCount.toLocaleString()}`}
                      </span>
                    </div>
                  )}

                  {viewMode === '3d' && (
                    <div className="absolute bottom-3 left-3 px-2 py-0.5 rounded bg-obsidian-surface/90 border border-obsidian-border text-[9px] font-mono text-nordic-muted pointer-events-none flex items-center gap-1.5">
                      <span>{og.litematica3dHint}</span>
                      {rendererBackend && (
                        <span className="px-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          {rendererBackend === 'webgl' ? 'WebGL' : '3D Canvas'}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="px-3 py-2 border-t border-obsidian-border bg-obsidian-surface/55 flex items-center gap-2 shrink-0">
                  <RealtimeLayerScrubber
                    label={viewMode === '3d' ? 'Layer Y' : `Slice ${sliceDims?.depthAxis ?? 'Y'}`}
                    value={sliceIndex}
                    min={0}
                    max={Math.max(0, (sliceDims?.depthMax ?? schematic.previewHeight) - 1)}
                    onChange={setSliceIndex}
                  />
                  {viewMode === '3d' && (
                    <label className="inline-flex items-center gap-1 text-[10px] text-nordic-muted cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={sliceAllBelow}
                        onChange={(e) => setSliceAllBelow(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>Clip Y</span>
                    </label>
                  )}
                </div>
              </div>
            )}

            <div
              className={`${
                viewMode === 'list' ? 'col-span-1' : 'md:col-span-6'
              } flex flex-col min-h-0 overflow-hidden`}
            >
              <div className="p-2.5 border-b border-obsidian-border bg-obsidian-surface/50 space-y-1.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[11px] text-nordic-text">
                    {og.litematicaMaterialTitle} ({checkedCount}/{schematic.materials.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-emerald-300">
                      {schematic.nonAirBlocks.toLocaleString()} {og.litematicaBlocksUnit}
                    </span>
                    <button
                      type="button"
                      onClick={() => void resetChecklist()}
                      className="p-1 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
                      title={og.resetBtn}
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <Search className="w-3 h-3 text-nordic-muted absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={materialQuery}
                    onChange={(e) => setMaterialQuery(e.target.value)}
                    placeholder={og.litematicaSearchMaterial}
                    className="w-full pl-7 pr-2 py-1 rounded bg-obsidian-bg border border-obsidian-border text-[11px] text-nordic-text placeholder:text-nordic-muted focus:outline-none focus:border-emerald-primary"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {filteredMaterials.map((mat) => {
                  const done = Boolean(checklist[mat.blockId]);
                  return (
                    <button
                      key={mat.blockId}
                      type="button"
                      onClick={() => void toggleMaterialCheck(mat.blockId)}
                      className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                        done
                          ? 'bg-emerald-950/20 border-emerald-500/35 opacity-65'
                          : 'bg-obsidian-surface/65 border-obsidian-border hover:bg-obsidian-hover'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {done ? (
                          <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-nordic-muted shrink-0" />
                        )}
                        <span
                          className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                          style={{ backgroundColor: `rgb(${mat.color[0]},${mat.color[1]},${mat.color[2]})` }}
                        />
                        <div className="min-w-0">
                          <div
                            className={`text-[11px] truncate ${
                              done ? 'line-through text-nordic-muted' : 'text-nordic-text font-medium'
                            }`}
                          >
                            {mat.displayName}
                          </div>
                          <div className="text-[9px] font-mono text-nordic-faint truncate">{mat.blockId}</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                        {formatCountBreakdown(mat)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
);

LitematicaViewerPanel.displayName = 'LitematicaViewerPanel';
