import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import { GLOBAL_CONFIG_DIR } from '../../constants.js';

export interface OverlayKeybind {
  key: string;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

export const DEFAULT_OVERLAY_KEYBIND: OverlayKeybind = {
  key: 'Tab',
  shift: true,
  ctrl: false,
  alt: false,
};

export type HudCornerPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface HudPinConfig {
  pinned: boolean;
  position: HudCornerPosition;
  compact: boolean;
  showFps: boolean;
  showCoords: boolean;
  showBiome: boolean;
  showMemory: boolean;
  showClock: boolean;
  showPing: boolean;
}

export const DEFAULT_HUD_PIN_CONFIG: HudPinConfig = {
  pinned: false,
  position: 'top-left',
  compact: true,
  showFps: true,
  showCoords: true,
  showBiome: true,
  showMemory: true,
  showClock: true,
  showPing: true,
};

export interface DesktopSettings {
  minimizeToTray: boolean;
  overlayKeybind: OverlayKeybind;
  hudConfig: HudPinConfig;
  enhancedHotSwapRuntime: boolean;
  companionOnboardingDismissedVersion?: string;
}

export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  minimizeToTray: true,
  overlayKeybind: { ...DEFAULT_OVERLAY_KEYBIND },
  hudConfig: { ...DEFAULT_HUD_PIN_CONFIG },
  enhancedHotSwapRuntime: false,
};

export const DESKTOP_SETTINGS_PATH = path.join(GLOBAL_CONFIG_DIR, 'desktop-settings.json');
export const SHARED_OVERLAY_CONFIG_PATH = path.join(GLOBAL_CONFIG_DIR, 'overlay-config.json');

export function normalizeOverlayKeybind(raw: unknown): OverlayKeybind {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_OVERLAY_KEYBIND };
  }
  const obj = raw as Record<string, unknown>;
  const key = typeof obj.key === 'string' && obj.key.trim() ? obj.key.trim() : DEFAULT_OVERLAY_KEYBIND.key;
  return {
    key,
    shift: typeof obj.shift === 'boolean' ? obj.shift : false,
    ctrl: typeof obj.ctrl === 'boolean' ? obj.ctrl : false,
    alt: typeof obj.alt === 'boolean' ? obj.alt : false,
  };
}

export function formatOverlayKeybindLabel(kb: OverlayKeybind): string {
  const parts: string[] = [];
  if (kb.ctrl) parts.push('Ctrl');
  if (kb.alt) parts.push('Alt');
  if (kb.shift) parts.push('Shift');
  parts.push(kb.key || 'Tab');
  return parts.join('+');
}

export function normalizeHudPinConfig(
  raw: unknown,
  base: HudPinConfig = DEFAULT_HUD_PIN_CONFIG
): HudPinConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...base };
  }
  const obj = raw as Record<string, unknown>;
  const rawPos =
    typeof obj.position === 'string' ? obj.position.trim().toLowerCase() : base.position;
  const position: HudCornerPosition =
    rawPos === 'top-left' ||
    rawPos === 'top-right' ||
    rawPos === 'bottom-left' ||
    rawPos === 'bottom-right'
      ? rawPos
      : base.position;
  return {
    pinned: typeof obj.pinned === 'boolean' ? obj.pinned : base.pinned,
    position,
    compact: typeof obj.compact === 'boolean' ? obj.compact : base.compact,
    showFps: typeof obj.showFps === 'boolean' ? obj.showFps : base.showFps,
    showCoords: typeof obj.showCoords === 'boolean' ? obj.showCoords : base.showCoords,
    showBiome: typeof obj.showBiome === 'boolean' ? obj.showBiome : base.showBiome,
    showMemory: typeof obj.showMemory === 'boolean' ? obj.showMemory : base.showMemory,
    showClock: typeof obj.showClock === 'boolean' ? obj.showClock : base.showClock,
    showPing: typeof obj.showPing === 'boolean' ? obj.showPing : base.showPing,
  };
}

export function normalizeDesktopSettings(raw: unknown): DesktopSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      minimizeToTray: DEFAULT_DESKTOP_SETTINGS.minimizeToTray,
      overlayKeybind: { ...DEFAULT_OVERLAY_KEYBIND },
      hudConfig: { ...DEFAULT_HUD_PIN_CONFIG },
      enhancedHotSwapRuntime: DEFAULT_DESKTOP_SETTINGS.enhancedHotSwapRuntime,
    };
  }
  const obj = raw as Record<string, unknown>;
  return {
    minimizeToTray:
      typeof obj.minimizeToTray === 'boolean'
        ? obj.minimizeToTray
        : DEFAULT_DESKTOP_SETTINGS.minimizeToTray,
    overlayKeybind:
      obj.overlayKeybind !== undefined
        ? normalizeOverlayKeybind(obj.overlayKeybind)
        : { ...DEFAULT_OVERLAY_KEYBIND },
    hudConfig:
      obj.hudConfig !== undefined
        ? normalizeHudPinConfig(obj.hudConfig)
        : { ...DEFAULT_HUD_PIN_CONFIG },
    enhancedHotSwapRuntime:
      typeof obj.enhancedHotSwapRuntime === 'boolean'
        ? obj.enhancedHotSwapRuntime
        : DEFAULT_DESKTOP_SETTINGS.enhancedHotSwapRuntime,
    companionOnboardingDismissedVersion:
      typeof obj.companionOnboardingDismissedVersion === 'string'
        ? obj.companionOnboardingDismissedVersion
        : undefined,
  };
}

let cachedSettings: DesktopSettings = {
  minimizeToTray: DEFAULT_DESKTOP_SETTINGS.minimizeToTray,
  overlayKeybind: { ...DEFAULT_OVERLAY_KEYBIND },
  hudConfig: { ...DEFAULT_HUD_PIN_CONFIG },
  enhancedHotSwapRuntime: DEFAULT_DESKTOP_SETTINGS.enhancedHotSwapRuntime,
};
let loaded = false;

export async function loadDesktopSettings(
  filePath: string = DESKTOP_SETTINGS_PATH
): Promise<DesktopSettings> {
  try {
    const text = await readFile(filePath, 'utf8');
    cachedSettings = normalizeDesktopSettings(JSON.parse(text));
  } catch {
    cachedSettings = normalizeDesktopSettings(null);
  }
  // Also absorb keybind saved from inside Minecraft (~/.loadmoder/overlay-config.json) when loading default path
  if (filePath === DESKTOP_SETTINGS_PATH) {
    try {
      const sharedRaw = await readFile(SHARED_OVERLAY_CONFIG_PATH, 'utf8');
      const shared = JSON.parse(sharedRaw);
      if (shared?.keybind) {
        cachedSettings = {
          ...cachedSettings,
          overlayKeybind: normalizeOverlayKeybind(shared.keybind),
        };
      }
      if (shared?.hudConfig) {
        cachedSettings = {
          ...cachedSettings,
          hudConfig: normalizeHudPinConfig(shared.hudConfig),
        };
      }
    } catch {}
  }
  loaded = true;
  return {
    ...cachedSettings,
    overlayKeybind: { ...cachedSettings.overlayKeybind },
    hudConfig: { ...cachedSettings.hudConfig },
  };
}

export function getCachedDesktopSettings(): DesktopSettings {
  return {
    ...cachedSettings,
    overlayKeybind: { ...cachedSettings.overlayKeybind },
    hudConfig: { ...cachedSettings.hudConfig },
  };
}

export function isDesktopSettingsLoaded(): boolean {
  return loaded;
}

export async function syncSharedOverlayConfig(patch: {
  keybind?: OverlayKeybind;
  pauseOnOpen?: boolean;
  hudConfig?: HudPinConfig;
}): Promise<void> {
  try {
    let existing: Record<string, unknown> = {};
    try {
      existing = JSON.parse(await readFile(SHARED_OVERLAY_CONFIG_PATH, 'utf8'));
    } catch {}
    const next = {
      ...existing,
      ...(patch.pauseOnOpen !== undefined ? { pauseOnOpen: patch.pauseOnOpen } : {}),
      ...(patch.keybind !== undefined ? { keybind: normalizeOverlayKeybind(patch.keybind) } : {}),
      ...(patch.hudConfig !== undefined ? { hudConfig: normalizeHudPinConfig(patch.hudConfig) } : {}),
    };
    await mkdir(path.dirname(SHARED_OVERLAY_CONFIG_PATH), { recursive: true });
    await writeFileAtomic(SHARED_OVERLAY_CONFIG_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
  } catch {}
}

export async function updateDesktopSettings(
  patch: Partial<DesktopSettings>,
  filePath: string = DESKTOP_SETTINGS_PATH
): Promise<DesktopSettings> {
  if (!loaded && filePath === DESKTOP_SETTINGS_PATH) {
    await loadDesktopSettings(filePath);
  }
  const merged = normalizeDesktopSettings({
    ...cachedSettings,
    ...patch,
  });
  cachedSettings = merged;
  loaded = true;
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFileAtomic(filePath, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  if (filePath === DESKTOP_SETTINGS_PATH && (patch.overlayKeybind || patch.hudConfig)) {
    await syncSharedOverlayConfig({
      ...(patch.overlayKeybind ? { keybind: merged.overlayKeybind } : {}),
      ...(patch.hudConfig ? { hudConfig: merged.hudConfig } : {}),
    });
  }
  return {
    ...merged,
    overlayKeybind: { ...merged.overlayKeybind },
    hudConfig: { ...merged.hudConfig },
  };
}

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes clamped screen coordinates for the frameless System Tray flyout window
 * so it opens adjacent to the tray icon without clipping outside the active display workArea.
 */
export function computeTrayPopupPosition(
  anchor: { x: number; y: number; width?: number; height?: number },
  workArea: RectBounds,
  popupWidth: number,
  popupHeight: number,
  margin = 8
): { x: number; y: number } {
  const anchorCenterX = anchor.x + Math.round((anchor.width ?? 0) / 2);
  const desiredX = anchorCenterX - Math.round(popupWidth / 2);

  // Prefer opening above the taskbar when anchor is near the bottom half; otherwise below
  const anchorMidY = anchor.y + Math.round((anchor.height ?? 0) / 2);
  const workMidY = workArea.y + Math.round(workArea.height / 2);
  const desiredY =
    anchorMidY >= workMidY
      ? anchor.y - popupHeight - margin
      : anchor.y + (anchor.height ?? 0) + margin;

  const minX = workArea.x + margin;
  const maxX = Math.max(minX, workArea.x + workArea.width - popupWidth - margin);
  const minY = workArea.y + margin;
  const maxY = Math.max(minY, workArea.y + workArea.height - popupHeight - margin);

  return {
    x: Math.max(minX, Math.min(maxX, desiredX)),
    y: Math.max(minY, Math.min(maxY, desiredY)),
  };
}
