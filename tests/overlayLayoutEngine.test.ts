import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import {
  SNAP_TEMPLATES,
  applyCustomFullPreset,
  applySnapTemplate,
  assignSlotPanel,
  captureCustomFullPreset,
  captureNormalizedLayout,
  computePanelConstraints,
  computeSnapRects,
  createDefaultWindows,
  migrateLegacyWindowsToNormalized,
  projectNormalizedLayout,
  rescaleWindowsToBounds,
} from '../src/desktop/renderer/src/overlay/layoutEngine.js';
import {
  DEFAULT_DESKTOP_SETTINGS,
  DEFAULT_HUD_PIN_CONFIG,
  computeTrayPopupPosition,
  loadDesktopSettings,
  normalizeDesktopSettings,
  normalizeHudPinConfig,
  updateDesktopSettings,
} from '../src/desktop/main/desktopSettings.js';
import {
  OVERLAY_FRAME_HEADER_BYTES,
  decodeRgbaFrame,
  writeEncodedRgbaFrameInto,
} from '../src/desktop/overlay/protocol.js';

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

describe('Overlay Layout Engine (4-Panel Constraints, Snap Layouts & Custom Full)', () => {
  const scaleWorkspaces = [
    { label: '85% scale', width: 1794, height: 963 },
    { label: '100% scale', width: 1512, height: 804 },
    { label: '115% scale', width: 1303, height: 687 },
  ];

  it('guarantees max 4 panels (2x2) can tile side-by-side without overlap across 85%, 100%, and 115%', () => {
    for (const ws of scaleWorkspaces) {
      const c = computePanelConstraints(ws.width, ws.height);
      // 2 panels fit horizontally and vertically with gap
      expect(c.minWidth * 2 + c.gap).toBeLessThanOrEqual(ws.width);
      expect(c.minHeight * 2 + c.gap).toBeLessThanOrEqual(ws.height);
      // 3 panels cannot fit side-by-side without overlapping (enforces max 2x2 = 4 non-overlapping)
      expect(c.minWidth * 3).toBeGreaterThan(ws.width);
      expect(c.minHeight * 3).toBeGreaterThan(ws.height);
      // Minimum stays readable
      expect(c.minWidth).toBeGreaterThanOrEqual(340);
      expect(c.minHeight).toBeGreaterThanOrEqual(220);
    }
  });

  it('computes zero-overlap, in-bounds rectangles for all 5 Snap Templates across all scale presets', () => {
    for (const ws of scaleWorkspaces) {
      const c = computePanelConstraints(ws.width, ws.height);
      for (const tpl of SNAP_TEMPLATES) {
        const rects = computeSnapRects(tpl.id, ws.width, ws.height);
        expect(rects).toHaveLength(tpl.slotCount);
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.width).toBeLessThanOrEqual(ws.width);
          expect(r.y + r.height).toBeLessThanOrEqual(ws.height);
          expect(r.width).toBeGreaterThanOrEqual(c.minWidth);
          expect(r.height).toBeGreaterThanOrEqual(c.minHeight);
        }
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            expect(rectsOverlap(rects[i], rects[j])).toBe(false);
          }
        }
      }
    }
  });

  it('swaps panels cleanly when assigning an already-present panel to another slot', () => {
    const initial: Array<'mods' | 'explore' | 'live' | 'hud'> = ['mods', 'explore', 'live', 'hud'];
    const swapped = assignSlotPanel(initial, 0, 'hud');
    expect(swapped).toEqual(['hud', 'explore', 'live', 'mods']);
  });

  it('applies custom slot selection to quad-grid template and closes unselected panels', () => {
    const base = createDefaultWindows(1512, 804);
    const { windows, focusedPanel } = applySnapTemplate(
      'quad-grid',
      ['explore', 'mods', 'bisect', 'settings'],
      1512,
      804,
      base
    );

    expect(focusedPanel).toBe('explore');
    expect(windows.explore.open).toBe(true);
    expect(windows.mods.open).toBe(true);
    expect(windows.bisect.open).toBe(true);
    expect(windows.settings.open).toBe(true);
    expect(windows.hud.open).toBe(false);
    expect(windows.live.open).toBe(false);
    expect(windows.help.open).toBe(false);
  });

  it('captures and restores Custom Full preset with >4 open panels across scale changes', () => {
    const base = createDefaultWindows(1512, 804);
    base.explore.open = true;
    base.live.open = true;
    base.bisect.open = true;
    // 5 open panels (mods, hud, explore, live, bisect)
    const captured = captureCustomFullPreset(base, 1512, 804);
    expect(captured.panels).toHaveLength(5);

    // Restore onto 115% scale bounds (1303x687)
    const restored = applyCustomFullPreset(captured, 1303, 687, createDefaultWindows(1303, 687));
    const openCount = Object.values(restored.windows).filter((w) => w.open).length;
    expect(openCount).toBe(5);

    for (const win of Object.values(restored.windows)) {
      if (!win.open) continue;
      expect(win.x).toBeGreaterThanOrEqual(0);
      expect(win.y).toBeGreaterThanOrEqual(0);
      expect(win.x + win.width).toBeLessThanOrEqual(1303);
      expect(win.y + win.height).toBeLessThanOrEqual(687);
    }
  });

  it('rescales panel bounds proportionally when changing scale from 85% to 115%', () => {
    const start = createDefaultWindows(1794, 963);
    const rescaled = rescaleWindowsToBounds(start, 1794, 963, 1303, 687);
    for (const win of Object.values(rescaled)) {
      expect(win.x + win.width).toBeLessThanOrEqual(1303);
      expect(win.y + win.height).toBeLessThanOrEqual(687);
    }
  });

  it('preserves user panel geometry across transient Minecraft boot resize (1920x1080 -> 925x530 -> 1920x1080)', () => {
    const fullW = 1800;
    const fullH = 980;
    const custom = createDefaultWindows(fullW, fullH);
    custom.mods = { open: true, x: 42, y: 28, width: 1020, height: 860, zIndex: 12, maximized: false };
    custom.hud = { open: true, x: 1080, y: 60, width: 680, height: 740, zIndex: 13, maximized: false };

    const canonical = captureNormalizedLayout(custom, fullW, fullH);
    // Transient boot window (clamped) does not mutate canonical ratios
    const bootProjected = projectNormalizedLayout(canonical, 860, 480);
    expect(bootProjected.mods.x + bootProjected.mods.width).toBeLessThanOrEqual(860);
    expect(bootProjected.hud.y + bootProjected.hud.height).toBeLessThanOrEqual(480);

    // Restoring fullscreen recovers exact user panel coordinates and dimensions
    const restored = projectNormalizedLayout(canonical, fullW, fullH);
    expect(restored.mods).toEqual(custom.mods);
    expect(restored.hud).toEqual(custom.hud);

    // Legacy v1 migration preserves custom geometry too
    const migrated = migrateLegacyWindowsToNormalized({ mods: custom.mods }, fullW, fullH);
    const fromLegacy = projectNormalizedLayout(migrated, fullW, fullH);
    expect(fromLegacy.mods).toEqual(custom.mods);
  });
});

describe('Desktop Settings (System Tray), Pinned HUD Config & Zero-Copy Frame Encoding', () => {
  it('defaults to minimizeToTray=true, Shift+Tab keybind, and default HUD pin config', () => {
    expect(DEFAULT_DESKTOP_SETTINGS).toMatchObject({
      minimizeToTray: true,
      overlayKeybind: { key: 'Tab', shift: true, ctrl: false, alt: false },
      enhancedHotSwapRuntime: true,
      hudConfig: DEFAULT_HUD_PIN_CONFIG,
      privacyGuard: { enabled: false, autoOnRecord: false, streamerMode: false, censorCoords: true },
      performanceMode: { mode: 'off', reduceBlur: true },
      radialWheel: { keybind: { key: 'Q', shift: false, ctrl: false, alt: true } },
    });
    expect(normalizeDesktopSettings(null)).toEqual(DEFAULT_DESKTOP_SETTINGS);
    expect(normalizeDesktopSettings({ minimizeToTray: false, overlayMaxFps: 240 })).toMatchObject({
      minimizeToTray: false,
      overlayKeybind: { key: 'Tab', shift: true, ctrl: false, alt: false },
      enhancedHotSwapRuntime: true,
      companionOnboardingDismissedVersion: undefined,
      hudConfig: DEFAULT_HUD_PIN_CONFIG,
    });

    expect(
      normalizeHudPinConfig({
        pinned: true,
        position: 'bottom-right',
        compact: false,
        showClock: true,
        showPing: false,
      })
    ).toEqual({
      ...DEFAULT_HUD_PIN_CONFIG,
      pinned: true,
      position: 'bottom-right',
      compact: false,
      showClock: true,
      showPing: false,
    });

    // Invalid corner falls back safely to top-left
    expect(normalizeHudPinConfig({ position: 'center' as any }).position).toBe('top-left');

    // Partial updates merged against current base preserve pinned state and custom corner
    const pinnedTopLeft = normalizeHudPinConfig({ pinned: true }, DEFAULT_HUD_PIN_CONFIG);
    const movedBottomRight = normalizeHudPinConfig({ position: 'bottom-right' }, pinnedTopLeft);
    expect(movedBottomRight.pinned).toBe(true);
    expect(movedBottomRight.position).toBe('bottom-right');

    const unpinnedThenRepinned = normalizeHudPinConfig(
      { pinned: true },
      normalizeHudPinConfig({ pinned: false }, movedBottomRight)
    );
    expect(unpinnedThenRepinned.pinned).toBe(true);
    expect(unpinnedThenRepinned.position).toBe('bottom-right');

    // Tray flyout coordinates stay clamped inside display workArea
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const bottomRightPos = computeTrayPopupPosition(
      { x: 1860, y: 1040, width: 24, height: 40 },
      workArea,
      288,
      316
    );
    expect(bottomRightPos.x).toBeLessThanOrEqual(1920 - 288 - 8);
    expect(bottomRightPos.y).toBeLessThanOrEqual(1040 - 316 - 8);
    expect(bottomRightPos.x).toBeGreaterThanOrEqual(8);
    expect(bottomRightPos.y).toBeGreaterThanOrEqual(8);
  });

  it('persists and reloads settings atomically on disk', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'lm-desktop-settings-'));
    const settingsFile = path.join(tmpDir, 'desktop-settings.json');
    try {
      const saved = await updateDesktopSettings({ minimizeToTray: false }, settingsFile);
      expect(saved.minimizeToTray).toBe(false);
      expect(saved.overlayKeybind).toEqual({ key: 'Tab', shift: true, ctrl: false, alt: false });

      const reloaded = await loadDesktopSettings(settingsFile);
      expect(reloaded.minimizeToTray).toBe(false);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('encodes dirty sub-rectangles directly into a reusable scratch buffer with zero-copy semantics', () => {
    const fullW = 4;
    const fullH = 4;
    const bgra = Buffer.alloc(fullW * fullH * 4);
    // Pixel at (2, 1) -> BGRA = (10, 20, 30, 255) -> RGBA = (30, 20, 10, 255)
    const offset = (1 * fullW + 2) * 4;
    bgra[offset] = 10;
    bgra[offset + 1] = 20;
    bgra[offset + 2] = 30;
    bgra[offset + 3] = 255;

    const scratch = Buffer.allocUnsafe(OVERLAY_FRAME_HEADER_BYTES + 2 * 2 * 4);
    const written = writeEncodedRgbaFrameInto(scratch, bgra, fullW, fullH, 2, 1, 2, 2);
    expect(written).toBe(OVERLAY_FRAME_HEADER_BYTES + 16);

    const decoded = decodeRgbaFrame(scratch.subarray(0, written));
    expect(decoded.width).toBe(4);
    expect(decoded.height).toBe(4);
    expect(decoded.dirtyX).toBe(2);
    expect(decoded.dirtyY).toBe(1);
    expect(decoded.dirtyWidth).toBe(2);
    expect(decoded.dirtyHeight).toBe(2);
    expect(Array.from(decoded.rgba.subarray(0, 4))).toEqual([30, 20, 10, 255]);
  });
});
