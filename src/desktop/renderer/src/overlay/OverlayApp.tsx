import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Boxes,
  Compass,
  Activity,
  HelpCircle,
  Settings,
  Radio,
  Languages,
  RefreshCw,
  Sparkles,
  Image as ImageIcon,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Pause,
  Play,
  X,
  FolderGit2,
  RotateCw,
  Gauge,
  Wifi,
  LayoutGrid,
  ChevronDown,
  Save,
  Move,
  Sliders,
  MoveHorizontal,
  MoveVertical,
  MoveDiagonal,
  MoveDiagonal2,
  Pin,
  PinOff,
  Cpu,
  MapPin,
  Trees,
  Sun,
  Film,
  Gamepad2,
  Headphones,
  Globe,
  Zap,
  ShieldAlert,
  Grid,
  Video,
  Camera,
  MessageSquare,
  Box,
  Power,
} from 'lucide-react';
import { DownloadCenter } from '../components/DownloadCenter.js';
import { CustomSelect } from '../components/CustomSelect.js';
import type { TourStep } from '../components/TourOverlay.js';
import {
  OVERLAY_ONBOARDING_STORAGE_KEY,
  OVERLAY_TOUR_PAGE_KEY,
} from './OverlayOnboardingModal.js';
import {
  OverlayWindowFrame,
  type ResizeCursorState,
  type ResizeDirection,
} from './OverlayWindowFrame.js';
import {
  ALL_PANEL_IDS,
  SNAP_TEMPLATES,
  applyCustomFullPreset,
  applySnapTemplate,
  assignSlotPanel,
  captureCustomFullPreset,
  captureNormalizedLayout,
  clampWindowsToBounds,
  computePanelConstraints,
  createDefaultSnapSlotConfig,
  createDefaultWindows,
  migrateLegacyWindowsToNormalized,
  projectNormalizedLayout,
  type CustomFullPreset,
  type HubPanelId,
  type LayoutMode,
  type PanelId,
  type PanelWindowState,
  type PopoutPanelId,
  type SavedOverlayLayout,
  type SnapSlotConfig,
  type SnapTemplateId,
} from './layoutEngine.js';
import {
  OVERLAY_HUBS,
  isHubPanelId,
  type OverlaySubModuleId,
} from './moduleRegistry.js';
import { isFlashbackModeActive, isHubVisibleInRail, isRadialActionAvailable } from './compatResolver.js';
import { HubPanelView } from './components/HubPanelView.js';
import { PanelErrorBoundary } from './components/PanelErrorBoundary.js';
import type { PowerCompatSettingsValue } from '../components/PowerCompatSettingsSection.js';
import { overlayRecorderEngine } from './components/recorderEngine.js';
import type {
  CompatCapabilities,
  OverlayRenderMode,
  PerformanceModeConfig,
  PowerProfileId,
  PrivacyGuardConfig,
  RadialActionId,
  RadialWheelConfig,
} from '../../../overlay/protocol.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useTheme } from '../theme/ThemeContext.js';

const ModsView = React.lazy(() => import('../views/ModsView.js').then((m) => ({ default: m.ModsView })));
const ExploreView = React.lazy(() => import('../views/ExploreView.js').then((m) => ({ default: m.ExploreView })));
const BisectView = React.lazy(() => import('../views/BisectView.js').then((m) => ({ default: m.BisectView })));
const HelpView = React.lazy(() => import('../views/HelpView.js').then((m) => ({ default: m.HelpView })));
const SettingsView = React.lazy(() => import('../views/SettingsView.js').then((m) => ({ default: m.SettingsView })));
const RecorderPanel = React.lazy(() =>
  import('./components/RecorderPanel.js').then((m) => ({ default: m.RecorderPanel }))
);
const FlashbackPanel = React.lazy(() =>
  import('./components/FlashbackPanel.js').then((m) => ({ default: m.FlashbackPanel }))
);
const ScreenshotGalleryPanel = React.lazy(() =>
  import('./components/ScreenshotGalleryPanel.js').then((m) => ({ default: m.ScreenshotGalleryPanel }))
);
const PerfAndStreamPanel = React.lazy(() =>
  import('./components/PerfAndStreamPanel.js').then((m) => ({ default: m.PerfAndStreamPanel }))
);
const StreamChatPanel = React.lazy(() =>
  import('./components/StreamChatPanel.js').then((m) => ({ default: m.StreamChatPanel }))
);
const LitematicaViewerPanel = React.lazy(() =>
  import('./components/LitematicaViewerPanel.js').then((m) => ({ default: m.LitematicaViewerPanel }))
);
const AppsDrawerModal = React.lazy(() =>
  import('./components/AppsDrawerModal.js').then((m) => ({ default: m.AppsDrawerModal }))
);
const RadialQuickWheel = React.lazy(() =>
  import('./components/RadialQuickWheel.js').then((m) => ({ default: m.RadialQuickWheel }))
);
const OverlayOnboardingModal = React.lazy(() =>
  import('./OverlayOnboardingModal.js').then((m) => ({ default: m.OverlayOnboardingModal }))
);
const TourOverlay = React.lazy(() =>
  import('../components/TourOverlay.js').then((m) => ({ default: m.TourOverlay }))
);

const PanelSuspenseFallback: React.FC = () => (
  <div className="h-full w-full flex items-center justify-center text-xs text-nordic-muted">
    Loading...
  </div>
);

interface HotswapResultItem {
  actionId: string;
  action?: 'install' | 'update' | 'toggle' | 'remove';
  target?: string;
  success: boolean;
  requiresRestart?: boolean;
  loadedModIds?: string[];
  rolledBack?: boolean;
  error?: string;
  timestamp: string;
}

function formatHotswapLiveLabel(
  res: HotswapResultItem,
  ov: {
    hotswapLiveRemove: string;
    hotswapLiveUpdate: string;
    hotswapLiveToggle: string;
    hotswapLiveInstall: string;
  }
): string {
  const mods = res.loadedModIds && res.loadedModIds.length > 0 ? res.loadedModIds.join(', ') : res.target || 'ok';
  switch (res.action) {
    case 'remove':
      return ov.hotswapLiveRemove.replace('{mods}', mods);
    case 'update':
      return ov.hotswapLiveUpdate.replace('{mods}', mods);
    case 'toggle':
      return ov.hotswapLiveToggle.replace('{mods}', mods);
    default:
      return ov.hotswapLiveInstall.replace('{mods}', mods);
  }
}

interface OverlayKeybind {
  key: string;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

function formatKeybindLabel(kb?: OverlayKeybind): string {
  if (!kb || !kb.key) return 'Shift+Tab';
  const parts: string[] = [];
  if (kb.ctrl) parts.push('Ctrl');
  if (kb.alt) parts.push('Alt');
  if (kb.shift) parts.push('Shift');
  parts.push(kb.key);
  return parts.join('+');
}

interface HudPinConfig {
  pinned: boolean;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  compact: boolean;
  showFps: boolean;
  showCoords: boolean;
  showBiome: boolean;
  showMemory: boolean;
  showClock: boolean;
  showPing: boolean;
}

const DEFAULT_HUD_PIN_CONFIG: HudPinConfig = {
  pinned: false,
  position: 'top-left',
  compact: true,
  showFps: true,
  showCoords: true,
  showBiome: true,
  showMemory: true,
  showClock: false,
  showPing: true,
};

interface OverlayStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  connectedClients: number;
  visible: boolean;
  pauseOnOpen: boolean;
  overlayScale: number;
  overlayKeybind?: OverlayKeybind;
  hudConfig?: HudPinConfig;
  privacyGuard?: PrivacyGuardConfig;
  performanceMode?: PerformanceModeConfig;
  performanceModeActive?: boolean;
  powerProfile?: PowerProfileId;
  preferNativeOverlay?: boolean;
  renderMode?: OverlayRenderMode;
  osrFpsState?: 'stopped' | 'idle' | 'active';
  world3dLyricsEnabled?: boolean;
  compatCapabilities?: CompatCapabilities | null;
  radialWheel?: RadialWheelConfig;
  radialState?: { open: boolean; execute?: boolean; updatedAt: string };
  cleanCaptureActive?: boolean;
  pendingLockedOpsCount?: number;
  pendingLockedOps?: Array<{
    id: string;
    action: 'toggle' | 'remove';
    modsDir: string;
    fileName: string;
    enable?: boolean;
    createdAt: string;
  }>;
  enhancedHotSwapEnabled?: boolean;
  jbrRuntime?: {
    major: 21 | 25;
    label: string;
    installed: boolean;
    javaExePath: string | null;
    installDir: string;
    approxSizeMb: number;
    downloading: boolean;
    progressPercent: number;
    stage?: string;
  };
  telemetry: {
    fps: number;
    screenWidth: number;
    screenHeight: number;
    memoryUsedMb?: number;
    memoryMaxMb?: number;
    memoryPercent?: number;
    inWorld?: boolean;
    x?: number;
    y?: number;
    z?: number;
    facing?: string;
    biome?: string;
    dimension?: string;
    day?: number;
    timeFormatted?: string;
    isDay?: boolean;
    pingMs?: number;
    entityCount?: number;
    updatedAt: string;
  };
  context: {
    mode: 'homescreen' | 'in_world';
    mcVersion?: string;
    loader?: string;
    worldName?: string;
    enhancedHotSwap?: boolean;
    jvmVendor?: string;
    updatedAt: string;
  };
  stagedQueue: Array<{
    id: string;
    action: 'install' | 'update' | 'toggle' | 'remove';
    target: string;
    targetPaths?: string[];
    enable?: boolean;
    createdAt: string;
    reason: string;
  }>;
  recentHotswapResults: HotswapResultItem[];
}

interface ToastItem {
  id: number;
  tone: 'ok' | 'warn' | 'err';
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

const DEFAULT_PRIVACY_GUARD: PrivacyGuardConfig = {
  enabled: false,
  streamerMode: false,
  autoOnRecord: false,
  censorServerIp: true,
  censorCoords: true,
  censorWorldName: true,
  censorChatAndPlayers: false,
};

const DEFAULT_PERFORMANCE_MODE: PerformanceModeConfig = {
  mode: 'off',
  autoFpsThreshold: 45,
  reduceBlur: true,
  osrScaleFactor: 0.75,
};

const DEFAULT_RADIAL_WHEEL: RadialWheelConfig = {
  keybind: { key: 'Q', shift: false, ctrl: false, alt: true },
  slots: [
    'record-toggle',
    'save-replay',
    'screenshot',
    'privacy-toggle',
    'mute-svc',
    'perf-toggle',
    'reload-shaders',
    'open-apps',
  ],
};

const PAUSE_STORAGE_KEY = 'loadmoder_overlay_pause_on_open';
const SCALE_STORAGE_KEY = 'loadmoder_overlay_scale';
const WINDOWS_STORAGE_KEY = 'loadmoder_overlay_windows_v1';
const WINDOWS_STORAGE_V2_KEY = 'loadmoder_overlay_windows_v2';
const SNAP_CONFIG_STORAGE_KEY = 'loadmoder_overlay_snap_config_v1';
const CUSTOM_FULL_STORAGE_KEY = 'loadmoder_overlay_custom_full_v1';
const LAYOUT_MODE_STORAGE_KEY = 'loadmoder_overlay_layout_mode_v1';
const SCALE_PRESETS = [0.85, 1.0, 1.15];

function loadInitialSavedLayout(): SavedOverlayLayout {
  try {
    const rawV2 = localStorage.getItem(WINDOWS_STORAGE_V2_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (parsed && parsed.version === 2 && parsed.panels && typeof parsed.panels === 'object') {
        return parsed as SavedOverlayLayout;
      }
    }
    const rawV1 = localStorage.getItem(WINDOWS_STORAGE_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1);
      if (parsed && typeof parsed === 'object') {
        const migrated = migrateLegacyWindowsToNormalized(parsed);
        localStorage.setItem(WINDOWS_STORAGE_V2_KEY, JSON.stringify(migrated));
        return migrated;
      }
    }
  } catch {}
  return captureNormalizedLayout(createDefaultWindows(1512, 804), 1512, 804);
}
const TOAST_TTL_MS = 4000;

const StaticPanelView = React.memo<{
  id: 'mods' | 'explore' | 'bisect' | 'help' | 'settings';
  onGoToExplore: () => void;
  onOpenDiagnostics: () => void;
  onOpenSettings: () => void;
  onStartTour: () => void;
}>(({ id, onGoToExplore, onOpenDiagnostics, onOpenSettings, onStartTour }) => {
  const content = (() => {
    switch (id) {
      case 'mods':
        return <ModsView onGoToExplore={onGoToExplore} />;
      case 'explore':
        return <ExploreView />;
      case 'bisect':
        return <BisectView />;
      case 'help':
        return (
          <HelpView
            onOpenDiagnostics={onOpenDiagnostics}
            onOpenSettings={onOpenSettings}
            onStartTour={onStartTour}
          />
        );
      case 'settings':
        return <SettingsView onStartTour={onStartTour} />;
    }
  })();
  return <Suspense fallback={<PanelSuspenseFallback />}>{content}</Suspense>;
});

const ResizeCursorBadge: React.FC<{ cursor: ResizeCursorState }> = ({ cursor }) => {
  const renderIcon = (dir: ResizeDirection) => {
    if (dir === 'e' || dir === 'w') return <MoveHorizontal className="w-4 h-4 text-emerald-300" />;
    if (dir === 'n' || dir === 's') return <MoveVertical className="w-4 h-4 text-emerald-300" />;
    if (dir === 'ne' || dir === 'sw') return <MoveDiagonal className="w-4 h-4 text-emerald-300" />;
    return <MoveDiagonal2 className="w-4 h-4 text-emerald-300" />;
  };

  return (
    <div
      style={{
        position: 'fixed',
        left: cursor.clientX + 14,
        top: cursor.clientY + 14,
      }}
      className="pointer-events-none z-[9500] w-7 h-7 rounded-full bg-obsidian-surface/95 border border-emerald-primary/80 shadow-xl flex items-center justify-center"
    >
      {renderIcon(cursor.dir)}
    </div>
  );
};

const SnapThumb: React.FC<{ mode: LayoutMode }> = ({ mode }) => {
  switch (mode) {
    case 'freeform':
      return (
        <div className="w-full h-9 rounded border border-dashed border-nordic-muted/50 bg-obsidian-bg/70 flex items-center justify-center">
          <Move className="w-3.5 h-3.5 text-nordic-muted" />
        </div>
      );
    case 'single':
      return (
        <div className="w-full h-9 rounded bg-obsidian-bg/80 p-1 flex">
          <div className="flex-1 rounded-[3px] bg-emerald-primary/35 border border-emerald-primary/60" />
        </div>
      );
    case 'split-even':
      return (
        <div className="w-full h-9 rounded bg-obsidian-bg/80 p-1 grid grid-cols-2 gap-1">
          <div className="rounded-[3px] bg-emerald-primary/35 border border-emerald-primary/60" />
          <div className="rounded-[3px] bg-emerald-primary/25 border border-emerald-primary/45" />
        </div>
      );
    case 'split-focus':
      return (
        <div className="w-full h-9 rounded bg-obsidian-bg/80 p-1 grid grid-cols-3 gap-1">
          <div className="col-span-2 rounded-[3px] bg-emerald-primary/35 border border-emerald-primary/60" />
          <div className="col-span-1 rounded-[3px] bg-emerald-primary/25 border border-emerald-primary/45" />
        </div>
      );
    case 'three-pane':
      return (
        <div className="w-full h-9 rounded bg-obsidian-bg/80 p-1 grid grid-cols-5 grid-rows-2 gap-1">
          <div className="col-span-3 row-span-2 rounded-[3px] bg-emerald-primary/35 border border-emerald-primary/60" />
          <div className="col-span-2 row-span-1 rounded-[3px] bg-emerald-primary/25 border border-emerald-primary/45" />
          <div className="col-span-2 row-span-1 rounded-[3px] bg-emerald-primary/20 border border-emerald-primary/40" />
        </div>
      );
    case 'quad-grid':
      return (
        <div className="w-full h-9 rounded bg-obsidian-bg/80 p-1 grid grid-cols-2 grid-rows-2 gap-1">
          <div className="rounded-[3px] bg-emerald-primary/35 border border-emerald-primary/60" />
          <div className="rounded-[3px] bg-emerald-primary/25 border border-emerald-primary/45" />
          <div className="rounded-[3px] bg-emerald-primary/25 border border-emerald-primary/45" />
          <div className="rounded-[3px] bg-emerald-primary/20 border border-emerald-primary/40" />
        </div>
      );
    case 'custom-full':
      return (
        <div className="w-full h-9 rounded border border-emerald-primary/40 bg-obsidian-bg/80 p-1 relative overflow-hidden">
          <div className="absolute left-1 top-1 w-6 h-5 rounded-[2px] bg-emerald-primary/35 border border-emerald-primary/60" />
          <div className="absolute right-1 bottom-1 w-7 h-4 rounded-[2px] bg-amber-400/30 border border-amber-400/55" />
          <Sliders className="w-3 h-3 text-emerald-300 absolute right-1 top-1" />
        </div>
      );
  }
};

export const OverlayApp: React.FC = () => {
  const { language, toggleLanguage, t } = useLanguage();
  const { theme } = useTheme();
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const snapMenuRef = useRef<HTMLDivElement | null>(null);
  const snapPopoverRef = useRef<HTMLDivElement | null>(null);
  const [snapPopoverStyle, setSnapPopoverStyle] = useState<{ top: number; left: number; width: number }>({
    top: 52,
    left: 12,
    width: 400,
  });
  const zCounterRef = useRef(10);
  const toastIdRef = useRef(1);
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const prevConnectedRef = useRef<number>(0);
  const relaunchingRef = useRef<boolean>(false);
  const relaunchTimerRef = useRef<number | null>(null);
  const lastBoundsRef = useRef<{ width: number; height: number }>({ width: 1512, height: 804 });
  const savedLayoutRef = useRef<SavedOverlayLayout>(loadInitialSavedLayout());
  const persistLayoutTimerRef = useRef<number | null>(null);

  const [workspaceBounds, setWorkspaceBounds] = useState<{ width: number; height: number }>({
    width: 1512,
    height: 804,
  });

  const [windows, setWindows] = useState<Record<PanelId, PanelWindowState>>(() =>
    projectNormalizedLayout(savedLayoutRef.current, 1512, 804)
  );
  const windowsRef = useRef(windows);
  windowsRef.current = windows;

  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => {
    try {
      const saved = localStorage.getItem(LAYOUT_MODE_STORAGE_KEY) as LayoutMode | null;
      if (saved) return saved;
    } catch {}
    return 'split-focus';
  });

  const [snapSlotConfig, setSnapSlotConfig] = useState<SnapSlotConfig>(() => {
    const defaults = createDefaultSnapSlotConfig();
    try {
      const saved = localStorage.getItem(SNAP_CONFIG_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...defaults, ...parsed };
      }
    } catch {}
    return defaults;
  });

  const [customFullPreset, setCustomFullPreset] = useState<CustomFullPreset | null>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_FULL_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as CustomFullPreset;
    } catch {}
    return null;
  });

  const [snapOpen, setSnapOpen] = useState(false);
  const [selectedSnapTab, setSelectedSnapTab] = useState<LayoutMode>(layoutMode);
  const [focusedPanel, setFocusedPanel] = useState<PanelId>('mods');
  const [status, setStatus] = useState<OverlayStatus | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<OverlayStatus['telemetry'] | null>(null);
  const [activeInstance, setActiveInstance] = useState<{
    name: string;
    gameVersion?: string;
    loader?: string;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [resizeCursor, setResizeCursor] = useState<ResizeCursorState | null>(null);
  const lastSeenActionIdRef = useRef<string | null>(null);
  const overlayStringsRef = useRef(t.overlay);
  overlayStringsRef.current = t.overlay;
  const [relaunching, setRelaunching] = useState(false);
  const [isOverlayOnboardingOpen, setIsOverlayOnboardingOpen] = useState(false);
  const [isOverlayTourOpen, setIsOverlayTourOpen] = useState(false);
  const onboardingTriggeredRef = useRef(false);
  const [appsDrawerOpen, setAppsDrawerOpen] = useState(false);
  const [radialOpen, setRadialOpen] = useState(false);
  const [pendingPreviewScreenshot, setPendingPreviewScreenshot] = useState<string | null>(null);
  const [activeHubSubTabs, setActiveHubSubTabs] = useState<Record<HubPanelId, OverlaySubModuleId>>({
    'hub-media': OVERLAY_HUBS['hub-media'].defaultSubModule,
    'hub-game': OVERLAY_HUBS['hub-game'].defaultSubModule,
    'hub-social': OVERLAY_HUBS['hub-social'].defaultSubModule,
    'hub-world': OVERLAY_HUBS['hub-world'].defaultSubModule,
    'hub-perf': OVERLAY_HUBS['hub-perf'].defaultSubModule,
  });

  useEffect(() => {
    if (!status?.visible || onboardingTriggeredRef.current) return;
    try {
      const done = localStorage.getItem(OVERLAY_ONBOARDING_STORAGE_KEY);
      if (done !== 'completed') {
        onboardingTriggeredRef.current = true;
        setIsOverlayOnboardingOpen(true);
      }
    } catch {}
  }, [status?.visible]);

  const handleStartOverlayTour = useCallback(() => {
    try {
      localStorage.removeItem(OVERLAY_ONBOARDING_STORAGE_KEY);
      localStorage.removeItem(`loadmoder_tour_${OVERLAY_TOUR_PAGE_KEY}`);
    } catch {}
    setSnapOpen(false);
    setIsOverlayTourOpen(false);
    setIsOverlayOnboardingOpen(true);
  }, []);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      tone: 'ok' | 'warn' | 'err',
      text: string,
      action?: { label: string; onClick: () => void }
    ) => {
      const id = toastIdRef.current++;
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, tone, text, actionLabel: action?.label, onAction: action?.onClick },
      ]);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, TOAST_TTL_MS);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    return () => {
      for (const timer of toastTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      toastTimersRef.current.clear();
      if (relaunchTimerRef.current !== null) {
        window.clearTimeout(relaunchTimerRef.current);
      }
      if (persistLayoutTimerRef.current !== null) {
        window.clearTimeout(persistLayoutTimerRef.current);
        persistLayoutTimerRef.current = null;
        try {
          localStorage.setItem(WINDOWS_STORAGE_V2_KEY, JSON.stringify(savedLayoutRef.current));
        } catch {}
      }
    };
  }, []);

  const persistUserLayout = useCallback(
    (nextWindows: Record<PanelId, PanelWindowState>, boundsW?: number, boundsH?: number) => {
      const rect = workspaceRef.current?.getBoundingClientRect();
      const bW = boundsW ?? (rect && rect.width >= 400 ? Math.floor(rect.width) : lastBoundsRef.current.width);
      const bH = boundsH ?? (rect && rect.height >= 300 ? Math.floor(rect.height) : lastBoundsRef.current.height);
      savedLayoutRef.current = captureNormalizedLayout(nextWindows, bW, bH);
      if (persistLayoutTimerRef.current !== null) {
        window.clearTimeout(persistLayoutTimerRef.current);
      }
      persistLayoutTimerRef.current = window.setTimeout(() => {
        persistLayoutTimerRef.current = null;
        try {
          localStorage.setItem(WINDOWS_STORAGE_V2_KEY, JSON.stringify(savedLayoutRef.current));
        } catch {}
      }, 200);
    },
    []
  );

  const constraints = useMemo(
    () => computePanelConstraints(workspaceBounds.width, workspaceBounds.height),
    [workspaceBounds.width, workspaceBounds.height]
  );

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';

    // Ensure clicks on text inputs inside OSR overlay deterministically acquire focus without fighting Blink caret placement
    const ensureInputFocusOnClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const directInput = target.closest('input, textarea') as HTMLInputElement | HTMLTextAreaElement | null;
      if (directInput && !directInput.disabled && !directInput.readOnly) {
        if (document.activeElement !== directInput) {
          directInput.focus({ preventScroll: true });
        }
        return;
      }
      const searchBox = target.closest('[data-tour*="search"]') as HTMLElement | null;
      if (searchBox && !target.closest('button')) {
        const innerInput = searchBox.querySelector('input') as HTMLInputElement | null;
        if (innerInput && !innerInput.disabled && !innerInput.readOnly && document.activeElement !== innerInput) {
          innerInput.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener('mouseup', ensureInputFocusOnClick, false);
    return () => {
      document.removeEventListener('mouseup', ensureInputFocusOnClick, false);
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, []);

  useEffect(() => {
    const syncBounds = () => {
      const rect = workspaceRef.current?.getBoundingClientRect();
      if (!rect || rect.width < 400 || rect.height < 300) return;
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      const prev = lastBoundsRef.current;
      if (prev.width === nextW && prev.height === nextH) return;

      lastBoundsRef.current = { width: nextW, height: nextH };
      setWorkspaceBounds({ width: nextW, height: nextH });
      // Project from canonical ratios without mutating savedLayoutRef or localStorage
      setWindows(projectNormalizedLayout(savedLayoutRef.current, nextW, nextH));
    };

    syncBounds();
    const ro = new ResizeObserver(syncBounds);
    if (workspaceRef.current) {
      ro.observe(workspaceRef.current);
    }
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, layoutMode);
    } catch {}
  }, [layoutMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SNAP_CONFIG_STORAGE_KEY, JSON.stringify(snapSlotConfig));
    } catch {}
  }, [snapSlotConfig]);

  const updateSnapPopoverPosition = useCallback(() => {
    const trigger = snapMenuRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const margin = 12;
    const width = Math.min(400, Math.max(260, vw - margin * 2));
    const desiredLeft = rect.right - width;
    const clampedLeft = Math.max(margin, Math.min(desiredLeft, vw - width - margin));
    const top = Math.max(48, Math.round(rect.bottom + 8));
    setSnapPopoverStyle({ top, left: Math.round(clampedLeft), width });
  }, []);

  useLayoutEffect(() => {
    if (!snapOpen) return;
    updateSnapPopoverPosition();
  }, [snapOpen, updateSnapPopoverPosition]);

  useEffect(() => {
    if (!snapOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (snapMenuRef.current?.contains(target)) return;
      if (snapPopoverRef.current?.contains(target)) return;
      if (target.closest?.('[data-custom-select-menu="true"]')) return;
      setSnapOpen(false);
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setSnapOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updateSnapPopoverPosition);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updateSnapPopoverPosition);
    };
  }, [snapOpen, updateSnapPopoverPosition]);

  const refreshState = useCallback(async () => {
    try {
      const [ovStatus, instData] = await Promise.all([
        window.api.overlay.getStatus(),
        window.api.instances.getAll(),
      ]);
      setStatus(ovStatus);
      if (ovStatus?.telemetry) {
        setLiveTelemetry(ovStatus.telemetry);
      }
      if (instData?.active) {
        setActiveInstance({
          name: instData.active.name,
          gameVersion: instData.active.gameVersion,
          loader: instData.active.loader,
        });
      }
    } catch {}
  }, []);

  useEffect(() => {
    const savedPause = localStorage.getItem(PAUSE_STORAGE_KEY);
    if (savedPause !== null) {
      void window.api.overlay.setPauseOnOpen(savedPause === 'true');
    }
    const savedScale = Number(localStorage.getItem(SCALE_STORAGE_KEY));
    if (Number.isFinite(savedScale) && savedScale >= 0.75 && savedScale <= 1.4) {
      void window.api.overlay.setScale(savedScale);
    }
    void refreshState();
  }, [refreshState]);

  useEffect(() => {
    const unsubOverlay = window.api.overlay.onStatusChanged((nextStatus: OverlayStatus) => {
      setStatus(nextStatus);
      if (nextStatus?.telemetry) {
        setLiveTelemetry(nextStatus.telemetry);
      }
      const ov = overlayStringsRef.current;

      const prevConnected = prevConnectedRef.current;
      const nextConnected = nextStatus?.connectedClients ?? 0;
      prevConnectedRef.current = nextConnected;

      if (relaunchingRef.current && prevConnected === 0 && nextConnected > 0) {
        relaunchingRef.current = false;
        setRelaunching(false);
        if (relaunchTimerRef.current !== null) {
          window.clearTimeout(relaunchTimerRef.current);
          relaunchTimerRef.current = null;
        }
        pushToast('ok', ov.toastReconnected);
      }

      const latest = nextStatus?.recentHotswapResults?.[0];
      if (latest && latest.actionId !== lastSeenActionIdRef.current) {
        lastSeenActionIdRef.current = latest.actionId;
        if (!latest.success) {
          pushToast(
            'err',
            ov.toastHotswapFail
              .replace('{target}', latest.target ?? 'mod')
              .replace('{error}', latest.error ?? ov.liveHistoryUnknownErr)
          );
        } else if (latest.requiresRestart) {
          pushToast(
            'warn',
            ov.toastHotswapRestart.replace('{target}', latest.target ?? 'Mod')
          );
        } else if (
          (latest.loadedModIds && latest.loadedModIds.length > 0) ||
          latest.action === 'remove' ||
          latest.action === 'update' ||
          latest.action === 'toggle'
        ) {
          pushToast('ok', formatHotswapLiveLabel(latest, ov));
        }
      }
    });

    const unsubTelemetry = window.api.overlay.onTelemetry?.((nextTel: OverlayStatus['telemetry']) => {
      if (nextTel) {
        setLiveTelemetry(nextTel);
      }
    });

    const unsubInst = window.api.instances.onChanged(() => {
      void refreshState();
    });

    return () => {
      unsubOverlay();
      unsubTelemetry?.();
      unsubInst();
    };
  }, [pushToast, refreshState]);

  const focusPanel = useCallback(
    (id: PanelId) => {
      setFocusedPanel((prevFocused) => (prevFocused === id ? prevFocused : id));
      const prev = windowsRef.current;
      const cur = prev[id];
      let highestZ = 0;
      for (const pid of ALL_PANEL_IDS) {
        if (prev[pid].open && prev[pid].zIndex > highestZ) {
          highestZ = prev[pid].zIndex;
        }
      }
      if (cur.open && cur.zIndex >= highestZ && highestZ > 0) {
        return;
      }
      zCounterRef.current = Math.max(zCounterRef.current + 1, highestZ + 1);
      const nextZ = zCounterRef.current;
      const next = {
        ...prev,
        [id]: { ...cur, open: true, zIndex: nextZ },
      };
      windowsRef.current = next;
      setWindows(next);
      persistUserLayout(next);
    },
    [persistUserLayout]
  );

  const openExplorePanel = useCallback(() => {
    focusPanel('explore');
  }, [focusPanel]);

  const openDiagnosticsPanel = useCallback(() => {
    focusPanel('bisect');
  }, [focusPanel]);

  const openSettingsPanel = useCallback(() => {
    focusPanel('settings');
  }, [focusPanel]);

  const overlayTourSteps: TourStep[] = useMemo(
    () => [
      {
        targetSelector: '[data-tour="overlay-context-badge"]',
        title: t.overlayTour.step1Title,
        description: t.overlayTour.step1Desc,
      },
      {
        targetSelector: '[data-tour="overlay-apps-btn"]',
        title: t.overlayTour.step2Title,
        description: t.overlayTour.step2Desc,
      },
      {
        targetSelector: '[data-tour="overlay-rail"]',
        title: t.overlayTour.step3Title,
        description: t.overlayTour.step3Desc,
      },
      {
        targetSelector: '[data-tour="overlay-rail-hub-game"]',
        title: t.overlayTour.step4Title,
        description: t.overlayTour.step4Desc,
      },
      {
        targetSelector: '[data-tour="overlay-rail-hub-world"]',
        title: t.overlayTour.step5Title,
        description: t.overlayTour.step5Desc,
      },
      {
        targetSelector: '[data-tour="overlay-rail-hub-media"]',
        title: t.overlayTour.step6Title,
        description: t.overlayTour.step6Desc,
      },
      {
        targetSelector: '[data-tour="overlay-rail-hub-perf"]',
        title: t.overlayTour.step7Title,
        description: t.overlayTour.step7Desc,
      },
      {
        targetSelector: '[data-tour="overlay-rail-live"]',
        title: t.overlayTour.step8Title,
        description: t.overlayTour.step8Desc,
      },
      {
        targetSelector: '[data-tour="overlay-snap-btn"]',
        title: t.overlayTour.step9Title,
        description: t.overlayTour.step9Desc,
      },
      {
        targetSelector: '[data-tour="overlay-close-btn"]',
        title: t.overlayTour.step10Title,
        description: t.overlayTour.step10Desc,
      },
    ],
    [t.overlayTour]
  );

  const handleOverlayTourStepChange = useCallback(
    (stepIndex: number) => {
      if (stepIndex === 7) {
        focusPanel('live');
      }
    },
    [focusPanel]
  );

  const toggleRailPanel = useCallback(
    (id: PanelId) => {
      const prev = windowsRef.current;
      const cur = prev[id];
      const rect = workspaceRef.current?.getBoundingClientRect();
      const bW = rect && rect.width >= 400 ? Math.floor(rect.width) : lastBoundsRef.current.width;
      const bH = rect && rect.height >= 300 ? Math.floor(rect.height) : lastBoundsRef.current.height;
      if (!cur.open) {
        zCounterRef.current += 1;
        const clamped = clampWindowsToBounds(
          { ...prev, [id]: { ...cur, open: true, zIndex: zCounterRef.current } },
          bW,
          bH
        );
        windowsRef.current = clamped;
        setWindows(clamped);
        setFocusedPanel(id);
        persistUserLayout(clamped, bW, bH);
        return;
      }
      if (focusedPanel !== id) {
        zCounterRef.current += 1;
        const next = { ...prev, [id]: { ...cur, zIndex: zCounterRef.current } };
        windowsRef.current = next;
        setWindows(next);
        setFocusedPanel(id);
        persistUserLayout(next, bW, bH);
        return;
      }
      const next = { ...prev, [id]: { ...cur, open: false } };
      windowsRef.current = next;
      setWindows(next);
      persistUserLayout(next, bW, bH);
    },
    [focusedPanel, persistUserLayout]
  );

  const closePanel = useCallback(
    (id: PanelId) => {
      const prev = windowsRef.current;
      const next = {
        ...prev,
        [id]: { ...prev[id], open: false },
      };
      windowsRef.current = next;
      setWindows(next);
      persistUserLayout(next);
    },
    [persistUserLayout]
  );

  const movePanel = useCallback(
    (id: PanelId, x: number, y: number) => {
      setLayoutMode((prevMode) => (prevMode === 'freeform' ? prevMode : 'freeform'));
      const prev = windowsRef.current;
      const next = {
        ...prev,
        [id]: { ...prev[id], x, y },
      };
      windowsRef.current = next;
      setWindows(next);
      persistUserLayout(next);
    },
    [persistUserLayout]
  );

  const resizePanelBounds = useCallback(
    (id: PanelId, x: number, y: number, width: number, height: number) => {
      setLayoutMode((prevMode) => (prevMode === 'freeform' ? prevMode : 'freeform'));
      const prev = windowsRef.current;
      const next = {
        ...prev,
        [id]: { ...prev[id], x, y, width, height },
      };
      windowsRef.current = next;
      setWindows(next);
      persistUserLayout(next);
    },
    [persistUserLayout]
  );

  const toggleMaximizePanel = useCallback(
    (id: PanelId) => {
      zCounterRef.current += 1;
      const nextZ = zCounterRef.current;
      const prev = windowsRef.current;
      const next = {
        ...prev,
        [id]: { ...prev[id], maximized: !prev[id].maximized, zIndex: nextZ },
      };
      windowsRef.current = next;
      setFocusedPanel(id);
      setWindows(next);
      persistUserLayout(next);
    },
    [persistUserLayout]
  );

  const getActiveWorkspaceSize = () => {
    const rect = workspaceRef.current?.getBoundingClientRect();
    if (rect && rect.width >= 400 && rect.height >= 300) {
      return { width: Math.floor(rect.width), height: Math.floor(rect.height) };
    }
    return lastBoundsRef.current;
  };

  const localizedSnapTemplates = useMemo(() => {
    const labelMap: Record<SnapTemplateId, { name: string; shortDesc: string }> = {
      single: { name: t.overlay.tplSingleName, shortDesc: t.overlay.tplSingleDesc },
      'split-even': { name: t.overlay.tplSplitEvenName, shortDesc: t.overlay.tplSplitEvenDesc },
      'split-focus': { name: t.overlay.tplSplitFocusName, shortDesc: t.overlay.tplSplitFocusDesc },
      'three-pane': { name: t.overlay.tplThreePaneName, shortDesc: t.overlay.tplThreePaneDesc },
      'quad-grid': { name: t.overlay.tplQuadGridName, shortDesc: t.overlay.tplQuadGridDesc },
    };
    return SNAP_TEMPLATES.map((tpl) => ({
      ...tpl,
      name: labelMap[tpl.id].name,
      shortDesc: labelMap[tpl.id].shortDesc,
    }));
  }, [t.overlay]);

  const handleResetLayout = () => {
    const { width, height } = getActiveWorkspaceSize();
    const fresh = createDefaultWindows(width, height);
    setWindows(fresh);
    persistUserLayout(fresh, width, height);
    setFocusedPanel('mods');
    setLayoutMode('split-focus');
    setSelectedSnapTab('split-focus');
    setSnapOpen(false);
    pushToast('ok', t.overlay.toastResetLayout);
  };

  const handleSelectFreeform = () => {
    setLayoutMode('freeform');
    setSelectedSnapTab('freeform');
    setSnapOpen(false);
    pushToast('ok', t.overlay.toastFreeformActive);
  };

  const handleApplySnapTemplate = (templateId: SnapTemplateId) => {
    const { width, height } = getActiveWorkspaceSize();
    zCounterRef.current += 5;
    const slots = snapSlotConfig[templateId] ?? [];
    const result = applySnapTemplate(templateId, slots, width, height, windows, zCounterRef.current);
    setWindows(result.windows);
    persistUserLayout(result.windows, width, height);
    setFocusedPanel(result.focusedPanel);
    setLayoutMode(templateId);
    setSelectedSnapTab(templateId);
    setSnapOpen(false);
    const tpl = localizedSnapTemplates.find((item) => item.id === templateId);
    pushToast('ok', t.overlay.toastTemplateApplied.replace('{name}', tpl?.name ?? templateId));
  };

  const handleUpdateSlotPanel = (templateId: SnapTemplateId, slotIndex: number, nextPanel: PanelId) => {
    setSnapSlotConfig((prev) => ({
      ...prev,
      [templateId]: assignSlotPanel(prev[templateId] ?? [], slotIndex, nextPanel),
    }));
  };

  const handleSaveCustomFull = () => {
    const { width, height } = getActiveWorkspaceSize();
    const captured = captureCustomFullPreset(windows, width, height);
    if (captured.panels.length === 0) {
      pushToast('warn', t.overlay.toastCustomFullEmpty);
      return;
    }
    setCustomFullPreset(captured);
    try {
      localStorage.setItem(CUSTOM_FULL_STORAGE_KEY, JSON.stringify(captured));
    } catch {}
    setLayoutMode('custom-full');
    pushToast('ok', t.overlay.toastCustomFullSaved.replace('{count}', String(captured.panels.length)));
  };

  const handleApplyCustomFull = () => {
    if (!customFullPreset || customFullPreset.panels.length === 0) {
      pushToast('warn', t.overlay.toastCustomFullMissing);
      return;
    }
    const { width, height } = getActiveWorkspaceSize();
    zCounterRef.current += 8;
    const result = applyCustomFullPreset(customFullPreset, width, height, windows, zCounterRef.current);
    setWindows(result.windows);
    persistUserLayout(result.windows, width, height);
    setFocusedPanel(result.focusedPanel);
    setLayoutMode('custom-full');
    setSelectedSnapTab('custom-full');
    setSnapOpen(false);
    pushToast('ok', t.overlay.toastCustomFullApplied.replace('{count}', String(customFullPreset.panels.length)));
  };

  const [powerCompat, setPowerCompat] = useState<PowerCompatSettingsValue>({
    overlayEnabled: true,
    powerProfile: 'balanced',
    hibernateOnPlay: true,
    overlayIdleUnloadSec: 60,
    overlayRenderMode: 'auto',
    blurMode: 'auto',
    performanceMode: { ...DEFAULT_PERFORMANCE_MODE },
    litematicaDefaultMode: '2d',
    world3dLyricsEnabled: false,
    smtcSyncMode: 'persistent',
    screenshotWatcherEnabled: true,
    compat: {
      autoDisableMissingCompat: true,
      showInactiveCompatModules: false,
      moduleOverrides: {},
    },
  });
  const [hardwareReason, setHardwareReason] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const hydrate = (s: any) => {
      if (!s) return;
      setPowerCompat((prev) => ({
        overlayEnabled: typeof s.overlayEnabled === 'boolean' ? s.overlayEnabled : prev.overlayEnabled,
        powerProfile: s.powerProfile ?? prev.powerProfile,
        hibernateOnPlay: typeof s.hibernateOnPlay === 'boolean' ? s.hibernateOnPlay : prev.hibernateOnPlay,
        overlayIdleUnloadSec: s.overlayIdleUnloadSec ?? prev.overlayIdleUnloadSec,
        overlayRenderMode: s.overlayRenderMode ?? (s.preferNativeOverlay === false ? 'osr' : prev.overlayRenderMode),
        blurMode: s.blurMode ?? prev.blurMode,
        performanceMode: s.performanceMode ? { ...prev.performanceMode, ...s.performanceMode } : prev.performanceMode,
        litematicaDefaultMode: s.litematicaDefaultMode ?? prev.litematicaDefaultMode,
        world3dLyricsEnabled:
          typeof s.world3dLyricsEnabled === 'boolean' ? s.world3dLyricsEnabled : prev.world3dLyricsEnabled,
        smtcSyncMode: s.smtcSyncMode ?? prev.smtcSyncMode,
        screenshotWatcherEnabled:
          typeof s.screenshotWatcherEnabled === 'boolean'
            ? s.screenshotWatcherEnabled
            : prev.screenshotWatcherEnabled,
        compat: s.compat
          ? {
              autoDisableMissingCompat:
                typeof s.compat.autoDisableMissingCompat === 'boolean'
                  ? s.compat.autoDisableMissingCompat
                  : prev.compat.autoDisableMissingCompat,
              showInactiveCompatModules:
                typeof s.compat.showInactiveCompatModules === 'boolean'
                  ? s.compat.showInactiveCompatModules
                  : prev.compat.showInactiveCompatModules,
              moduleOverrides: { ...(s.compat.moduleOverrides || {}) },
            }
          : prev.compat,
      }));
    };
    window.api.app?.getDesktopSettings?.().then((s: any) => {
      if (active) hydrate(s);
    }).catch(() => {});
    window.api.app?.getHardwareProfile?.().then((hw: any) => {
      if (active && hw?.reason) setHardwareReason(hw.reason);
    }).catch(() => {});
    const unsub = window.api.app?.onSettingsChanged?.((s: any) => hydrate(s));
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  const handleUpdatePowerCompatPatch = useCallback(async (patch: Record<string, unknown>) => {
    try {
      const res = await window.api.app.updatePowerCompatSettings(patch);
      if (res?.status) {
        setStatus(res.status);
      }
    } catch {}
  }, []);

  const hudConfig: HudPinConfig = status?.hudConfig ?? DEFAULT_HUD_PIN_CONFIG;
  const privacyGuard: PrivacyGuardConfig = status?.privacyGuard ?? DEFAULT_PRIVACY_GUARD;
  const performanceMode: PerformanceModeConfig = status?.performanceMode ?? DEFAULT_PERFORMANCE_MODE;
  const performanceModeActive = Boolean(status?.performanceModeActive);
  const powerProfile: PowerProfileId = status?.powerProfile ?? powerCompat.powerProfile;
  const renderMode: OverlayRenderMode = status?.renderMode ?? 'native';
  const osrFpsState = status?.osrFpsState ?? 'stopped';
  const compatCapabilities = status?.compatCapabilities ?? null;
  const flashbackModeActive = isFlashbackModeActive(compatCapabilities, powerCompat.compat);
  const radialWheel: RadialWheelConfig = status?.radialWheel ?? DEFAULT_RADIAL_WHEEL;

  const privacyGuardRef = useRef<PrivacyGuardConfig>(privacyGuard);
  privacyGuardRef.current = privacyGuard;
  const performanceModeRef = useRef<PerformanceModeConfig>(performanceMode);
  performanceModeRef.current = performanceMode;
  const autoEnabledPrivacyForRecordRef = useRef(false);

  const handleUpdatePrivacyGuard = useCallback(async (partial: Partial<PrivacyGuardConfig>) => {
    if (partial.enabled === false || partial.autoOnRecord === false) {
      autoEnabledPrivacyForRecordRef.current = false;
    }
    const merged: PrivacyGuardConfig = {
      ...privacyGuardRef.current,
      ...partial,
    };
    privacyGuardRef.current = merged;
    setStatus((prev) => (prev ? { ...prev, privacyGuard: merged } : prev));
    try {
      const updated = await window.api.overlay.setPrivacyGuard(merged);
      setStatus(updated);
    } catch {}
  }, []);

  const handleUpdatePerformanceMode = useCallback(async (partial: Partial<PerformanceModeConfig>) => {
    const merged: PerformanceModeConfig = {
      ...performanceModeRef.current,
      ...partial,
    };
    performanceModeRef.current = merged;
    setStatus((prev) => (prev ? { ...prev, performanceMode: merged } : prev));
    try {
      const updated = await window.api.overlay.setPerformanceMode(merged);
      setStatus(updated);
    } catch {}
  }, []);

  const handleSelectPowerProfile = useCallback(async (nextProfile: PowerProfileId) => {
    try {
      const res = await window.api.app.setPowerProfile(nextProfile);
      if (res?.status) {
        setStatus(res.status);
      }
    } catch {}
  }, []);

  const handleUpdateRadialWheel = useCallback(async (next: RadialWheelConfig) => {
    setStatus((prev) => (prev ? { ...prev, radialWheel: next } : prev));
    try {
      const updated = await window.api.overlay.setRadialConfig(next);
      setStatus(updated);
    } catch {}
  }, []);

  const handleOpenHubSubTab = useCallback(
    (hubId: HubPanelId, subId: OverlaySubModuleId) => {
      setActiveHubSubTabs((prev) => ({ ...prev, [hubId]: subId }));
      focusPanel(hubId);
    },
    [focusPanel]
  );

  const handleRecordingStateChange = useCallback(
    (isRec: boolean) => {
      const pg = privacyGuardRef.current;
      if (isRec) {
        if (pg.autoOnRecord && !pg.enabled) {
          autoEnabledPrivacyForRecordRef.current = true;
          void handleUpdatePrivacyGuard({ enabled: true });
        }
      } else if (autoEnabledPrivacyForRecordRef.current) {
        autoEnabledPrivacyForRecordRef.current = false;
        if (pg.enabled) {
          void handleUpdatePrivacyGuard({ enabled: false });
        }
      }
    },
    [handleUpdatePrivacyGuard]
  );

  // Initialize single-owner recorder coordinator + show saved/error toasts cleanly across windows
  useEffect(() => {
    overlayRecorderEngine.ensureInitialized();
    const unsubRes = overlayRecorderEngine.subscribeResults((res) => {
      if (autoEnabledPrivacyForRecordRef.current) {
        autoEnabledPrivacyForRecordRef.current = false;
        if (privacyGuardRef.current.enabled) {
          void handleUpdatePrivacyGuard({ enabled: false });
        }
      }
      if (res.success) {
        const kindLabel = res.kind === 'clip' ? 'Clip' : 'Video';
        pushToast(
          'ok',
          t.overlayMedia.recSavedToast
            .replace('{kind}', kindLabel)
            .replace('{file}', res.fileName || '')
        );
      } else {
        pushToast(
          'err',
          t.overlayMedia.recErrorToast.replace('{error}', res.error || 'Unknown')
        );
      }
    });
    return () => {
      unsubRes();
    };
  }, [pushToast, t.overlayMedia.recErrorToast, t.overlayMedia.recSavedToast]);

  const handleExecuteRadialActionRef = useRef<(action: RadialActionId) => Promise<void>>(async () => {});

  // Listen for F2 screenshots, Ctrl+K quick search, and Alt+Q radial wheel hold/release
  useEffect(() => {
    const unsubSs = window.api.screenshots.onAdded((item: { fileName: string }) => {
      if (!item?.fileName) return;
      pushToast(
        'ok',
        t.overlayMedia.ssNewToast.replace('{file}', item.fileName),
        {
          label: t.overlayMedia.ssPreviewBtn,
          onClick: () => {
            setPendingPreviewScreenshot(item.fileName);
            handleOpenHubSubTab('hub-media', 'screenshots');
          },
        }
      );
    });
    const unsubRadial = window.api.overlay.onRadialState((st: { open: boolean; execute?: boolean }) => {
      setRadialOpen(Boolean(st.open));
    });
    const unsubRadialAction = window.api.overlay.onRadialAction((action: string) => {
      if (action) {
        void handleExecuteRadialActionRef.current(action as RadialActionId);
      }
    });
    return () => {
      unsubSs();
      unsubRadial();
      unsubRadialAction();
    };
  }, [handleOpenHubSubTab, pushToast, t.overlayMedia.ssNewToast, t.overlayMedia.ssPreviewBtn]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        setAppsDrawerOpen((v) => !v);
        return;
      }
      const kb = radialWheel.keybind;
      const matchesRadial =
        ev.key.toLowerCase() === (kb.key || 'Q').toLowerCase() &&
        Boolean(ev.altKey) === Boolean(kb.alt) &&
        Boolean(ev.ctrlKey) === Boolean(kb.ctrl) &&
        Boolean(ev.shiftKey) === Boolean(kb.shift);
      if (matchesRadial && !ev.repeat) {
        ev.preventDefault();
        setRadialOpen(true);
      }
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      if (!radialOpen) return;
      const kb = radialWheel.keybind;
      if (
        ev.key.toLowerCase() === (kb.key || 'Q').toLowerCase() ||
        (kb.alt && ev.key === 'Alt')
      ) {
        // Release closes without executing so accidental pointer drift never triggers an action
        setRadialOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [radialOpen, radialWheel.keybind]);

  const handleUpdateHudConfig = useCallback(
    async (partial: Partial<HudPinConfig>) => {
      const merged: HudPinConfig = {
        ...(status?.hudConfig ?? DEFAULT_HUD_PIN_CONFIG),
        ...partial,
      };
      setStatus((prev) => (prev ? { ...prev, hudConfig: merged } : prev));
      try {
        const updated = await window.api.overlay.setHudConfig(merged);
        setStatus(updated);
      } catch {
        pushToast('err', t.overlay.toastHudSaveFailed);
      }
    },
    [pushToast, status?.hudConfig, t.overlay.toastHudSaveFailed]
  );

  const handleSetScale = async (scale: number) => {
    try {
      localStorage.setItem(SCALE_STORAGE_KEY, String(scale));
    } catch {}
    try {
      const updated = await window.api.overlay.setScale(scale);
      setStatus(updated);
    } catch {}
  };

  const handleTogglePauseOnOpen = async () => {
    const nextValue = !(status?.pauseOnOpen ?? true);
    try {
      localStorage.setItem(PAUSE_STORAGE_KEY, String(nextValue));
    } catch {}
    try {
      const updated = await window.api.overlay.setPauseOnOpen(nextValue);
      setStatus(updated);
      pushToast(
        'ok',
        nextValue ? t.overlay.toastPauseEnabled : t.overlay.toastPauseDisabled
      );
    } catch {}
  };

  const handleLiveReload = async (target: 'shader' | 'resourcepack' | 'all') => {
    try {
      const res = await window.api.overlay.triggerAssetReload(target);
      pushToast(
        res.success ? 'ok' : 'warn',
        res.success
          ? t.overlay.toastLiveReloadSent.replace('{target}', target)
          : t.overlay.toastCompanionNotConnected
      );
    } catch {
      pushToast('warn', t.overlay.toastCompanionNotConnected);
    }
  };

  const handleRelaunchMinecraft = async () => {
    if (relaunching) return;
    relaunchingRef.current = true;
    setRelaunching(true);
    if (relaunchTimerRef.current !== null) {
      window.clearTimeout(relaunchTimerRef.current);
    }
    relaunchTimerRef.current = window.setTimeout(() => {
      relaunchTimerRef.current = null;
      if (relaunchingRef.current) {
        relaunchingRef.current = false;
        setRelaunching(false);
      }
    }, 22000);

    try {
      const res = await window.api.overlay.relaunchMinecraft();
      if (res.success) {
        pushToast('ok', t.overlay.toastRelaunchStarted);
      } else {
        pushToast('warn', t.overlay.toastBridgeNotConnected);
        relaunchingRef.current = false;
        setRelaunching(false);
        if (relaunchTimerRef.current !== null) {
          window.clearTimeout(relaunchTimerRef.current);
          relaunchTimerRef.current = null;
        }
      }
    } catch {
      relaunchingRef.current = false;
      setRelaunching(false);
      if (relaunchTimerRef.current !== null) {
        window.clearTimeout(relaunchTimerRef.current);
        relaunchTimerRef.current = null;
      }
    }
  };

  const handleCloseOverlay = () => {
    void window.api.overlay.close();
  };

  const isInWorld = status?.context.mode === 'in_world';
  const stagedCount = status?.stagedQueue.length ?? 0;
  const pauseOnOpen = status?.pauseOnOpen ?? true;
  const currentScale = status?.overlayScale ?? 1.0;
  const pendingRestartItems = (status?.recentHotswapResults ?? []).filter(
    (item) => item.success && item.requiresRestart
  );
  const pendingLockedCount = status?.pendingLockedOpsCount ?? 0;
  const needsRestart = pendingRestartItems.length > 0 || pendingLockedCount > 0;
  const activeKeybindLabel = formatKeybindLabel(status?.overlayKeybind);
  const hasAnyOpenPanel = Object.values(windows).some((w) => w.open);

  const handleExecuteRadialAction = useCallback(
    async (action: RadialActionId) => {
      setRadialOpen(false);
      switch (action) {
        case 'record-toggle': {
          if (flashbackModeActive) {
            const fbApi = window.api.flashback;
            if (!fbApi) {
              pushToast('err', t.overlayFlashback.toastBridgeError);
              return;
            }
            try {
              const res = await fbApi.getState();
              const st = res?.state ?? res;
              if (st?.mode === 'recording' || st?.mode === 'paused') {
                const act = await fbApi.action({ action: 'finish' });
                if (act?.success === false) {
                  pushToast('err', act.error || t.overlayFlashback.toastActionFailed);
                } else {
                  pushToast('ok', t.overlayFlashback.toastFinished);
                }
              } else if (st?.mode === 'in-replay') {
                const act = await fbApi.action({ action: 'replay-toggle-pause' });
                if (act?.success === false) {
                  pushToast('err', act.error || t.overlayFlashback.toastActionFailed);
                }
              } else if (st?.mode === 'exporting') {
                pushToast('warn', t.overlayFlashback.radialExportingWarn);
              } else if (!st?.inWorld) {
                pushToast('warn', t.overlayFlashback.notInWorldHint);
              } else {
                const act = await fbApi.action({ action: 'start' });
                if (act?.success === false) {
                  pushToast('err', act.error || t.overlayFlashback.toastActionFailed);
                } else {
                  pushToast('ok', t.overlayFlashback.toastStarted);
                }
              }
            } catch (err: any) {
              pushToast('err', err?.message || t.overlayFlashback.toastActionFailed);
            }
            return;
          }
          const recSt = overlayRecorderEngine.getState();
          const mediaCfg = await window.api.media.getSettings().catch(() => null);
          const recSettings = mediaCfg?.recorder;
          if (recSt.mode !== 'idle') {
            await overlayRecorderEngine.requestStop({
              format: recSettings?.format || 'webm',
              outputDir: recSettings?.outputDir,
              restoreFullscreenAfterRecord: recSettings?.restoreFullscreenAfterRecord ?? true,
            });
          } else {
            const srcRes = await window.api.media.getCaptureSources().catch(() => null);
            const firstSrc = srcRes?.sources?.[0]?.id;
            if (!firstSrc) {
              handleOpenHubSubTab('hub-media', 'recorder');
              return;
            }
            if (privacyGuardRef.current.autoOnRecord && !privacyGuardRef.current.enabled) {
              autoEnabledPrivacyForRecordRef.current = true;
              void handleUpdatePrivacyGuard({ enabled: true });
            }
            await overlayRecorderEngine
              .requestStartRecording({
                sourceId: firstSrc,
                fps: recSettings?.fps || 60,
                bitrateMbps: recSettings?.bitrateMbps || 12,
                format: recSettings?.format || 'webm',
                captureSystemAudio: recSettings?.captureSystemAudio ?? true,
                captureMic: recSettings?.captureMic ?? false,
                cleanCapture: recSettings?.cleanCapture ?? true,
                restoreFullscreenAfterRecord: recSettings?.restoreFullscreenAfterRecord ?? true,
                outputDir: recSettings?.outputDir,
              })
              .catch(() => handleOpenHubSubTab('hub-media', 'recorder'));
          }
          break;
        }
        case 'save-replay': {
          if (flashbackModeActive) {
            const fbApi = window.api.flashback;
            if (!fbApi) {
              handleOpenHubSubTab('hub-media', 'recorder');
              return;
            }
            try {
              const res = await fbApi.getState();
              const st = res?.state ?? res;
              if (st?.mode === 'recording' || st?.mode === 'paused') {
                const act = await fbApi.action({
                  action: 'add-marker',
                  colour: 0xef4444,
                  description: 'Quick Marker',
                });
                if (act?.success === false) {
                  pushToast('err', act.error || t.overlayFlashback.toastActionFailed);
                } else {
                  pushToast('ok', t.overlayFlashback.toastMarkerAdded);
                }
              } else {
                handleOpenHubSubTab('hub-media', 'recorder');
              }
            } catch {
              handleOpenHubSubTab('hub-media', 'recorder');
            }
            return;
          }
          const recSt = overlayRecorderEngine.getState();
          const mediaCfg = await window.api.media.getSettings().catch(() => null);
          const recSettings = mediaCfg?.recorder;
          if (recSt.mode === 'clipping') {
            await overlayRecorderEngine.requestStop({
              format: recSettings?.format || 'webm',
              outputDir: recSettings?.outputDir,
              restoreFullscreenAfterRecord: recSettings?.restoreFullscreenAfterRecord ?? true,
            });
            break;
          }
          if (recSt.mode === 'recording') {
            pushToast('warn', t.overlayMedia.recStatusRecording);
            break;
          }
          const srcRes = await window.api.media.getCaptureSources().catch(() => null);
          const firstSrc = srcRes?.sources?.[0]?.id;
          if (!firstSrc) {
            handleOpenHubSubTab('hub-media', 'recorder');
            return;
          }
          if (privacyGuardRef.current.autoOnRecord && !privacyGuardRef.current.enabled) {
            autoEnabledPrivacyForRecordRef.current = true;
            void handleUpdatePrivacyGuard({ enabled: true });
          }
          await overlayRecorderEngine
            .requestQuickClip({
              sourceId: firstSrc,
              fps: recSettings?.fps || 60,
              bitrateMbps: recSettings?.bitrateMbps || 12,
              format: recSettings?.format || 'webm',
              captureSystemAudio: recSettings?.captureSystemAudio ?? true,
              captureMic: recSettings?.captureMic ?? false,
              cleanCapture: recSettings?.cleanCapture ?? true,
              restoreFullscreenAfterRecord: recSettings?.restoreFullscreenAfterRecord ?? true,
              durationSec: recSettings?.replayDurationSec || 30,
              outputDir: recSettings?.outputDir,
            })
            .catch(() => handleOpenHubSubTab('hub-media', 'recorder'));
          break;
        }
        case 'screenshot':
          handleOpenHubSubTab('hub-media', 'screenshots');
          break;
        case 'privacy-toggle':
          void handleUpdatePrivacyGuard({ enabled: !privacyGuardRef.current.enabled });
          break;
        case 'perf-toggle':
          void handleUpdatePerformanceMode({
            mode: performanceModeRef.current.mode === 'on' ? 'off' : 'on',
          });
          break;
        case 'reload-shaders':
          void handleLiveReload('shader');
          break;
        case 'open-apps':
          setAppsDrawerOpen(true);
          break;
        case 'open-mods':
          focusPanel('mods');
          break;
        case 'open-media':
          handleOpenHubSubTab('hub-media', 'recorder');
          break;
        case 'mute-svc':
          void window.api.socialHub
            .svcAction({ action: 'toggle-mute' })
            .then((res: { success: boolean; error?: string }) => {
              if (res?.success) {
                pushToast('ok', t.overlaySocialHub.svcRadialMuteToast);
              } else {
                pushToast('warn', res?.error || t.overlaySocialHub.svcActionFailed);
              }
            })
            .catch(() => pushToast('err', t.overlaySocialHub.svcActionFailed));
          break;
      }
    },
    [
      flashbackModeActive,
      focusPanel,
      handleLiveReload,
      handleOpenHubSubTab,
      handleUpdatePerformanceMode,
      handleUpdatePrivacyGuard,
      pushToast,
      t.overlayFlashback.notInWorldHint,
      t.overlayFlashback.radialExportingWarn,
      t.overlayFlashback.toastActionFailed,
      t.overlayFlashback.toastBridgeError,
      t.overlayFlashback.toastFinished,
      t.overlayFlashback.toastMarkerAdded,
      t.overlayFlashback.toastStarted,
      t.overlayMedia.recStatusRecording,
      t.overlaySocialHub.svcActionFailed,
      t.overlaySocialHub.svcRadialMuteToast,
    ]
  );
  handleExecuteRadialActionRef.current = handleExecuteRadialAction;

  const allRailTabs: Array<{ id: PanelId; shortLabel: string; title: string; icon: React.ReactNode; badge?: number; group: 'mod-manager' | 'hub' | 'system' }> = [
    { id: 'mods', shortLabel: t.overlay.railMods, title: t.topbar.mods, icon: <Boxes className="w-4 h-4" />, group: 'mod-manager' },
    { id: 'explore', shortLabel: t.overlay.railExplore, title: t.topbar.explore, icon: <Compass className="w-4 h-4" />, group: 'mod-manager' },
    {
      id: 'live',
      shortLabel: t.overlay.railLive,
      title: t.overlay.panelLiveTitle,
      icon: <Radio className="w-4 h-4" />,
      badge: stagedCount + pendingRestartItems.length > 0 ? stagedCount + pendingRestartItems.length : undefined,
      group: 'mod-manager',
    },
    { id: 'hub-game', shortLabel: t.overlayHubs.railGame, title: t.overlayHubs.hubGameTitle, icon: <Gamepad2 className="w-4 h-4" />, group: 'hub' },
    { id: 'hub-world', shortLabel: t.overlayHubs.railWorld, title: t.overlayHubs.hubWorldTitle, icon: <Globe className="w-4 h-4" />, group: 'hub' },
    { id: 'hub-social', shortLabel: t.overlayHubs.railSocial, title: t.overlayHubs.hubSocialTitle, icon: <Headphones className="w-4 h-4" />, group: 'hub' },
    { id: 'hub-media', shortLabel: t.overlayHubs.railMedia, title: t.overlayHubs.hubMediaTitle, icon: <Film className="w-4 h-4" />, group: 'hub' },
    { id: 'hub-perf', shortLabel: t.overlayHubs.railPerf, title: t.overlayHubs.hubPerfTitle, icon: <Zap className="w-4 h-4" />, group: 'hub' },
    { id: 'hud', shortLabel: t.overlay.railHud, title: t.overlay.panelHudTitle, icon: <Gauge className="w-4 h-4" />, group: 'system' },
    { id: 'bisect', shortLabel: t.overlay.railDiag, title: t.topbar.diagnostics, icon: <Activity className="w-4 h-4" />, group: 'system' },
    { id: 'help', shortLabel: t.overlay.railHelp, title: t.topbar.help || 'Help', icon: <HelpCircle className="w-4 h-4" />, group: 'system' },
    { id: 'settings', shortLabel: t.overlay.railConfig, title: t.topbar.settings || 'Settings', icon: <Settings className="w-4 h-4" />, group: 'system' },
  ];

  const railTabs = allRailTabs.filter((tab) => {
    if (isHubPanelId(tab.id)) {
      return isHubVisibleInRail(tab.id, compatCapabilities, powerCompat.compat);
    }
    return true;
  });

  const panelMeta: Record<PanelId, { title: string; icon: React.ReactNode }> = useMemo(
    () => ({
      mods: { title: t.topbar.mods, icon: <Boxes className="w-3.5 h-3.5" /> },
      explore: { title: t.topbar.explore, icon: <Compass className="w-3.5 h-3.5" /> },
      live: { title: t.overlay.panelLiveTitle, icon: <Radio className="w-3.5 h-3.5" /> },
      bisect: { title: t.topbar.diagnostics, icon: <Activity className="w-3.5 h-3.5" /> },
      help: { title: t.topbar.help || 'Help', icon: <HelpCircle className="w-3.5 h-3.5" /> },
      settings: { title: t.topbar.settings || 'Settings', icon: <Settings className="w-3.5 h-3.5" /> },
      hud: { title: t.overlay.panelHudTitle, icon: <Gauge className="w-3.5 h-3.5" /> },
      'hub-media': { title: t.overlayHubs.hubMediaTitle, icon: <Film className="w-3.5 h-3.5" /> },
      'hub-game': { title: t.overlayHubs.hubGameTitle, icon: <Gamepad2 className="w-3.5 h-3.5" /> },
      'hub-social': { title: t.overlayHubs.hubSocialTitle, icon: <Headphones className="w-3.5 h-3.5" /> },
      'hub-world': { title: t.overlayHubs.hubWorldTitle, icon: <Globe className="w-3.5 h-3.5" /> },
      'hub-perf': { title: t.overlayHubs.hubPerfTitle, icon: <Zap className="w-3.5 h-3.5" /> },
      'popout-recorder': {
        title: flashbackModeActive ? t.overlayHubs.popoutFlashbackTitle : t.overlayHubs.popoutRecorderTitle,
        icon: flashbackModeActive ? <Film className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />,
      },
      'popout-screenshots': { title: t.overlayHubs.popoutScreenshotsTitle, icon: <Camera className="w-3.5 h-3.5" /> },
      'popout-stream-chat': { title: t.overlayHubs.popoutStreamChatTitle, icon: <MessageSquare className="w-3.5 h-3.5" /> },
      'popout-perf': { title: t.overlayHubs.popoutPerfTitle, icon: <Zap className="w-3.5 h-3.5" /> },
      'popout-litematica': { title: t.overlayHubs.popoutLitematicaTitle, icon: <Box className="w-3.5 h-3.5" /> },
    }),
    [flashbackModeActive, t.overlay.panelHudTitle, t.overlay.panelLiveTitle, t.overlayHubs, t.topbar.diagnostics, t.topbar.explore, t.topbar.help, t.topbar.mods, t.topbar.settings]
  );

  const panelSelectOptions = useMemo(
    () =>
      ALL_PANEL_IDS.map((id) => ({
        value: id,
        label: panelMeta[id].title,
      })),
    [panelMeta]
  );

  const selectedSnapTemplate = localizedSnapTemplates.find((tpl) => tpl.id === selectedSnapTab) ?? null;

  const activeLayoutLabel =
    layoutMode === 'freeform'
      ? t.overlay.snapFreeformLabel
      : layoutMode === 'custom-full'
      ? t.overlay.snapCustomFullTitle
      : localizedSnapTemplates.find((tpl) => tpl.id === layoutMode)?.name ?? 'Layouts';

  const handleToggleEnhancedHotSwap = async () => {
    const next = !(status?.enhancedHotSwapEnabled ?? true);
    try {
      const res = await window.api.overlay.setEnhancedHotSwap(next);
      if (res?.status) setStatus(res.status);
      pushToast('ok', next ? t.overlay.liveJbrAutoEnabledToast : t.overlay.liveJbrAutoDisabledToast);
    } catch {
      pushToast('err', t.overlay.toastJbrEngineError);
    }
  };

  const handleActivateJbrHotSwap = async () => {
    if (relaunching || status?.jbrRuntime?.downloading) return;
    try {
      const alreadyInstalled = Boolean(status?.jbrRuntime?.installed);
      if (alreadyInstalled) {
        await window.api.overlay.setEnhancedHotSwap(true);
        await handleRelaunchMinecraft();
        return;
      }

      pushToast(
        'ok',
        t.overlay.toastJbrDownloading
          .replace('{major}', String(status?.jbrRuntime?.major ?? 25))
          .replace('{size}', String(status?.jbrRuntime?.approxSizeMb ?? 96))
      );
      const res = await window.api.overlay.installJbr({
        mcVersion: status?.context.mcVersion,
        switchNow: true,
      });
      if (res.success) {
        if (res.relaunched) {
          relaunchingRef.current = true;
          setRelaunching(true);
          if (relaunchTimerRef.current !== null) {
            window.clearTimeout(relaunchTimerRef.current);
          }
          relaunchTimerRef.current = window.setTimeout(() => {
            relaunchingRef.current = false;
            setRelaunching(false);
            relaunchTimerRef.current = null;
          }, 22000);
          pushToast('ok', t.overlay.toastJbrSwitched);
        } else {
          pushToast('ok', t.overlay.toastJbrInstalled);
        }
      } else {
        pushToast('err', res.error || t.overlay.toastJbrFailed);
      }
    } catch (err: any) {
      pushToast('err', err?.message || t.overlay.toastJbrEngineError);
    }
  };

  const renderPanelContent = (id: PanelId) => {
    switch (id) {
      case 'mods':
      case 'explore':
      case 'bisect':
      case 'help':
      case 'settings':
        return (
          <StaticPanelView
            id={id}
            onGoToExplore={openExplorePanel}
            onOpenDiagnostics={openDiagnosticsPanel}
            onOpenSettings={openSettingsPanel}
            onStartTour={handleStartOverlayTour}
          />
        );
      case 'hub-media':
      case 'hub-game':
      case 'hub-social':
      case 'hub-world':
      case 'hub-perf':
        return (
          <HubPanelView
            hubId={id}
            activeSubTab={activeHubSubTabs[id]}
            onSelectSubTab={(subId) => setActiveHubSubTabs((prev) => ({ ...prev, [id]: subId }))}
            onPopout={(popoutId: PopoutPanelId) => focusPanel(popoutId)}
            onToast={pushToast}
            osrFpsState={osrFpsState}
            renderMode={renderMode}
            powerProfile={powerProfile}
            performanceMode={performanceMode}
            performanceModeActive={performanceModeActive}
            privacyGuard={privacyGuard}
            radialWheel={radialWheel}
            compatCapabilities={compatCapabilities}
            compatSettings={powerCompat.compat}
            litematicaDefaultMode={powerCompat.litematicaDefaultMode}
            world3dLyricsEnabled={powerCompat.world3dLyricsEnabled}
            smtcSyncMode={powerCompat.smtcSyncMode}
            powerCompatValue={powerCompat}
            hardwareReason={hardwareReason}
            initialPreviewScreenshot={pendingPreviewScreenshot}
            onClearInitialPreviewScreenshot={() => setPendingPreviewScreenshot(null)}
            onRecordingStateChange={handleRecordingStateChange}
            onSelectPowerProfile={(p) => void handleSelectPowerProfile(p)}
            onUpdatePowerCompatPatch={(patch) => void handleUpdatePowerCompatPatch(patch)}
            onUpdatePerformanceMode={handleUpdatePerformanceMode}
            onUpdatePrivacyGuard={handleUpdatePrivacyGuard}
            onUpdateRadialWheel={handleUpdateRadialWheel}
            onOpenExplore={() => focusPanel('explore')}
            onOpenCompatSettings={() => handleOpenHubSubTab('hub-perf', 'perf-mode')}
          />
        );
      case 'popout-recorder':
        return (
          <Suspense fallback={<PanelSuspenseFallback />}>
            {flashbackModeActive ? (
              <FlashbackPanel onToast={pushToast} />
            ) : (
              <RecorderPanel
                onToast={pushToast}
                onRecordingStateChange={handleRecordingStateChange}
              />
            )}
          </Suspense>
        );
      case 'popout-screenshots':
        return (
          <Suspense fallback={<PanelSuspenseFallback />}>
            <ScreenshotGalleryPanel
              onToast={pushToast}
              initialPreviewFile={pendingPreviewScreenshot}
              onClearInitialPreview={() => setPendingPreviewScreenshot(null)}
            />
          </Suspense>
        );
      case 'popout-perf':
        return (
          <Suspense fallback={<PanelSuspenseFallback />}>
            <PerfAndStreamPanel
              osrFpsState={osrFpsState}
              renderMode={renderMode}
              powerProfile={powerProfile}
              performanceMode={performanceMode}
              performanceModeActive={performanceModeActive}
              privacyGuard={privacyGuard}
              radialWheel={radialWheel}
              powerCompatValue={powerCompat}
              hardwareReason={hardwareReason}
              compatCapabilities={compatCapabilities}
              onSelectPowerProfile={(p) => void handleSelectPowerProfile(p)}
              onUpdatePowerCompatPatch={(patch) => void handleUpdatePowerCompatPatch(patch)}
              onUpdatePerformanceMode={handleUpdatePerformanceMode}
              onUpdatePrivacyGuard={handleUpdatePrivacyGuard}
              onUpdateRadialWheel={handleUpdateRadialWheel}
            />
          </Suspense>
        );
      case 'popout-stream-chat':
        return (
          <Suspense fallback={<PanelSuspenseFallback />}>
            <StreamChatPanel
              privacyGuard={privacyGuard}
              onEnableStreamerMode={() => void handleUpdatePrivacyGuard({ streamerMode: true })}
              onToast={pushToast}
            />
          </Suspense>
        );
      case 'popout-litematica':
        return (
          <Suspense fallback={<PanelSuspenseFallback />}>
            <LitematicaViewerPanel
              powerProfile={powerProfile}
              defaultMode={powerCompat.litematicaDefaultMode}
              onToast={pushToast}
            />
          </Suspense>
        );
      case 'live':
        return (
          <div className="h-full overflow-y-auto p-4 space-y-4">
            {(() => {
              const jbrActive = Boolean(status?.context.enhancedHotSwap);
              const autoEnabled = status?.enhancedHotSwapEnabled ?? true;
              return (
                <div
                  className={`p-3.5 rounded-xl border flex flex-col gap-2.5 ${
                    jbrActive
                      ? 'bg-emerald-950/30 border-emerald-500/40'
                      : autoEnabled
                      ? 'bg-obsidian-surface/70 border-sky-500/30'
                      : 'bg-obsidian-surface/70 border-obsidian-border'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xs font-bold text-nordic-text">
                          {t.overlay.liveJbrTitle}
                        </h2>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                            jbrActive
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : autoEnabled
                              ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                              : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
                          }`}
                        >
                          {jbrActive
                            ? t.overlay.liveJbrBadgeActive
                            : autoEnabled
                            ? t.overlay.liveJbrBadgeStandard
                            : t.overlay.liveJbrBadgeDisabled}
                        </span>
                      </div>
                      <p className="text-[11px] text-nordic-muted mt-0.5 leading-relaxed">
                        {jbrActive
                          ? t.overlay.liveJbrDescActive
                          : autoEnabled
                          ? t.overlay.liveJbrDescStandard
                          : t.overlay.liveJbrDescDisabled}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleEnhancedHotSwap()}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                          autoEnabled
                            ? 'bg-obsidian-card hover:bg-red-500/15 border-obsidian-border hover:border-red-500/40 text-nordic-text hover:text-red-300'
                            : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>
                          {autoEnabled ? t.overlay.liveJbrDisableBtn : t.overlay.liveJbrEnableAutoBtn}
                        </span>
                      </button>

                      {!jbrActive && (
                        <button
                          type="button"
                          disabled={relaunching || Boolean(status?.jbrRuntime?.downloading)}
                          onClick={handleActivateJbrHotSwap}
                          className="px-3 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-50 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {status?.jbrRuntime?.downloading
                              ? t.overlay.liveJbrDownloading.replace('{percent}', String(status.jbrRuntime.progressPercent))
                              : status?.jbrRuntime?.installed
                              ? t.overlay.liveJbrSwitchOnce
                              : t.overlay.liveJbrEnableBtn.replace('{major}', String(status?.jbrRuntime?.major ?? 25))}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {status?.jbrRuntime?.downloading && (
                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full bg-obsidian-bg overflow-hidden">
                        <div
                          className="h-full bg-emerald-primary transition-all duration-200"
                          style={{ width: `${status.jbrRuntime.progressPercent}%` }}
                        />
                      </div>
                      <div className="text-[10px] font-mono text-emerald-300">
                        {status.jbrRuntime.stage || t.overlay.liveJbrStageFallback}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="p-3.5 rounded-xl bg-obsidian-surface/70 border border-obsidian-border flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-[180px] flex-1">
                <h2 className="text-xs font-bold text-nordic-text">{t.overlay.liveAssetTitle}</h2>
                <p className="text-[11px] text-nordic-muted mt-0.5">
                  {t.overlay.liveAssetDesc}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleLiveReload('shader')}
                  className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-xs text-nordic-text flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  {t.overlay.liveAssetShaders}
                </button>
                <button
                  type="button"
                  onClick={() => handleLiveReload('resourcepack')}
                  className="px-2.5 py-1.5 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-xs text-nordic-text flex items-center gap-1 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                  {t.overlay.liveAssetPacks}
                </button>
                <button
                  type="button"
                  onClick={() => handleLiveReload('all')}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-semibold text-xs flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t.overlay.liveAssetAll}
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-obsidian-surface/70 border border-obsidian-border flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-[180px] flex-1">
                <h2 className="text-xs font-bold text-nordic-text">{t.overlay.liveRelaunchTitle}</h2>
                <p className="text-[11px] text-nordic-muted mt-0.5">
                  {t.overlay.liveRelaunchDesc}
                </p>
              </div>
              <button
                type="button"
                disabled={relaunching}
                onClick={handleRelaunchMinecraft}
                className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCw className={`w-3.5 h-3.5 ${relaunching ? 'animate-spin' : ''}`} />
                {relaunching ? t.overlay.liveRelaunchingBtn : t.overlay.liveRelaunchBtn}
              </button>
            </div>

            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-nordic-muted">
                {t.overlay.livePendingQueueTitle.replace('{count}', String(status?.pendingLockedOps?.length ?? 0))}
              </h3>
              {!status?.pendingLockedOps || status.pendingLockedOps.length === 0 ? (
                <div className="p-3 rounded-xl border border-dashed border-obsidian-border text-center text-xs text-nordic-muted">
                  {t.overlay.livePendingQueueEmpty}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {status.pendingLockedOps.map((op) => {
                    const isRemove = op.action === 'remove';
                    return (
                      <div
                        key={op.id}
                        className={`px-3 py-2 rounded-lg bg-obsidian-surface/70 border flex flex-wrap items-center justify-between gap-2 ${
                          isRemove ? 'border-red-500/35' : 'border-amber-500/35'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-nordic-text truncate">
                            {op.fileName}
                          </div>
                          <div
                            className={`text-[11px] ${
                              isRemove ? 'text-red-300/90' : 'text-amber-300/90'
                            }`}
                          >
                            {isRemove ? t.overlay.livePendingRemoveSub : t.overlay.livePendingDisableSub}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await window.api.overlay.cancelPendingOp(op.id);
                              pushToast('ok', t.overlay.toastPendingCancelled.replace('{file}', op.fileName));
                            } catch {}
                          }}
                          className="px-2 py-1 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[10px] font-mono text-nordic-muted hover:text-nordic-text cursor-pointer shrink-0"
                        >
                          {t.overlay.livePendingCancelBtn}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-nordic-muted">
                {t.overlay.liveStagedQueueTitle.replace('{count}', String(stagedCount))}
              </h3>
              {stagedCount === 0 ? (
                <div className="p-3.5 rounded-xl border border-dashed border-obsidian-border text-center text-xs text-nordic-muted">
                  {t.overlay.liveStagedQueueEmpty}
                </div>
              ) : (
                status?.stagedQueue.map((item) => (
                  <div
                    key={item.id}
                    className="px-3 py-2 rounded-lg bg-obsidian-surface/70 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-nordic-text truncate">{item.target}</div>
                      <div className="text-[11px] text-amber-300/90">
                        {item.action} • {item.reason}
                      </div>
                    </div>
                    <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-nordic-muted">
                {t.overlay.liveHistoryTitle.replace('{count}', String(status?.recentHotswapResults?.length ?? 0))}
              </h3>
              {!status?.recentHotswapResults || status.recentHotswapResults.length === 0 ? (
                <div className="p-3.5 rounded-xl border border-dashed border-obsidian-border text-center text-xs text-nordic-muted">
                  {t.overlay.liveHistoryEmpty}
                </div>
              ) : (
                status.recentHotswapResults.map((res) => (
                  <div
                    key={`${res.actionId}-${res.timestamp}`}
                    className={`px-3 py-2 rounded-lg bg-obsidian-surface/70 border flex flex-wrap items-center justify-between gap-2 ${
                      !res.success
                        ? 'border-red-500/35'
                        : res.requiresRestart
                        ? 'border-amber-500/35'
                        : 'border-emerald-500/35'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-nordic-text truncate">
                        {res.target || res.actionId}
                      </div>
                      <div className="text-[11px] text-nordic-muted mt-0.5">
                        {!res.success
                          ? res.error || t.overlay.liveHistoryUnknownErr
                          : res.requiresRestart
                          ? (() => {
                              const cleanedReason = (res.error || 'Early Mixin')
                                .replace(/^Butuh Relaunch\s*\((.*)\)$/i, '$1')
                                .trim();
                              const verb =
                                res.action === 'remove'
                                  ? t.overlay.liveHistoryVerbRemove
                                  : res.action === 'update'
                                  ? t.overlay.liveHistoryVerbUpdate
                                  : res.action === 'toggle'
                                  ? t.overlay.liveHistoryVerbToggle
                                  : t.overlay.liveHistoryVerbInstall;
                              return t.overlay.liveHistoryNeedsRelaunch
                                .replace('{verb}', verb)
                                .replace('{mods}', res.loadedModIds?.join(', ') || 'mod')
                                .replace('{reason}', cleanedReason);
                            })()
                          : formatHotswapLiveLabel(res, t.overlay)}
                      </div>
                    </div>
                    {res.success && res.requiresRestart ? (
                      <button
                        type="button"
                        disabled={relaunching}
                        onClick={handleRelaunchMinecraft}
                        title={t.overlay.liveHistoryRelaunchTooltip}
                        className="text-[10px] font-mono px-2.5 py-1 rounded shrink-0 bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/45 text-amber-200 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <RefreshCw className={`w-3 h-3 ${relaunching ? 'animate-spin' : ''}`} />
                        <span>{relaunching ? t.overlay.liveHistoryBadgeRelaunching : t.overlay.liveHistoryBadgeRelaunch}</span>
                      </button>
                    ) : (
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded shrink-0 ${
                          !res.success
                            ? 'bg-red-500/15 text-red-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {!res.success ? t.overlay.liveHistoryBadgeFailed : t.overlay.liveHistoryBadgeLive}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        );
      case 'hud': {
        const tel = liveTelemetry ?? status?.telemetry;
        const fpsVal = tel?.fps ?? 0;
        const fpsColor =
          fpsVal >= 60 ? 'text-emerald-400' : fpsVal >= 30 ? 'text-amber-300' : 'text-red-400';
        const memPct = Math.max(0, Math.min(100, tel?.memoryPercent ?? 0));
        const memBarColor =
          memPct >= 85 ? 'bg-red-400' : memPct >= 70 ? 'bg-amber-400' : 'bg-emerald-400';
        const telemetryInWorld = Boolean(tel?.inWorld);
        const isSingleplayer = tel?.pingMs === undefined || tel.pingMs < 0;
        const cornerOptions: Array<{ id: HudPinConfig['position']; label: string }> = [
          { id: 'top-left', label: t.overlay.hudCornerTopLeft },
          { id: 'top-right', label: t.overlay.hudCornerTopRight },
          { id: 'bottom-left', label: t.overlay.hudCornerBottomLeft },
          { id: 'bottom-right', label: t.overlay.hudCornerBottomRight },
        ];
        const metricToggles: Array<{ key: keyof HudPinConfig; label: string }> = [
          { key: 'showFps', label: t.overlay.hudMetricFps },
          { key: 'showCoords', label: t.overlay.hudMetricCoords },
          { key: 'showBiome', label: t.overlay.hudMetricBiome },
          { key: 'showMemory', label: t.overlay.hudMetricRam },
          { key: 'showClock', label: t.overlay.hudMetricClock },
          { key: 'showPing', label: t.overlay.hudMetricPing },
        ];

        return (
          <div className="h-full overflow-y-auto p-3.5 space-y-3">
            <div
              className={`p-3 rounded-xl border space-y-2.5 ${
                hudConfig.pinned
                  ? 'bg-emerald-950/25 border-emerald-500/40'
                  : 'bg-obsidian-surface/70 border-obsidian-border'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-nordic-text flex items-center gap-1.5">
                    {hudConfig.pinned ? (
                      <Pin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <PinOff className="w-3.5 h-3.5 text-nordic-muted shrink-0" />
                    )}
                    <span>{t.overlay.hudPinTitle}</span>
                  </div>
                  <p className="text-[10px] text-nordic-muted mt-0.5">
                    {t.overlay.hudPinDesc}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleUpdateHudConfig({ pinned: !hudConfig.pinned })}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 flex items-center gap-1 cursor-pointer transition-colors ${
                    hudConfig.pinned
                      ? 'bg-emerald-primary hover:bg-emerald-active text-black'
                      : 'bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text'
                  }`}
                >
                  <Pin className="w-3 h-3" />
                  <span>{hudConfig.pinned ? t.overlay.hudPinActiveBtn : t.overlay.hudPinOffBtn}</span>
                </button>
              </div>

              <div className="space-y-2 pt-1.5 border-t border-obsidian-border/60">
                <div className="space-y-1">
                  <div className="text-[10px] text-nordic-muted">{t.overlay.hudPosLabel}</div>
                  <div className="grid grid-cols-2 gap-1">
                    {cornerOptions.map((opt) => {
                      const active = hudConfig.position === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void handleUpdateHudConfig({ position: opt.id })}
                          className={`px-2 py-1 rounded text-[10px] font-medium border cursor-pointer transition-colors truncate ${
                            active
                              ? 'bg-emerald-primary/20 border-emerald-primary/60 text-emerald-300'
                              : 'bg-obsidian-bg/80 border-obsidian-border/70 text-nordic-muted hover:text-nordic-text'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-nordic-muted">
                    <span>{t.overlay.hudSizeLabel}</span>
                    <span className="text-[9px] text-nordic-faint truncate ml-2">
                      {hudConfig.compact ? t.overlay.hudModeCompactDesc : t.overlay.hudModeDetailDesc}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => void handleUpdateHudConfig({ compact: true })}
                      className={`px-2 py-1 rounded text-[10px] font-medium border cursor-pointer transition-colors ${
                        hudConfig.compact
                          ? 'bg-emerald-primary/20 border-emerald-primary/60 text-emerald-300'
                          : 'bg-obsidian-bg/80 border-obsidian-border/70 text-nordic-muted hover:text-nordic-text'
                      }`}
                    >
                      {t.overlay.hudModeCompact}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateHudConfig({ compact: false })}
                      className={`px-2 py-1 rounded text-[10px] font-medium border cursor-pointer transition-colors ${
                        !hudConfig.compact
                          ? 'bg-emerald-primary/20 border-emerald-primary/60 text-emerald-300'
                          : 'bg-obsidian-bg/80 border-obsidian-border/70 text-nordic-muted hover:text-nordic-text'
                      }`}
                    >
                      {t.overlay.hudModeDetail}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[10px] text-nordic-muted">{t.overlay.hudMetricsLabel}</div>
                <div className="flex flex-wrap gap-1">
                  {metricToggles.map((item) => {
                    const enabled = Boolean(hudConfig[item.key]);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => void handleUpdateHudConfig({ [item.key]: !enabled })}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border cursor-pointer transition-colors ${
                          enabled
                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                            : 'bg-obsidian-bg/70 border-obsidian-border/70 text-nordic-muted hover:text-nordic-text'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-obsidian-surface/70 border border-obsidian-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-nordic-muted flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-emerald-400" />
                  {t.overlay.hudTelemetryTitle}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300">
                  <Wifi className="w-3 h-3" />
                  {status?.connectedClients ? t.overlay.hudConnected : t.overlay.hudWaiting}
                </span>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(145px,100%),1fr))] gap-2 text-xs">
                <div className="p-2 rounded-lg bg-obsidian-bg/60 border border-obsidian-border/70 min-w-0">
                  <div className="text-[10px] text-nordic-muted truncate">{t.overlay.hudFpsLabel}</div>
                  <div className={`font-mono font-bold text-sm truncate ${fpsColor}`}>{fpsVal} FPS</div>
                </div>

                <div className="p-2 rounded-lg bg-obsidian-bg/60 border border-obsidian-border/70 space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-1 text-[10px] text-nordic-muted">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Cpu className="w-3 h-3 shrink-0" />
                      <span className="truncate">{t.overlay.hudRamLabel}</span>
                    </span>
                    <span className="font-mono text-nordic-text shrink-0">{memPct}%</span>
                  </div>
                  <div className="font-mono font-bold text-[11px] text-nordic-text truncate">
                    {tel?.memoryUsedMb ?? 0} / {tel?.memoryMaxMb ?? 0} MB
                  </div>
                  <div className="h-1 rounded-full bg-obsidian-surface overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${memBarColor}`}
                      style={{ width: `${memPct}%` }}
                    />
                  </div>
                </div>

                <div className="p-2 rounded-lg bg-obsidian-bg/60 border border-obsidian-border/70">
                  <div className="text-[10px] text-nordic-muted flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-emerald-400/80" />
                    {t.overlay.hudCoordsLabel}
                  </div>
                  <div className="font-mono font-semibold text-[11px] text-nordic-text mt-0.5 truncate">
                    {telemetryInWorld
                      ? privacyGuard.enabled && privacyGuard.censorCoords
                        ? t.overlayPerf.hiddenValue
                        : `${tel?.x ?? 0}, ${tel?.y ?? 0}, ${tel?.z ?? 0}${tel?.facing ? ` (${tel.facing})` : ''}`
                      : t.overlay.hudHomescreen}
                  </div>
                </div>

                <div className="p-2 rounded-lg bg-obsidian-bg/60 border border-obsidian-border/70">
                  <div className="text-[10px] text-nordic-muted flex items-center gap-1">
                    <Trees className="w-3 h-3 text-emerald-400/80" />
                    {t.overlay.hudBiomeLabel}
                  </div>
                  <div
                    className="font-mono font-semibold text-[11px] text-nordic-text mt-0.5 truncate"
                    title={
                      telemetryInWorld && !(privacyGuard.enabled && privacyGuard.censorCoords)
                        ? `${tel?.biome ?? '?'} • ${tel?.dimension ?? ''}`
                        : undefined
                    }
                  >
                    {telemetryInWorld
                      ? privacyGuard.enabled && privacyGuard.censorCoords
                        ? t.overlayPerf.hiddenValue
                        : `${tel?.biome || 'Unknown'}${tel?.dimension ? ` • ${tel.dimension}` : ''}`
                      : '—'}
                  </div>
                </div>

                <div className="p-2 rounded-lg bg-obsidian-bg/60 border border-obsidian-border/70">
                  <div className="text-[10px] text-nordic-muted flex items-center gap-1">
                    <Sun className="w-3 h-3 text-amber-300/80" />
                    {t.overlay.hudClockLabel}
                  </div>
                  <div className="font-mono font-semibold text-[11px] text-nordic-text mt-0.5">
                    {telemetryInWorld
                      ? t.overlay.hudDayValue
                          .replace('{time}', tel?.timeFormatted || '06:00')
                          .replace('{day}', String(tel?.day ?? 0))
                      : '—'}
                  </div>
                </div>

                <div className="p-2 rounded-lg bg-obsidian-bg/60 border border-obsidian-border/70">
                  <div className="text-[10px] text-nordic-muted">{t.overlay.hudNetEntityLabel}</div>
                  <div className="font-mono font-semibold text-[11px] text-nordic-text mt-0.5 truncate">
                    {telemetryInWorld
                      ? t.overlay.hudNetEntityValue
                          .replace('{net}', isSingleplayer ? 'SP' : `${tel?.pingMs ?? 0} ms`)
                          .replace('{count}', String(tel?.entityCount ?? 0))
                      : `${tel?.screenWidth ?? 1280}×${tel?.screenHeight ?? 720}`}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-nordic-muted pt-1 border-t border-obsidian-border/60">
                <span className="truncate min-w-0">
                  MC {status?.context.mcVersion || activeInstance?.gameVersion || '?'} •{' '}
                  {(status?.context.loader || activeInstance?.loader || 'fabric').toUpperCase()}
                </span>
                <span className="font-mono text-nordic-text shrink-0">
                  {tel?.screenWidth ?? 1280}×{tel?.screenHeight ?? 720}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-obsidian-surface/70 border border-obsidian-border space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-nordic-muted">
                {t.overlay.hudQuickActionsTitle}
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(130px,100%),1fr))] gap-2">
                <button
                  type="button"
                  onClick={() => handleLiveReload('shader')}
                  className="px-2.5 py-2 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-xs text-nordic-text flex items-center justify-center gap-1.5 text-center leading-tight cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{t.overlay.hudReloadShader}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLiveReload('resourcepack')}
                  className="px-2.5 py-2 rounded-lg bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-xs text-nordic-text flex items-center justify-center gap-1.5 text-center leading-tight cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{t.overlay.hudReloadPack}</span>
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-obsidian-surface/70 border border-obsidian-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-nordic-muted">
                  {t.overlay.hudQueueSummaryTitle}
                </span>
                <button
                  type="button"
                  onClick={() => focusPanel('live')}
                  className="text-[10px] text-emerald-400 hover:underline cursor-pointer"
                >
                  {t.overlay.hudOpenLiveBtn}
                </button>
              </div>
              {stagedCount > 0 && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-center justify-between">
                  <span>{t.overlay.hudStagedSummary.replace('{count}', String(stagedCount))}</span>
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                </div>
              )}
              {status?.recentHotswapResults && status.recentHotswapResults.length > 0 ? (
                <div className="space-y-1.5">
                  {status.recentHotswapResults.slice(0, 3).map((res) => (
                    <div
                      key={`${res.actionId}-${res.timestamp}`}
                      className="px-2.5 py-1.5 rounded-lg bg-obsidian-bg/80 border border-obsidian-border/70 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate text-nordic-text">{res.target || res.actionId}</span>
                      <span
                        className={`font-mono text-[9px] px-1.5 py-0.5 rounded shrink-0 ${
                          !res.success
                            ? 'bg-red-500/15 text-red-300'
                            : res.requiresRestart
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {!res.success
                          ? t.overlay.liveHistoryBadgeFailed
                          : res.requiresRestart
                          ? t.overlay.liveHistoryBadgeRelaunch
                          : t.overlay.liveHistoryBadgeLive}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-nordic-muted leading-relaxed">
                  {t.overlay.hudQueueHint}
                </p>
              )}

              <button
                type="button"
                disabled={relaunching}
                onClick={handleRelaunchMinecraft}
                className={`w-full py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                  needsRestart
                    ? 'bg-amber-500 hover:bg-amber-400 text-black'
                    : 'bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-text'
                }`}
              >
                <RotateCw className={`w-3.5 h-3.5 ${relaunching ? 'animate-spin' : ''}`} />
                <span>
                  {relaunching
                    ? t.overlay.hudRelaunchingFull
                    : needsRestart
                    ? t.overlay.hudApplyRelaunchBtn
                    : t.overlay.liveRelaunchBtn}
                </span>
              </button>
            </div>
          </div>
        );
      }
    }
  };

  const applyReducedFx = powerCompat.blurMode === 'reduced';
  const applyPerfClass =
    powerCompat.blurMode === 'auto' && performanceModeActive && performanceMode.reduceBlur;
  const activeRadialSlots = radialWheel.slots.filter((act) =>
    isRadialActionAvailable(act, compatCapabilities, powerCompat.compat)
  );

  return (
    <div
      data-theme={theme}
      className={`w-screen h-screen bg-black/35 text-nordic-text flex flex-col overflow-hidden ${
        applyReducedFx ? 'overlay-reduced-fx' : applyPerfClass ? 'overlay-perf-mode' : ''
      }`}
    >
      <header className="h-11 bg-obsidian-surface/40 border-b border-obsidian-border/80 backdrop-blur-md flex items-center justify-between px-3 gap-2 shrink-0 relative z-[5000] select-none">
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <img
            src="./favicon-32x32.png"
            alt="LoadModer"
            className="w-4 h-4 rounded-sm object-contain shrink-0"
          />
          <span className="font-bold tracking-tight text-nordic-text text-xs uppercase shrink-0">
            {t.overlay.appTitle}
          </span>

          {activeInstance && (
            <div
              className="hidden sm:flex items-center gap-1.5 px-2 py-0.5 rounded bg-obsidian-card/90 border border-obsidian-border text-[11px] text-nordic-muted max-w-[200px]"
              title={activeInstance.name}
            >
              <FolderGit2 className="w-3 h-3 text-emerald-primary shrink-0" />
              <span className="truncate font-mono">{activeInstance.name}</span>
            </div>
          )}

          <span
            data-tour="overlay-context-badge"
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${
              isInWorld
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${isInWorld ? 'bg-amber-400' : 'bg-emerald-400'}`}
            />
            {isInWorld ? t.overlay.statusInWorld : t.overlay.statusHomescreen}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {needsRestart && (
            <button
              type="button"
              disabled={relaunching}
              onClick={handleRelaunchMinecraft}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-black font-bold text-[11px] transition-colors cursor-pointer"
              title={t.overlay.relaunchTooltip}
            >
              <RotateCw className={`w-3 h-3 ${relaunching ? 'animate-spin' : ''}`} />
              <span>
                {relaunching
                  ? t.overlay.relaunchingShort
                  : (status?.pendingLockedOpsCount ?? 0) > 0
                  ? t.overlay.relaunchCountBtn.replace('{count}', String(status?.pendingLockedOpsCount))
                  : t.overlay.relaunchBtn}
              </span>
            </button>
          )}

          <div
            data-tour="overlay-scale"
            className="hidden md:flex items-center bg-obsidian-card/90 border border-obsidian-border rounded p-0.5 text-[10px] font-mono"
            title={t.overlay.scaleTooltip}
          >
            {SCALE_PRESETS.map((preset) => {
              const active = Math.abs(currentScale - preset) < 0.03;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSetScale(preset)}
                  className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                    active
                      ? 'bg-emerald-primary text-black font-bold'
                      : 'text-nordic-muted hover:text-nordic-text'
                  }`}
                >
                  {Math.round(preset * 100)}%
                </button>
              );
            })}
          </div>

          <div ref={snapMenuRef} className="relative">
            <button
              data-tour="overlay-snap-btn"
              type="button"
              onClick={() => {
                setSelectedSnapTab(layoutMode);
                setSnapOpen((v) => !v);
              }}
              className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer transition-colors ${
                snapOpen
                  ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300'
                  : 'bg-obsidian-card/90 hover:bg-obsidian-hover border-obsidian-border text-nordic-text'
              }`}
              title={t.overlay.snapTooltip}
            >
              <LayoutGrid className="w-3 h-3 text-emerald-400" />
              <span className="hidden lg:inline max-w-[110px] truncate">{activeLayoutLabel}</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${snapOpen ? 'rotate-180' : ''}`} />
            </button>

            {snapOpen &&
              typeof document !== 'undefined' &&
              createPortal(
                <div data-theme={theme}>
                  <div
                    onMouseDown={() => setSnapOpen(false)}
                    className="fixed inset-0 top-11 bg-black/50 backdrop-blur-[1px] z-[5050]"
                  />
                  <div
                    ref={snapPopoverRef}
                    style={{
                      position: 'fixed',
                      top: `${snapPopoverStyle.top}px`,
                      left: `${snapPopoverStyle.left}px`,
                      width: `${snapPopoverStyle.width}px`,
                    }}
                    className="max-h-[calc(100vh-64px)] overflow-y-auto rounded-xl bg-[#070B09] border-2 border-emerald-primary/65 shadow-[0_24px_64px_rgba(0,0,0,0.95)] ring-1 ring-white/10 p-3.5 space-y-3 z-[5100] text-nordic-text select-none"
                  >
                  <div className="flex items-center justify-between border-b border-emerald-primary/25 pb-2.5">
                    <div>
                      <div className="text-xs font-bold text-white">{t.overlay.snapHeaderTitle}</div>
                      <div className="text-[10px] text-nordic-muted">
                        {t.overlay.snapHeaderDesc}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetLayout}
                      className="px-2 py-1 rounded bg-[#101A15] hover:bg-[#17261E] border border-emerald-primary/35 text-[10px] text-emerald-300 font-semibold cursor-pointer"
                    >
                      {t.overlay.snapResetDefault}
                    </button>
                  </div>

                  <div className="grid grid-cols-[repeat(auto-fit,minmax(108px,1fr))] gap-2">
                    <button
                      type="button"
                      onClick={handleSelectFreeform}
                      className={`p-2 rounded-lg border text-left transition-colors cursor-pointer space-y-1.5 ${
                        selectedSnapTab === 'freeform'
                          ? 'border-emerald-primary bg-emerald-950/60 ring-1 ring-emerald-primary/40'
                          : 'border-white/15 bg-[#0E1612] hover:border-emerald-primary/55'
                      }`}
                    >
                      <SnapThumb mode="freeform" />
                      <div className="text-[10px] font-bold text-white leading-tight">{t.overlay.snapFreeformTitle}</div>
                      <div className="text-[9px] text-nordic-muted leading-tight">{t.overlay.snapFreeformSub}</div>
                    </button>

                    {localizedSnapTemplates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setSelectedSnapTab(tpl.id)}
                        className={`p-2 rounded-lg border text-left transition-colors cursor-pointer space-y-1.5 ${
                          selectedSnapTab === tpl.id
                            ? 'border-emerald-primary bg-emerald-950/60 ring-1 ring-emerald-primary/40'
                            : 'border-white/15 bg-[#0E1612] hover:border-emerald-primary/55'
                        }`}
                      >
                        <SnapThumb mode={tpl.id} />
                        <div className="text-[10px] font-bold text-white leading-tight truncate">
                          {tpl.name}
                        </div>
                        <div className="text-[9px] text-nordic-muted leading-tight truncate">
                          {tpl.shortDesc}
                        </div>
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() => setSelectedSnapTab('custom-full')}
                      className={`p-2 rounded-lg border text-left transition-colors cursor-pointer space-y-1.5 ${
                        selectedSnapTab === 'custom-full'
                          ? 'border-emerald-primary bg-emerald-950/60 ring-1 ring-emerald-primary/40'
                          : 'border-white/15 bg-[#0E1612] hover:border-emerald-primary/55'
                      }`}
                    >
                      <SnapThumb mode="custom-full" />
                      <div className="text-[10px] font-bold text-white leading-tight">{t.overlay.snapCustomFullTitle}</div>
                      <div className="text-[9px] text-nordic-muted leading-tight">
                        {customFullPreset
                          ? t.overlay.snapCustomFullSubSaved.replace('{count}', String(customFullPreset.panels.length))
                          : t.overlay.snapCustomFullSubEmpty}
                      </div>
                    </button>
                  </div>

                  {selectedSnapTemplate && (
                    <div className="p-2.5 rounded-lg bg-[#0D1511] border border-white/15 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white">
                          {t.overlay.snapSlotTitle.replace('{name}', selectedSnapTemplate.name)}
                        </span>
                        <span className="text-[10px] font-mono text-emerald-300">
                          {t.overlay.snapSlotCount.replace('{count}', String(selectedSnapTemplate.slotCount))}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {Array.from({ length: selectedSnapTemplate.slotCount }).map((_, idx) => {
                          const slotVal =
                            snapSlotConfig[selectedSnapTemplate.id]?.[idx] ??
                            selectedSnapTemplate.defaultSlots[idx];
                          return (
                            <div key={idx} className="flex items-center gap-2">
                              <span className="w-12 text-[10px] font-mono text-nordic-muted shrink-0">
                                {t.overlay.snapSlotLabel.replace('{num}', String(idx + 1))}
                              </span>
                              <div className="flex-1 min-w-0">
                                <CustomSelect
                                  value={slotVal}
                                  options={panelSelectOptions}
                                  onChange={(val) =>
                                    handleUpdateSlotPanel(selectedSnapTemplate.id, idx, val as PanelId)
                                  }
                                  className="w-full"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleApplySnapTemplate(selectedSnapTemplate.id)}
                        className="w-full mt-1 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-xs cursor-pointer transition-colors"
                      >
                        {t.overlay.snapApplyTemplate}
                      </button>
                    </div>
                  )}

                  {selectedSnapTab === 'custom-full' && (
                    <div className="p-2.5 rounded-lg bg-[#0D1511] border border-white/15 space-y-2">
                      <div className="text-[11px] font-bold text-white">
                        {t.overlay.snapCustomFullHeading}
                      </div>
                      <p className="text-[10px] text-nordic-muted leading-relaxed">
                        {t.overlay.snapCustomFullDesc}
                      </p>
                      {customFullPreset && (
                        <div className="px-2 py-1.5 rounded bg-obsidian-bg border border-emerald-primary/30 text-[10px] text-emerald-300 font-mono truncate">
                          {t.overlay.snapCustomFullSavedList.replace(
                            '{list}',
                            customFullPreset.panels.map((p) => p.id.toUpperCase()).join(', ')
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={handleSaveCustomFull}
                          className="py-1.5 px-2 rounded-lg bg-[#14201A] hover:bg-[#1C2D24] border border-white/15 text-white font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Save className="w-3 h-3 text-emerald-400" />
                          {t.overlay.snapSaveCurrent}
                        </button>
                        <button
                          type="button"
                          disabled={!customFullPreset}
                          onClick={handleApplyCustomFull}
                          className="py-1.5 px-2 rounded-lg bg-emerald-primary hover:bg-emerald-active disabled:opacity-45 text-black font-bold text-[11px] cursor-pointer"
                        >
                          {t.overlay.snapApplyCustom}
                        </button>
                      </div>
                    </div>
                  )}

                  {selectedSnapTab === 'freeform' && (
                    <div className="p-2.5 rounded-lg bg-[#0D1511] border border-white/15 text-[10px] text-nordic-muted leading-relaxed">
                      {t.overlay.snapFreeformInfoPrefix}{' '}
                      <strong className="text-white">{t.overlay.snapFreeformInfoBold}</strong>{' '}
                      {t.overlay.snapFreeformInfoBody}
                    </div>
                  )}
                  </div>
                </div>,
                document.body
              )}
          </div>

          <button
            type="button"
            onClick={() => void handleUpdatePrivacyGuard({ enabled: !privacyGuard.enabled })}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
              privacyGuard.enabled
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                : 'bg-obsidian-card/90 border-obsidian-border text-nordic-muted hover:text-nordic-text'
            }`}
            title={t.overlayPerf.privacyMasterLabel}
          >
            <ShieldAlert className="w-3 h-3" />
            <span className="hidden xl:inline">Privacy</span>
          </button>

          <button
            data-tour="overlay-autopause"
            type="button"
            onClick={handleTogglePauseOnOpen}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
              pauseOnOpen
                ? 'bg-emerald-tint border-emerald-primary/35 text-emerald-300'
                : 'bg-obsidian-card/90 border-obsidian-border text-nordic-muted hover:text-nordic-text'
            }`}
            title={t.overlay.autoPauseTooltip}
          >
            {pauseOnOpen ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span className="hidden lg:inline">{t.overlay.autoPauseLabel}</span>
          </button>

          <button
            type="button"
            onClick={toggleLanguage}
            className="flex items-center gap-1 px-2 py-1 rounded bg-obsidian-card/90 border border-obsidian-border text-[11px] text-nordic-muted hover:text-nordic-text cursor-pointer"
            title={t.topbar.langTooltip}
          >
            <Languages className="w-3 h-3 text-emerald-primary" />
            <span className="font-mono font-semibold uppercase">{language}</span>
          </button>

          <button
            data-tour="overlay-close-btn"
            type="button"
            onClick={handleCloseOverlay}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-obsidian-card/90 hover:bg-status-danger hover:text-white border border-obsidian-border text-[11px] text-nordic-text font-semibold transition-colors cursor-pointer"
            title={t.overlay.closeOverlayTooltip.replace('{keybind}', activeKeybindLabel)}
          >
            <span>Exit</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <aside
          data-tour="overlay-rail"
          className="w-16 bg-obsidian-surface/40 border-r border-obsidian-border/80 backdrop-blur-md flex flex-col items-center py-2.5 gap-1.5 shrink-0 relative z-20 select-none overflow-y-auto no-scrollbar"
        >
          <button
            data-tour="overlay-apps-btn"
            type="button"
            onClick={() => setAppsDrawerOpen(true)}
            title={`${t.overlayHubs.appsTitle} (Ctrl+K)`}
            className="w-12 py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 transition-colors cursor-pointer shrink-0"
          >
            <Grid className="w-4 h-4" />
            <span className="text-[9px] font-bold leading-none">{t.overlayHubs.railApps}</span>
          </button>

          <div className="w-8 h-px bg-obsidian-border/80 my-0.5 shrink-0" />

          {railTabs.map((tab, idx) => {
            const prevGroup = idx > 0 ? railTabs[idx - 1].group : tab.group;
            const showGroupDivider = idx > 0 && prevGroup !== tab.group;
            const winState = windows[tab.id];
            const isOpen = winState?.open;
            const isTopFocused = isOpen && focusedPanel === tab.id;
            return (
              <React.Fragment key={tab.id}>
                {showGroupDivider && (
                  <div className="w-8 h-px bg-obsidian-border/80 my-0.5 shrink-0" />
                )}
                <button
                  data-tour={`overlay-rail-${tab.id}`}
                  type="button"
                  title={t.overlay.railBtnTooltip.replace('{title}', tab.title)}
                  onClick={() => toggleRailPanel(tab.id)}
                  className={`relative w-12 py-2 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 ${
                    isTopFocused
                      ? 'bg-emerald-tint text-emerald-active border border-emerald-primary/50 shadow-sm'
                      : isOpen
                      ? 'bg-obsidian-card/90 text-nordic-text border border-emerald-primary/25'
                      : 'text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover/90 border border-transparent'
                  }`}
                >
                  {tab.icon}
                  <span className="text-[10px] font-medium leading-none">{tab.shortLabel}</span>
                  {isOpen && (
                    <span className="absolute left-0.5 top-1/2 -translate-y-1/2 w-1 h-4 rounded-full bg-emerald-400" />
                  )}
                  {tab.badge !== undefined && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-black text-[9px] font-bold flex items-center justify-center">
                      {tab.badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </aside>

        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <div
            data-tour="overlay-workspace"
            className="flex-1 min-w-0 min-h-0 p-3 pb-1 flex flex-col relative z-10 isolate overflow-hidden"
          >
            <div ref={workspaceRef} className="relative flex-1 min-w-0 min-h-0">
              {ALL_PANEL_IDS.map((id) => {
                const win = windows[id];
                if (!win.open) return null;
                return (
                  <OverlayWindowFrame
                    key={id}
                    id={id}
                    title={panelMeta[id].title}
                    icon={panelMeta[id].icon}
                    x={win.x}
                    y={win.y}
                    width={win.width}
                    height={win.height}
                    minWidth={constraints.minWidth}
                    minHeight={constraints.minHeight}
                    zIndex={win.zIndex}
                    maximized={win.maximized}
                    isFocused={focusedPanel === id}
                    boundsRef={workspaceRef}
                    onFocus={() => focusPanel(id)}
                    onMove={(nx, ny) => movePanel(id, nx, ny)}
                    onResizeBounds={(nx, ny, nw, nh) => resizePanelBounds(id, nx, ny, nw, nh)}
                    onToggleMaximize={() => toggleMaximizePanel(id)}
                    onClose={() => closePanel(id)}
                    onResizeCursorChange={setResizeCursor}
                  >
                    <PanelErrorBoundary resetKey={id}>
                      {renderPanelContent(id)}
                    </PanelErrorBoundary>
                  </OverlayWindowFrame>
                );
              })}
            </div>
          </div>

          <div
            data-tour="overlay-bottom-dock"
            className="h-10 px-3 shrink-0 flex items-center justify-between gap-3 relative z-[4500] select-none"
          >
            <div className="min-w-0 flex items-center gap-2">
              {!hasAnyOpenPanel ? (
                <div className="px-3 py-1 rounded-lg bg-obsidian-surface/90 border border-obsidian-border backdrop-blur-md text-[11px] text-nordic-muted truncate">
                  {t.overlay.bottomEmptyHintPrefix}{' '}
                  <strong className="text-nordic-text">{t.overlay.bottomEmptyHintAction}</strong>{' '}
                  {t.overlay.bottomEmptyHintSuffix}
                </div>
              ) : (
                <span className="text-[10px] font-mono text-nordic-muted/85 truncate">
                  {t.overlay.bottomShortcutHint.replace('{keybind}', activeKeybindLabel)}
                </span>
              )}
            </div>

            <div className="shrink-0 flex items-center gap-2">
              <DownloadCenter mode="docked" />
            </div>
          </div>
        </div>
      </div>

      {toasts.length > 0 && (
        <div className="fixed right-4 bottom-12 z-[9000] flex flex-col gap-2 max-w-sm pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto px-3.5 py-2.5 rounded-xl border shadow-2xl backdrop-blur-md text-xs flex items-start justify-between gap-2.5 ${
                toast.tone === 'ok'
                  ? 'bg-obsidian-surface/95 border-emerald-500/50 text-emerald-200'
                  : toast.tone === 'warn'
                  ? 'bg-obsidian-surface/95 border-amber-500/50 text-amber-200'
                  : 'bg-obsidian-surface/95 border-red-500/50 text-red-200'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {toast.tone === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : toast.tone === 'warn' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="leading-snug break-words block">{toast.text}</span>
                  {toast.actionLabel && toast.onAction && (
                    <button
                      type="button"
                      onClick={() => {
                        toast.onAction?.();
                        dismissToast(toast.id);
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-primary hover:bg-emerald-active text-black font-bold text-[10px] cursor-pointer"
                    >
                      {toast.actionLabel}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-current opacity-65 hover:opacity-100 cursor-pointer shrink-0 mt-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {resizeCursor && <ResizeCursorBadge cursor={resizeCursor} />}

      {appsDrawerOpen && (
        <Suspense fallback={null}>
          <AppsDrawerModal
            isOpen={appsDrawerOpen}
            onClose={() => setAppsDrawerOpen(false)}
            onOpenPanel={(panelId) => focusPanel(panelId)}
            onOpenHubSubTab={handleOpenHubSubTab}
            compatCapabilities={compatCapabilities}
            compatSettings={powerCompat.compat}
            onTriggerQuickAction={(act) => {
              if (act === 'privacy-toggle') void handleUpdatePrivacyGuard({ enabled: !privacyGuard.enabled });
              else if (act === 'perf-toggle')
                void handleUpdatePerformanceMode({ mode: performanceMode.mode === 'on' ? 'off' : 'on' });
              else if (act === 'reload-shaders') void handleLiveReload('shader');
              else if (act === 'radial-open') setRadialOpen(true);
            }}
          />
        </Suspense>
      )}

      {radialOpen && (
        <Suspense fallback={null}>
          <RadialQuickWheel
            isOpen={radialOpen}
            slots={activeRadialSlots.length > 0 ? activeRadialSlots : radialWheel.slots}
            keybindLabel={formatKeybindLabel(radialWheel.keybind)}
            flashbackActive={flashbackModeActive}
            onExecute={(act) => {
              if (!isRadialActionAvailable(act, compatCapabilities, powerCompat.compat)) return;
              void handleExecuteRadialAction(act);
            }}
            onCancel={() => setRadialOpen(false)}
          />
        </Suspense>
      )}

      {isOverlayOnboardingOpen && (
        <Suspense fallback={null}>
          <OverlayOnboardingModal
            isOpen={isOverlayOnboardingOpen}
            onClose={() => setIsOverlayOnboardingOpen(false)}
            onStartTour={() => setIsOverlayTourOpen(true)}
          />
        </Suspense>
      )}

      {isOverlayTourOpen && (
        <Suspense fallback={null}>
          <TourOverlay
            isOpen={isOverlayTourOpen}
            page={OVERLAY_TOUR_PAGE_KEY}
            steps={overlayTourSteps}
            onClose={() => setIsOverlayTourOpen(false)}
            onStepChange={handleOverlayTourStepChange}
          />
        </Suspense>
      )}
    </div>
  );
};
