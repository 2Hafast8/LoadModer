export type CorePanelId = 'mods' | 'explore' | 'live' | 'bisect' | 'help' | 'settings' | 'hud';
export type HubPanelId = 'hub-media' | 'hub-game' | 'hub-social' | 'hub-world' | 'hub-perf';
export type PopoutPanelId =
  | 'popout-recorder'
  | 'popout-screenshots'
  | 'popout-stream-chat'
  | 'popout-perf'
  | 'popout-litematica';

export type PanelId = CorePanelId | HubPanelId | PopoutPanelId;

export const ALL_PANEL_IDS: PanelId[] = [
  'mods',
  'explore',
  'live',
  'bisect',
  'help',
  'settings',
  'hud',
  'hub-media',
  'hub-game',
  'hub-social',
  'hub-world',
  'hub-perf',
  'popout-recorder',
  'popout-screenshots',
  'popout-stream-chat',
  'popout-perf',
  'popout-litematica',
];

export interface PanelWindowState {
  open: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  maximized: boolean;
}

export type SnapTemplateId =
  | 'single'
  | 'split-even'
  | 'split-focus'
  | 'three-pane'
  | 'quad-grid';

export type LayoutMode = 'freeform' | SnapTemplateId | 'custom-full';

export interface PanelConstraints {
  minWidth: number;
  minHeight: number;
  quadWidth: number;
  quadHeight: number;
  gap: number;
}

export interface SnapTemplateDefinition {
  id: SnapTemplateId;
  name: string;
  shortDesc: string;
  slotCount: number;
  defaultSlots: PanelId[];
}

export interface CustomFullPanelEntry {
  id: PanelId;
  xRatio: number;
  yRatio: number;
  wRatio: number;
  hRatio: number;
  zIndex: number;
  maximized: boolean;
}

export interface CustomFullPreset {
  savedAt: string;
  panels: CustomFullPanelEntry[];
}

export const LAYOUT_GAP = 10;

export const SNAP_TEMPLATES: SnapTemplateDefinition[] = [
  {
    id: 'single',
    name: '1 Panel Penuh',
    shortDesc: '100% ruang kerja',
    slotCount: 1,
    defaultSlots: ['mods'],
  },
  {
    id: 'split-even',
    name: '2 Panel (50 / 50)',
    shortDesc: 'Dua kolom sejajar',
    slotCount: 2,
    defaultSlots: ['mods', 'explore'],
  },
  {
    id: 'split-focus',
    name: '2 Panel (64 / 36)',
    shortDesc: 'Utama + samping',
    slotCount: 2,
    defaultSlots: ['mods', 'hud'],
  },
  {
    id: 'three-pane',
    name: '3 Panel (Fokus Kiri)',
    shortDesc: '1 besar + 2 kanan',
    slotCount: 3,
    defaultSlots: ['mods', 'explore', 'hud'],
  },
  {
    id: 'quad-grid',
    name: '4 Panel (Grid 2×2)',
    shortDesc: '4 panel utuh sejajar',
    slotCount: 4,
    defaultSlots: ['mods', 'explore', 'live', 'hud'],
  },
];

export type SnapSlotConfig = Record<SnapTemplateId, PanelId[]>;

export function createDefaultSnapSlotConfig(): SnapSlotConfig {
  const cfg = {} as SnapSlotConfig;
  for (const tpl of SNAP_TEMPLATES) {
    cfg[tpl.id] = [...tpl.defaultSlots];
  }
  return cfg;
}

/**
 * Computes minimum panel dimensions so at most 4 panels (2x2 grid) can tile side-by-side
 * cleanly without overlapping at any overlay scale (85% / 100% / 115%), while preventing
 * panels from shrinking below readable proportions (> 1/3 width and > 1/3 height).
 */
export function computePanelConstraints(boundsW: number, boundsH: number): PanelConstraints {
  const safeW = Math.max(680, Math.floor(boundsW));
  const safeH = Math.max(460, Math.floor(boundsH));
  const quadWidth = Math.max(300, Math.floor((safeW - LAYOUT_GAP) / 2));
  const quadHeight = Math.max(200, Math.floor((safeH - LAYOUT_GAP) / 2));

  const targetMinW = Math.max(340, Math.floor(safeW * 0.36));
  const targetMinH = Math.max(220, Math.floor(safeH * 0.36));

  return {
    minWidth: Math.min(quadWidth, targetMinW),
    minHeight: Math.min(quadHeight, targetMinH),
    quadWidth,
    quadHeight,
    gap: LAYOUT_GAP,
  };
}

export function createDefaultWindows(
  boundsW = 1512,
  boundsH = 804
): Record<PanelId, PanelWindowState> {
  const safeW = Math.max(760, Math.floor(boundsW));
  const safeH = Math.max(480, Math.floor(boundsH));
  const c = computePanelConstraints(safeW, safeH);

  const mainW = Math.max(c.minWidth, Math.floor((safeW - LAYOUT_GAP) * 0.64));
  const hudW = Math.max(c.minWidth, safeW - mainW - LAYOUT_GAP);
  const adjustedMainW = Math.max(c.minWidth, safeW - hudW - LAYOUT_GAP);
  const hudX = adjustedMainW + LAYOUT_GAP;
  const floatW = Math.max(c.minWidth, Math.min(safeW - 40, Math.round(safeW * 0.56)));
  const floatH = Math.max(c.minHeight, Math.min(safeH - 40, Math.round(safeH * 0.82)));

  return {
    mods: {
      open: true,
      x: 0,
      y: 0,
      width: adjustedMainW,
      height: safeH,
      zIndex: 2,
      maximized: false,
    },
    explore: {
      open: false,
      x: 24,
      y: 20,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    live: {
      open: false,
      x: 48,
      y: 36,
      width: Math.max(c.minWidth, Math.round(safeW * 0.48)),
      height: Math.max(c.minHeight, Math.round(safeH * 0.72)),
      zIndex: 1,
      maximized: false,
    },
    bisect: {
      open: false,
      x: 36,
      y: 28,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    help: {
      open: false,
      x: 60,
      y: 40,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    settings: {
      open: false,
      x: 72,
      y: 44,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    hud: {
      open: true,
      x: hudX,
      y: 0,
      width: hudW,
      height: safeH,
      zIndex: 3,
      maximized: false,
    },
    'hub-media': {
      open: false,
      x: 40,
      y: 24,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    'hub-game': {
      open: false,
      x: 56,
      y: 32,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    'hub-social': {
      open: false,
      x: 72,
      y: 40,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    'hub-world': {
      open: false,
      x: 88,
      y: 48,
      width: floatW,
      height: floatH,
      zIndex: 1,
      maximized: false,
    },
    'hub-perf': {
      open: false,
      x: 64,
      y: 36,
      width: Math.max(c.minWidth, Math.round(safeW * 0.5)),
      height: Math.max(c.minHeight, Math.round(safeH * 0.78)),
      zIndex: 1,
      maximized: false,
    },
    'popout-recorder': {
      open: false,
      x: 44,
      y: 28,
      width: Math.max(c.minWidth, Math.round(safeW * 0.46)),
      height: Math.max(c.minHeight, Math.round(safeH * 0.76)),
      zIndex: 1,
      maximized: false,
    },
    'popout-screenshots': {
      open: false,
      x: 80,
      y: 34,
      width: Math.max(c.minWidth, Math.round(safeW * 0.56)),
      height: Math.max(c.minHeight, Math.round(safeH * 0.8)),
      zIndex: 1,
      maximized: false,
    },
    'popout-stream-chat': {
      open: false,
      x: Math.max(0, safeW - Math.max(c.minWidth, 380)),
      y: 28,
      width: Math.max(c.minWidth, 380),
      height: Math.max(c.minHeight, Math.round(safeH * 0.68)),
      zIndex: 1,
      maximized: false,
    },
    'popout-perf': {
      open: false,
      x: 52,
      y: 36,
      width: Math.max(c.minWidth, Math.round(safeW * 0.46)),
      height: Math.max(c.minHeight, Math.round(safeH * 0.72)),
      zIndex: 1,
      maximized: false,
    },
    'popout-litematica': {
      open: false,
      x: 68,
      y: 34,
      width: Math.max(c.minWidth, Math.round(safeW * 0.56)),
      height: Math.max(c.minHeight, Math.round(safeH * 0.78)),
      zIndex: 1,
      maximized: false,
    },
  };
}

export function clampWindowsToBounds(
  windows: Record<PanelId, PanelWindowState>,
  boundsW: number,
  boundsH: number
): Record<PanelId, PanelWindowState> {
  if (boundsW < 400 || boundsH < 300) return windows;
  const c = computePanelConstraints(boundsW, boundsH);
  const next = { ...windows };

  for (const id of ALL_PANEL_IDS) {
    const win = next[id];
    const w = Math.max(c.minWidth, Math.min(boundsW, Math.round(win.width)));
    const h = Math.max(c.minHeight, Math.min(boundsH, Math.round(win.height)));
    const x = Math.max(0, Math.min(Math.max(0, boundsW - w), Math.round(win.x)));
    const y = Math.max(0, Math.min(Math.max(0, boundsH - h), Math.round(win.y)));
    next[id] = { ...win, x, y, width: w, height: h };
  }
  return next;
}

/**
 * Proportionally scales existing panel rectangles when switching overlay scale presets (85%/100%/115%)
 * or resizing the Minecraft window, then enforces constraints cleanly.
 */
export function rescaleWindowsToBounds(
  windows: Record<PanelId, PanelWindowState>,
  prevW: number,
  prevH: number,
  nextW: number,
  nextH: number
): Record<PanelId, PanelWindowState> {
  if (nextW < 400 || nextH < 300) return windows;
  if (prevW < 400 || prevH < 300 || (prevW === nextW && prevH === nextH)) {
    return clampWindowsToBounds(windows, nextW, nextH);
  }

  const ratioX = nextW / prevW;
  const ratioY = nextH / prevH;
  const scaled = { ...windows };

  for (const id of ALL_PANEL_IDS) {
    const win = scaled[id];
    scaled[id] = {
      ...win,
      x: Math.round(win.x * ratioX),
      y: Math.round(win.y * ratioY),
      width: Math.round(win.width * ratioX),
      height: Math.round(win.height * ratioY),
    };
  }
  return clampWindowsToBounds(scaled, nextW, nextH);
}

/**
 * Assigns a panel to a specific slot inside a Snap Template, swapping automatically if the
 * panel already occupies another slot in the same template so no duplicate slots occur.
 */
export function assignSlotPanel(
  currentSlots: PanelId[],
  slotIndex: number,
  nextPanel: PanelId
): PanelId[] {
  if (slotIndex < 0 || slotIndex >= currentSlots.length) return [...currentSlots];
  const next = [...currentSlots];
  const existingIdx = next.indexOf(nextPanel);
  if (existingIdx !== -1 && existingIdx !== slotIndex) {
    next[existingIdx] = next[slotIndex];
  }
  next[slotIndex] = nextPanel;
  return next;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeSnapRects(
  templateId: SnapTemplateId,
  boundsW: number,
  boundsH: number
): Rect[] {
  const safeW = Math.max(680, Math.floor(boundsW));
  const safeH = Math.max(460, Math.floor(boundsH));
  const gap = LAYOUT_GAP;
  const c = computePanelConstraints(safeW, safeH);

  switch (templateId) {
    case 'single':
      return [{ x: 0, y: 0, width: safeW, height: safeH }];

    case 'split-even': {
      const leftW = Math.floor((safeW - gap) / 2);
      const rightW = safeW - leftW - gap;
      return [
        { x: 0, y: 0, width: leftW, height: safeH },
        { x: leftW + gap, y: 0, width: rightW, height: safeH },
      ];
    }

    case 'split-focus': {
      const desiredRight = Math.max(c.minWidth, Math.floor((safeW - gap) * 0.36));
      const leftW = Math.max(c.minWidth, safeW - desiredRight - gap);
      const rightW = safeW - leftW - gap;
      return [
        { x: 0, y: 0, width: leftW, height: safeH },
        { x: leftW + gap, y: 0, width: rightW, height: safeH },
      ];
    }

    case 'three-pane': {
      const desiredRight = Math.max(c.minWidth, Math.floor((safeW - gap) * 0.42));
      const leftW = Math.max(c.minWidth, safeW - desiredRight - gap);
      const rightW = safeW - leftW - gap;
      const topH = Math.floor((safeH - gap) / 2);
      const bottomH = safeH - topH - gap;
      return [
        { x: 0, y: 0, width: leftW, height: safeH },
        { x: leftW + gap, y: 0, width: rightW, height: topH },
        { x: leftW + gap, y: topH + gap, width: rightW, height: bottomH },
      ];
    }

    case 'quad-grid': {
      const leftW = Math.floor((safeW - gap) / 2);
      const rightW = safeW - leftW - gap;
      const topH = Math.floor((safeH - gap) / 2);
      const bottomH = safeH - topH - gap;
      return [
        { x: 0, y: 0, width: leftW, height: topH },
        { x: leftW + gap, y: 0, width: rightW, height: topH },
        { x: 0, y: topH + gap, width: leftW, height: bottomH },
        { x: leftW + gap, y: topH + gap, width: rightW, height: bottomH },
      ];
    }
  }
}

export function applySnapTemplate(
  templateId: SnapTemplateId,
  slots: PanelId[],
  boundsW: number,
  boundsH: number,
  prevWindows: Record<PanelId, PanelWindowState>,
  baseZ = 10
): { windows: Record<PanelId, PanelWindowState>; focusedPanel: PanelId } {
  const tpl = SNAP_TEMPLATES.find((t) => t.id === templateId) ?? SNAP_TEMPLATES[2];
  const rects = computeSnapRects(templateId, boundsW, boundsH);

  // Deduplicate and fill missing slots from template defaults
  const resolvedSlots: PanelId[] = [];
  for (const id of [...slots, ...tpl.defaultSlots, ...ALL_PANEL_IDS]) {
    if (resolvedSlots.length >= tpl.slotCount) break;
    if (!resolvedSlots.includes(id)) {
      resolvedSlots.push(id);
    }
  }

  const next = {} as Record<PanelId, PanelWindowState>;
  for (const id of ALL_PANEL_IDS) {
    next[id] = {
      ...prevWindows[id],
      open: false,
      maximized: false,
    };
  }

  resolvedSlots.forEach((panelId, index) => {
    const rect = rects[index];
    next[panelId] = {
      open: true,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      zIndex: baseZ + index + 1,
      maximized: false,
    };
  });

  return {
    windows: next,
    focusedPanel: resolvedSlots[0],
  };
}

/**
 * Captures the user's current manual open panels as normalized ratios so Custom Full
 * restores accurately across 85%, 100%, and 115% scale presets.
 */
export function captureCustomFullPreset(
  windows: Record<PanelId, PanelWindowState>,
  boundsW: number,
  boundsH: number
): CustomFullPreset {
  const safeW = Math.max(1, boundsW);
  const safeH = Math.max(1, boundsH);
  const panels: CustomFullPanelEntry[] = [];

  for (const id of ALL_PANEL_IDS) {
    const win = windows[id];
    if (!win?.open) continue;
    panels.push({
      id,
      xRatio: Math.max(0, Math.min(1, win.x / safeW)),
      yRatio: Math.max(0, Math.min(1, win.y / safeH)),
      wRatio: Math.max(0.1, Math.min(1, win.width / safeW)),
      hRatio: Math.max(0.1, Math.min(1, win.height / safeH)),
      zIndex: win.zIndex,
      maximized: win.maximized,
    });
  }

  return {
    savedAt: new Date().toISOString(),
    panels,
  };
}

export function applyCustomFullPreset(
  preset: CustomFullPreset,
  boundsW: number,
  boundsH: number,
  prevWindows: Record<PanelId, PanelWindowState>,
  baseZ = 10
): { windows: Record<PanelId, PanelWindowState>; focusedPanel: PanelId } {
  if (!preset.panels || preset.panels.length === 0) {
    return {
      windows: clampWindowsToBounds(prevWindows, boundsW, boundsH),
      focusedPanel: 'mods',
    };
  }

  const next = {} as Record<PanelId, PanelWindowState>;
  for (const id of ALL_PANEL_IDS) {
    next[id] = {
      ...prevWindows[id],
      open: false,
      maximized: false,
    };
  }

  const sorted = [...preset.panels].sort((a, b) => a.zIndex - b.zIndex);
  let topPanel: PanelId = sorted[sorted.length - 1].id;

  sorted.forEach((entry, idx) => {
    next[entry.id] = {
      open: true,
      x: Math.round(entry.xRatio * boundsW),
      y: Math.round(entry.yRatio * boundsH),
      width: Math.round(entry.wRatio * boundsW),
      height: Math.round(entry.hRatio * boundsH),
      zIndex: baseZ + idx + 1,
      maximized: Boolean(entry.maximized),
    };
    topPanel = entry.id;
  });

  return {
    windows: clampWindowsToBounds(next, boundsW, boundsH),
    focusedPanel: topPanel,
  };
}

export interface SavedPanelRatio {
  open: boolean;
  xRatio: number;
  yRatio: number;
  wRatio: number;
  hRatio: number;
  zIndex: number;
  maximized: boolean;
}

export interface SavedOverlayLayout {
  version: 2;
  panels: Record<PanelId, SavedPanelRatio>;
}

/**
 * Captures every panel rectangle as resolution-independent ratios (0..1) relative to the active
 * workspace bounds so transient Minecraft boot resizes (e.g. 925x530 -> 1920x1080) never corrupt
 * or overwrite the user's saved layout.
 */
export function captureNormalizedLayout(
  windows: Record<PanelId, PanelWindowState>,
  boundsW: number,
  boundsH: number
): SavedOverlayLayout {
  const safeW = Math.max(400, Math.floor(boundsW));
  const safeH = Math.max(300, Math.floor(boundsH));
  const panels = {} as Record<PanelId, SavedPanelRatio>;

  for (const id of ALL_PANEL_IDS) {
    const win = windows[id];
    panels[id] = {
      open: Boolean(win.open),
      xRatio: Math.max(0, Math.min(1, win.x / safeW)),
      yRatio: Math.max(0, Math.min(1, win.y / safeH)),
      wRatio: Math.max(0.1, Math.min(1, win.width / safeW)),
      hRatio: Math.max(0.1, Math.min(1, win.height / safeH)),
      zIndex: win.zIndex,
      maximized: Boolean(win.maximized),
    };
  }
  return { version: 2, panels };
}

/**
 * Projects a canonical SavedOverlayLayout onto the current workspace dimensions without
 * mutating the stored ratios.
 */
export function projectNormalizedLayout(
  saved: SavedOverlayLayout,
  boundsW: number,
  boundsH: number
): Record<PanelId, PanelWindowState> {
  const safeW = Math.max(400, Math.floor(boundsW));
  const safeH = Math.max(300, Math.floor(boundsH));
  const defaults = createDefaultWindows(safeW, safeH);
  const next = {} as Record<PanelId, PanelWindowState>;

  for (const id of ALL_PANEL_IDS) {
    const entry = saved?.panels?.[id];
    if (!entry) {
      next[id] = defaults[id];
      continue;
    }
    next[id] = {
      open: Boolean(entry.open),
      x: Math.round(entry.xRatio * safeW),
      y: Math.round(entry.yRatio * safeH),
      width: Math.round(entry.wRatio * safeW),
      height: Math.round(entry.hRatio * safeH),
      zIndex: Number.isFinite(entry.zIndex) ? entry.zIndex : defaults[id].zIndex,
      maximized: Boolean(entry.maximized),
    };
  }
  return clampWindowsToBounds(next, safeW, safeH);
}

export function migrateLegacyWindowsToNormalized(
  legacy: Partial<Record<PanelId, Partial<PanelWindowState>>>,
  refW = 1512,
  refH = 804
): SavedOverlayLayout {
  const defaults = createDefaultWindows(refW, refH);
  const merged = {} as Record<PanelId, PanelWindowState>;
  for (const id of ALL_PANEL_IDS) {
    merged[id] = { ...defaults[id], ...(legacy?.[id] ?? {}) };
  }
  return captureNormalizedLayout(merged, refW, refH);
}
