import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';
import { GLOBAL_CONFIG_DIR } from '../../constants.js';
import type {
  ChatHistoryConfig,
  CompatModuleKey,
  CompatOverrideState,
  CompatSettingsConfig,
  LitematicaDefaultMode,
  MusicHudConfig,
  MusicHudMaxWidth,
  MusicHudPosition,
  MusicHudStyle,
  MusicHudWorld3dMode,
  MusicSettingsConfig,
  OverlayBlurMode,
  OverlayIdleUnloadSec,
  OverlayRenderModePreference,
  PerformanceModeConfig,
  PowerProfileId,
  PrivacyGuardConfig,
  RadialActionId,
  RadialWheelConfig,
  SmtcSyncMode,
  VoiceHudConfig,
  WaypointHudConfig,
} from '../overlay/protocol.js';
import {
  getPowerProfilePreset,
  type HardwareProfileReport,
} from './hardwareProfile.js';

export type {
  ChatHistoryConfig,
  CompatModuleKey,
  CompatOverrideState,
  CompatSettingsConfig,
  LitematicaDefaultMode,
  MusicHudConfig,
  MusicSettingsConfig,
  OverlayBlurMode,
  OverlayIdleUnloadSec,
  OverlayRenderModePreference,
  PerformanceModeConfig,
  PowerProfileId,
  PrivacyGuardConfig,
  RadialActionId,
  RadialWheelConfig,
  SmtcSyncMode,
  VoiceHudConfig,
  WaypointHudConfig,
};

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

export const DEFAULT_PRIVACY_GUARD_CONFIG: PrivacyGuardConfig = {
  enabled: false,
  streamerMode: false,
  autoOnRecord: false,
  censorServerIp: true,
  censorCoords: true,
  censorWorldName: true,
  censorChatAndPlayers: false,
};

export const DEFAULT_PERFORMANCE_MODE_CONFIG: PerformanceModeConfig = {
  mode: 'off',
  autoFpsThreshold: 45,
  reduceBlur: true,
  osrScaleFactor: 0.75,
  maxOsrDpr: 1.0,
};

export const DEFAULT_RADIAL_SLOTS: RadialActionId[] = [
  'record-toggle',
  'save-replay',
  'screenshot',
  'privacy-toggle',
  'mute-svc',
  'perf-toggle',
  'reload-shaders',
  'open-apps',
];

export const DEFAULT_RADIAL_WHEEL_CONFIG: RadialWheelConfig = {
  keybind: { key: 'Q', shift: false, ctrl: false, alt: true },
  slots: [...DEFAULT_RADIAL_SLOTS],
};

export interface RecorderSettingsConfig {
  fps: 30 | 60;
  bitrateMbps: number;
  format: 'webm' | 'mp4';
  captureSystemAudio: boolean;
  captureMic: boolean;
  outputDir: string;
  replayDurationSec: 15 | 30 | 60 | 120;
  cleanCapture: boolean;
  restoreFullscreenAfterRecord: boolean;
}

export const DEFAULT_RECORDER_SETTINGS: RecorderSettingsConfig = {
  fps: 60,
  bitrateMbps: 12,
  format: 'webm',
  captureSystemAudio: true,
  captureMic: false,
  outputDir: '',
  replayDurationSec: 30,
  cleanCapture: true,
  restoreFullscreenAfterRecord: true,
};

export interface ObsConnectionSettings {
  host: string;
  port: number;
  password: string;
  autoConnect: boolean;
}

export const DEFAULT_OBS_SETTINGS: ObsConnectionSettings = {
  host: '127.0.0.1',
  port: 4455,
  password: '',
  autoConnect: false,
};

export interface StreamChatSettings {
  twitchChannel: string;
  youtubeVideoId: string;
  pinned: boolean;
  position: HudCornerPosition;
  compact: boolean;
  maxMessages: number;
}

export const DEFAULT_STREAM_CHAT_SETTINGS: StreamChatSettings = {
  twitchChannel: '',
  youtubeVideoId: '',
  pinned: false,
  position: 'bottom-right',
  compact: true,
  maxMessages: 6,
};

export const DEFAULT_VOICE_HUD_CONFIG: VoiceHudConfig = {
  pinned: false,
  position: 'bottom-left',
  compact: true,
  showGroup: true,
  showSpeakers: true,
};

export const DEFAULT_MUSIC_HUD_CONFIG: MusicHudConfig = {
  pinned: false,
  position: 'bottom-center',
  compact: true,
  showLyrics: true,
  style: 'floating',
  world3dMode: 'camera',
  scale: 1.0,
  maxWidth: 'auto',
};

export const DEFAULT_MUSIC_SETTINGS: MusicSettingsConfig = {
  folders: [],
  volume: 0.7,
  shuffle: false,
  repeatMode: 'all',
  autoMuteGameMusic: true,
  sourceMode: 'local',
};

export const DEFAULT_WAYPOINT_HUD_CONFIG: WaypointHudConfig = {
  pinned: false,
  position: 'top-right',
  compact: true,
  autoDeathPin: true,
  activeWaypointId: '',
};

export const DEFAULT_CHAT_HISTORY_CONFIG: ChatHistoryConfig = {
  mentionAlertEnabled: true,
  mentionKeywords: [],
};

export const DEFAULT_COMPAT_SETTINGS: CompatSettingsConfig = {
  autoDisableMissingCompat: true,
  showInactiveCompatModules: false,
  moduleOverrides: {},
};

export interface DesktopSettings {
  language: 'en' | 'id';
  overlayEnabled: boolean;
  minimizeToTray: boolean;
  hibernateOnPlay: boolean;
  preferNativeOverlay: boolean;
  overlayRenderMode: OverlayRenderModePreference;
  overlayIdleUnloadSec: OverlayIdleUnloadSec;
  blurMode: OverlayBlurMode;
  litematicaDefaultMode: LitematicaDefaultMode;
  world3dLyricsEnabled: boolean;
  smtcSyncMode: SmtcSyncMode;
  screenshotWatcherEnabled: boolean;
  compat: CompatSettingsConfig;
  powerProfile: PowerProfileId;
  powerProfileSource: 'auto' | 'manual';
  overlayKeybind: OverlayKeybind;
  hudConfig: HudPinConfig;
  enhancedHotSwapRuntime: boolean;
  companionOnboardingDismissedVersion?: string;
  privacyGuard: PrivacyGuardConfig;
  performanceMode: PerformanceModeConfig;
  radialWheel: RadialWheelConfig;
  recorder: RecorderSettingsConfig;
  obs: ObsConnectionSettings;
  streamChat: StreamChatSettings;
  voiceHud: VoiceHudConfig;
  musicHud: MusicHudConfig;
  waypointHud: WaypointHudConfig;
  chatHistory: ChatHistoryConfig;
  music: MusicSettingsConfig;
}

export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  language: 'en',
  overlayEnabled: true,
  minimizeToTray: true,
  hibernateOnPlay: true,
  preferNativeOverlay: true,
  overlayRenderMode: 'auto',
  overlayIdleUnloadSec: 60,
  blurMode: 'auto',
  litematicaDefaultMode: '2d',
  world3dLyricsEnabled: false,
  smtcSyncMode: 'persistent',
  screenshotWatcherEnabled: true,
  compat: {
    ...DEFAULT_COMPAT_SETTINGS,
    moduleOverrides: {},
  },
  powerProfile: 'balanced',
  powerProfileSource: 'auto',
  overlayKeybind: { ...DEFAULT_OVERLAY_KEYBIND },
  hudConfig: { ...DEFAULT_HUD_PIN_CONFIG },
  enhancedHotSwapRuntime: true,
  privacyGuard: { ...DEFAULT_PRIVACY_GUARD_CONFIG },
  performanceMode: { ...DEFAULT_PERFORMANCE_MODE_CONFIG },
  radialWheel: {
    keybind: { ...DEFAULT_RADIAL_WHEEL_CONFIG.keybind },
    slots: [...DEFAULT_RADIAL_SLOTS],
  },
  recorder: { ...DEFAULT_RECORDER_SETTINGS },
  obs: { ...DEFAULT_OBS_SETTINGS },
  streamChat: { ...DEFAULT_STREAM_CHAT_SETTINGS },
  voiceHud: { ...DEFAULT_VOICE_HUD_CONFIG },
  musicHud: { ...DEFAULT_MUSIC_HUD_CONFIG },
  waypointHud: { ...DEFAULT_WAYPOINT_HUD_CONFIG },
  chatHistory: { ...DEFAULT_CHAT_HISTORY_CONFIG, mentionKeywords: [] },
  music: {
    ...DEFAULT_MUSIC_SETTINGS,
    folders: [],
  },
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

const VALID_RADIAL_ACTIONS = new Set<RadialActionId>([
  'record-toggle',
  'save-replay',
  'screenshot',
  'privacy-toggle',
  'mute-svc',
  'reload-shaders',
  'open-apps',
  'perf-toggle',
  'open-mods',
  'open-media',
]);

export function normalizePrivacyGuardConfig(
  raw: unknown,
  base: PrivacyGuardConfig = DEFAULT_PRIVACY_GUARD_CONFIG
): PrivacyGuardConfig {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : base.enabled,
    streamerMode: typeof obj.streamerMode === 'boolean' ? obj.streamerMode : base.streamerMode,
    autoOnRecord: typeof obj.autoOnRecord === 'boolean' ? obj.autoOnRecord : base.autoOnRecord,
    censorServerIp: typeof obj.censorServerIp === 'boolean' ? obj.censorServerIp : base.censorServerIp,
    censorCoords: typeof obj.censorCoords === 'boolean' ? obj.censorCoords : base.censorCoords,
    censorWorldName: typeof obj.censorWorldName === 'boolean' ? obj.censorWorldName : base.censorWorldName,
    censorChatAndPlayers:
      typeof obj.censorChatAndPlayers === 'boolean' ? obj.censorChatAndPlayers : base.censorChatAndPlayers,
  };
}

export function normalizePerformanceModeConfig(
  raw: unknown,
  base: PerformanceModeConfig = DEFAULT_PERFORMANCE_MODE_CONFIG
): PerformanceModeConfig {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode === 'on' || obj.mode === 'auto' || obj.mode === 'off' ? obj.mode : base.mode;
  const threshold = Number(obj.autoFpsThreshold);
  const scale = Number(obj.osrScaleFactor);
  const maxDpr = Number(obj.maxOsrDpr);
  return {
    mode,
    autoFpsThreshold:
      Number.isFinite(threshold) && threshold >= 15 && threshold <= 120
        ? Math.round(threshold)
        : base.autoFpsThreshold,
    reduceBlur: typeof obj.reduceBlur === 'boolean' ? obj.reduceBlur : base.reduceBlur,
    osrScaleFactor:
      Number.isFinite(scale) && scale >= 0.5 && scale <= 1.0
        ? Math.round(scale * 100) / 100
        : base.osrScaleFactor,
    maxOsrDpr:
      Number.isFinite(maxDpr) && maxDpr >= 1.0 && maxDpr <= 3.0
        ? Math.round(maxDpr * 100) / 100
        : (base.maxOsrDpr ?? 1.0),
  };
}

export function normalizeRadialWheelConfig(
  raw: unknown,
  base: RadialWheelConfig = DEFAULT_RADIAL_WHEEL_CONFIG
): RadialWheelConfig {
  if (!raw || typeof raw !== 'object') {
    return { keybind: { ...base.keybind }, slots: [...base.slots] };
  }
  const obj = raw as Record<string, unknown>;
  const rawSlots = Array.isArray(obj.slots) ? obj.slots : base.slots;
  const normalizedSlots: RadialActionId[] = [];
  for (let i = 0; i < 8; i++) {
    const candidate = rawSlots[i];
    if (typeof candidate === 'string' && VALID_RADIAL_ACTIONS.has(candidate as RadialActionId)) {
      normalizedSlots.push(candidate as RadialActionId);
    } else {
      normalizedSlots.push(DEFAULT_RADIAL_SLOTS[i]);
    }
  }
  return {
    keybind: obj.keybind !== undefined ? normalizeOverlayKeybind(obj.keybind) : { ...base.keybind },
    slots: normalizedSlots,
  };
}

export function normalizeRecorderSettings(
  raw: unknown,
  base: RecorderSettingsConfig = DEFAULT_RECORDER_SETTINGS
): RecorderSettingsConfig {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const fps = obj.fps === 30 ? 30 : 60;
  const bitrate = Number(obj.bitrateMbps);
  const dur = obj.replayDurationSec;
  const replayDurationSec = dur === 15 || dur === 30 || dur === 60 || dur === 120 ? dur : base.replayDurationSec;
  return {
    fps,
    bitrateMbps: Number.isFinite(bitrate) && bitrate >= 2 && bitrate <= 50 ? Math.round(bitrate) : base.bitrateMbps,
    format: obj.format === 'mp4' ? 'mp4' : 'webm',
    captureSystemAudio:
      typeof obj.captureSystemAudio === 'boolean' ? obj.captureSystemAudio : base.captureSystemAudio,
    captureMic: typeof obj.captureMic === 'boolean' ? obj.captureMic : base.captureMic,
    outputDir: typeof obj.outputDir === 'string' ? obj.outputDir.trim() : base.outputDir,
    replayDurationSec,
    cleanCapture: typeof obj.cleanCapture === 'boolean' ? obj.cleanCapture : base.cleanCapture,
    restoreFullscreenAfterRecord:
      typeof obj.restoreFullscreenAfterRecord === 'boolean'
        ? obj.restoreFullscreenAfterRecord
        : base.restoreFullscreenAfterRecord,
  };
}

export function normalizeObsSettings(
  raw: unknown,
  base: ObsConnectionSettings = DEFAULT_OBS_SETTINGS
): ObsConnectionSettings {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const port = Number(obj.port);
  return {
    host: typeof obj.host === 'string' && obj.host.trim() ? obj.host.trim() : base.host,
    port: Number.isFinite(port) && port >= 1 && port <= 65535 ? Math.round(port) : base.port,
    password: typeof obj.password === 'string' ? obj.password : base.password,
    autoConnect: typeof obj.autoConnect === 'boolean' ? obj.autoConnect : base.autoConnect,
  };
}

export function normalizeStreamChatSettings(
  raw: unknown,
  base: StreamChatSettings = DEFAULT_STREAM_CHAT_SETTINGS
): StreamChatSettings {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const rawPos = typeof obj.position === 'string' ? obj.position.trim().toLowerCase() : base.position;
  const position: HudCornerPosition =
    rawPos === 'top-left' || rawPos === 'top-right' || rawPos === 'bottom-left' || rawPos === 'bottom-right'
      ? rawPos
      : base.position;
  const rawMax = Number(obj.maxMessages);
  const maxMessages =
    Number.isFinite(rawMax) && rawMax >= 3 && rawMax <= 10
      ? Math.round(rawMax)
      : base.maxMessages;
  return {
    twitchChannel: typeof obj.twitchChannel === 'string' ? obj.twitchChannel.trim().replace(/^#/, '') : base.twitchChannel,
    youtubeVideoId: typeof obj.youtubeVideoId === 'string' ? obj.youtubeVideoId.trim() : base.youtubeVideoId,
    pinned: typeof obj.pinned === 'boolean' ? obj.pinned : base.pinned,
    position,
    compact: typeof obj.compact === 'boolean' ? obj.compact : base.compact,
    maxMessages,
  };
}

export function normalizeVoiceHudConfig(
  raw: unknown,
  base: VoiceHudConfig = DEFAULT_VOICE_HUD_CONFIG
): VoiceHudConfig {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const rawPos = typeof obj.position === 'string' ? obj.position.trim().toLowerCase() : base.position;
  const position: HudCornerPosition =
    rawPos === 'top-left' || rawPos === 'top-right' || rawPos === 'bottom-left' || rawPos === 'bottom-right'
      ? rawPos
      : base.position;
  return {
    pinned: typeof obj.pinned === 'boolean' ? obj.pinned : base.pinned,
    position,
    compact: typeof obj.compact === 'boolean' ? obj.compact : base.compact,
    showGroup: typeof obj.showGroup === 'boolean' ? obj.showGroup : base.showGroup,
    showSpeakers: typeof obj.showSpeakers === 'boolean' ? obj.showSpeakers : base.showSpeakers,
  };
}

export function normalizeMusicHudConfig(
  raw: unknown,
  base: MusicHudConfig = DEFAULT_MUSIC_HUD_CONFIG
): MusicHudConfig {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const rawPos = typeof obj.position === 'string' ? obj.position.trim().toLowerCase() : base.position;
  const position: MusicHudPosition =
    rawPos === 'top-left' ||
    rawPos === 'top-right' ||
    rawPos === 'bottom-left' ||
    rawPos === 'bottom-right' ||
    rawPos === 'top-center' ||
    rawPos === 'bottom-center'
      ? rawPos
      : base.position;
  const rawStyle = typeof obj.style === 'string' ? obj.style.trim().toLowerCase() : base.style;
  const style: MusicHudStyle =
    rawStyle === 'floating' || rawStyle === 'world3d' || rawStyle === 'card'
      ? rawStyle
      : base.style;
  const raw3d = typeof obj.world3dMode === 'string' ? obj.world3dMode.trim().toLowerCase() : base.world3dMode;
  const world3dMode: MusicHudWorld3dMode =
    raw3d === 'camera' || raw3d === 'horizon' || raw3d === 'overhead' || raw3d === 'sky'
      ? raw3d
      : base.world3dMode;
  const rawScale = Number(obj.scale);
  const scale =
    Number.isFinite(rawScale) && rawScale >= 0.75 && rawScale <= 1.5
      ? Math.round(rawScale * 100) / 100
      : base.scale;
  const rawMaxW = typeof obj.maxWidth === 'string' ? obj.maxWidth.trim().toLowerCase() : base.maxWidth;
  const maxWidth: MusicHudMaxWidth =
    rawMaxW === 'compact' || rawMaxW === 'medium' || rawMaxW === 'wide' || rawMaxW === 'auto'
      ? rawMaxW
      : base.maxWidth;
  return {
    pinned: typeof obj.pinned === 'boolean' ? obj.pinned : base.pinned,
    position,
    compact: typeof obj.compact === 'boolean' ? obj.compact : base.compact,
    showLyrics: typeof obj.showLyrics === 'boolean' ? obj.showLyrics : base.showLyrics,
    style,
    world3dMode,
    scale,
    maxWidth,
  };
}

export function normalizeMusicSettings(
  raw: unknown,
  base: MusicSettingsConfig = DEFAULT_MUSIC_SETTINGS
): MusicSettingsConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...base, folders: [...base.folders] };
  }
  const obj = raw as Record<string, unknown>;
  const folders: string[] = Array.isArray(obj.folders)
    ? Array.from(
        new Set(
          obj.folders
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim())
        )
      ).slice(0, 12)
    : [...base.folders];
  const rawVol = Number(obj.volume);
  const volume = Number.isFinite(rawVol) ? Math.max(0, Math.min(1, Math.round(rawVol * 100) / 100)) : base.volume;
  const repeatMode =
    obj.repeatMode === 'off' || obj.repeatMode === 'all' || obj.repeatMode === 'one'
      ? obj.repeatMode
      : base.repeatMode;
  const sourceMode = obj.sourceMode === 'smtc' || obj.sourceMode === 'local' ? obj.sourceMode : base.sourceMode;
  return {
    folders,
    volume,
    shuffle: typeof obj.shuffle === 'boolean' ? obj.shuffle : base.shuffle,
    repeatMode,
    autoMuteGameMusic:
      typeof obj.autoMuteGameMusic === 'boolean' ? obj.autoMuteGameMusic : base.autoMuteGameMusic,
    sourceMode,
  };
}

export function normalizeWaypointHudConfig(
  raw: unknown,
  base: WaypointHudConfig = DEFAULT_WAYPOINT_HUD_CONFIG
): WaypointHudConfig {
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  const rawPos = typeof obj.position === 'string' ? obj.position.trim().toLowerCase() : base.position;
  const position: HudCornerPosition =
    rawPos === 'top-left' || rawPos === 'top-right' || rawPos === 'bottom-left' || rawPos === 'bottom-right'
      ? rawPos
      : base.position;
  return {
    pinned: typeof obj.pinned === 'boolean' ? obj.pinned : base.pinned,
    position,
    compact: typeof obj.compact === 'boolean' ? obj.compact : base.compact,
    autoDeathPin: typeof obj.autoDeathPin === 'boolean' ? obj.autoDeathPin : base.autoDeathPin,
    activeWaypointId:
      typeof obj.activeWaypointId === 'string' ? obj.activeWaypointId.trim().slice(0, 128) : base.activeWaypointId,
  };
}

export function normalizeChatHistoryConfig(
  raw: unknown,
  base: ChatHistoryConfig = DEFAULT_CHAT_HISTORY_CONFIG
): ChatHistoryConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...base, mentionKeywords: [...base.mentionKeywords] };
  }
  const obj = raw as Record<string, unknown>;
  const mentionKeywords = Array.isArray(obj.mentionKeywords)
    ? Array.from(
        new Set(
          obj.mentionKeywords
            .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
            .map((k) => k.trim().slice(0, 32))
        )
      ).slice(0, 16)
    : [...base.mentionKeywords];
  return {
    mentionAlertEnabled:
      typeof obj.mentionAlertEnabled === 'boolean' ? obj.mentionAlertEnabled : base.mentionAlertEnabled,
    mentionKeywords,
  };
}

const VALID_COMPAT_KEYS = new Set<CompatModuleKey>([
  'mod-menu',
  'shader-settings',
  'litematica',
  'simple-voice-chat',
  'melody',
  'xaero-sync',
  'controlling-searchables',
  'lag-finder',
  'flashback',
]);

export function normalizeCompatSettings(
  raw: unknown,
  base: CompatSettingsConfig = DEFAULT_COMPAT_SETTINGS
): CompatSettingsConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      autoDisableMissingCompat: base.autoDisableMissingCompat,
      showInactiveCompatModules: base.showInactiveCompatModules,
      moduleOverrides: { ...base.moduleOverrides },
    };
  }
  const obj = raw as Record<string, unknown>;
  const moduleOverrides: Partial<Record<CompatModuleKey, CompatOverrideState>> = {};
  if (obj.moduleOverrides && typeof obj.moduleOverrides === 'object' && !Array.isArray(obj.moduleOverrides)) {
    for (const [key, val] of Object.entries(obj.moduleOverrides as Record<string, unknown>)) {
      if (
        VALID_COMPAT_KEYS.has(key as CompatModuleKey) &&
        (val === 'auto' || val === 'enabled' || val === 'disabled')
      ) {
        moduleOverrides[key as CompatModuleKey] = val;
      }
    }
  }
  return {
    autoDisableMissingCompat:
      typeof obj.autoDisableMissingCompat === 'boolean'
        ? obj.autoDisableMissingCompat
        : base.autoDisableMissingCompat,
    showInactiveCompatModules:
      typeof obj.showInactiveCompatModules === 'boolean'
        ? obj.showInactiveCompatModules
        : base.showInactiveCompatModules,
    moduleOverrides,
  };
}

export function normalizePowerProfileId(raw: unknown, fallback: PowerProfileId = 'balanced'): PowerProfileId {
  return raw === 'eco' || raw === 'balanced' || raw === 'high-end' || raw === 'custom' ? raw : fallback;
}

export function normalizeOverlayRenderModePreference(
  raw: unknown,
  legacyPreferNative?: boolean
): OverlayRenderModePreference {
  if (raw === 'auto' || raw === 'native' || raw === 'osr') return raw;
  if (legacyPreferNative === false) return 'osr';
  return 'auto';
}

export function normalizeOverlayIdleUnloadSec(
  raw: unknown,
  fallback: OverlayIdleUnloadSec = DEFAULT_DESKTOP_SETTINGS.overlayIdleUnloadSec
): OverlayIdleUnloadSec {
  const n = Number(raw);
  if (n === 0 || n === 30 || n === 60) return n;
  return fallback;
}

export function normalizeOverlayBlurMode(
  raw: unknown,
  fallback: OverlayBlurMode = DEFAULT_DESKTOP_SETTINGS.blurMode
): OverlayBlurMode {
  return raw === 'auto' || raw === 'reduced' || raw === 'full' ? raw : fallback;
}

export function normalizeLitematicaDefaultMode(
  raw: unknown,
  fallback: LitematicaDefaultMode = DEFAULT_DESKTOP_SETTINGS.litematicaDefaultMode
): LitematicaDefaultMode {
  return raw === '2d' || raw === '3d' || raw === 'list' ? raw : fallback;
}

export function normalizeSmtcSyncMode(
  raw: unknown,
  fallback: SmtcSyncMode = DEFAULT_DESKTOP_SETTINGS.smtcSyncMode
): SmtcSyncMode {
  return raw === 'persistent' || raw === 'on-demand' || raw === 'off' ? raw : fallback;
}

export function normalizeDesktopSettings(raw: unknown): DesktopSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      language: DEFAULT_DESKTOP_SETTINGS.language,
      overlayEnabled: DEFAULT_DESKTOP_SETTINGS.overlayEnabled,
      minimizeToTray: DEFAULT_DESKTOP_SETTINGS.minimizeToTray,
      hibernateOnPlay: DEFAULT_DESKTOP_SETTINGS.hibernateOnPlay,
      preferNativeOverlay: DEFAULT_DESKTOP_SETTINGS.preferNativeOverlay,
      overlayRenderMode: DEFAULT_DESKTOP_SETTINGS.overlayRenderMode,
      overlayIdleUnloadSec: DEFAULT_DESKTOP_SETTINGS.overlayIdleUnloadSec,
      blurMode: DEFAULT_DESKTOP_SETTINGS.blurMode,
      litematicaDefaultMode: DEFAULT_DESKTOP_SETTINGS.litematicaDefaultMode,
      world3dLyricsEnabled: DEFAULT_DESKTOP_SETTINGS.world3dLyricsEnabled,
      smtcSyncMode: DEFAULT_DESKTOP_SETTINGS.smtcSyncMode,
      screenshotWatcherEnabled: DEFAULT_DESKTOP_SETTINGS.screenshotWatcherEnabled,
      compat: normalizeCompatSettings(null),
      powerProfile: DEFAULT_DESKTOP_SETTINGS.powerProfile,
      powerProfileSource: DEFAULT_DESKTOP_SETTINGS.powerProfileSource,
      overlayKeybind: { ...DEFAULT_OVERLAY_KEYBIND },
      hudConfig: { ...DEFAULT_HUD_PIN_CONFIG },
      enhancedHotSwapRuntime: DEFAULT_DESKTOP_SETTINGS.enhancedHotSwapRuntime,
      privacyGuard: { ...DEFAULT_PRIVACY_GUARD_CONFIG },
      performanceMode: { ...DEFAULT_PERFORMANCE_MODE_CONFIG },
      radialWheel: { keybind: { ...DEFAULT_RADIAL_WHEEL_CONFIG.keybind }, slots: [...DEFAULT_RADIAL_SLOTS] },
      recorder: { ...DEFAULT_RECORDER_SETTINGS },
      obs: { ...DEFAULT_OBS_SETTINGS },
      streamChat: { ...DEFAULT_STREAM_CHAT_SETTINGS },
      voiceHud: { ...DEFAULT_VOICE_HUD_CONFIG },
      musicHud: { ...DEFAULT_MUSIC_HUD_CONFIG },
      waypointHud: { ...DEFAULT_WAYPOINT_HUD_CONFIG },
      chatHistory: { ...DEFAULT_CHAT_HISTORY_CONFIG, mentionKeywords: [] },
      music: normalizeMusicSettings(null),
    };
  }
  const obj = raw as Record<string, unknown>;
  const powerProfile = normalizePowerProfileId(obj.powerProfile, DEFAULT_DESKTOP_SETTINGS.powerProfile);
  const powerProfileSource = obj.powerProfileSource === 'manual' ? 'manual' : 'auto';
  const legacyPreferNative =
    typeof obj.preferNativeOverlay === 'boolean'
      ? obj.preferNativeOverlay
      : DEFAULT_DESKTOP_SETTINGS.preferNativeOverlay;
  const overlayRenderMode = normalizeOverlayRenderModePreference(obj.overlayRenderMode, legacyPreferNative);
  const preferNativeOverlay = overlayRenderMode !== 'osr';
  const performanceMode = normalizePerformanceModeConfig(obj.performanceMode);
  const blurMode = normalizeOverlayBlurMode(
    obj.blurMode,
    obj.blurMode === undefined && typeof (obj.performanceMode as Record<string, unknown> | undefined)?.reduceBlur === 'boolean'
      ? (performanceMode.reduceBlur ? 'reduced' : 'full')
      : DEFAULT_DESKTOP_SETTINGS.blurMode
  );
  return {
    language: obj.language === 'id' ? 'id' : 'en',
    overlayEnabled:
      typeof obj.overlayEnabled === 'boolean'
        ? obj.overlayEnabled
        : DEFAULT_DESKTOP_SETTINGS.overlayEnabled,
    minimizeToTray:
      typeof obj.minimizeToTray === 'boolean'
        ? obj.minimizeToTray
        : DEFAULT_DESKTOP_SETTINGS.minimizeToTray,
    hibernateOnPlay:
      typeof obj.hibernateOnPlay === 'boolean'
        ? obj.hibernateOnPlay
        : DEFAULT_DESKTOP_SETTINGS.hibernateOnPlay,
    preferNativeOverlay,
    overlayRenderMode,
    overlayIdleUnloadSec: normalizeOverlayIdleUnloadSec(obj.overlayIdleUnloadSec),
    blurMode,
    litematicaDefaultMode: normalizeLitematicaDefaultMode(obj.litematicaDefaultMode),
    world3dLyricsEnabled:
      typeof obj.world3dLyricsEnabled === 'boolean'
        ? obj.world3dLyricsEnabled
        : DEFAULT_DESKTOP_SETTINGS.world3dLyricsEnabled,
    smtcSyncMode: normalizeSmtcSyncMode(obj.smtcSyncMode),
    screenshotWatcherEnabled:
      typeof obj.screenshotWatcherEnabled === 'boolean'
        ? obj.screenshotWatcherEnabled
        : DEFAULT_DESKTOP_SETTINGS.screenshotWatcherEnabled,
    compat: normalizeCompatSettings(obj.compat),
    powerProfile,
    powerProfileSource,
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
    privacyGuard: normalizePrivacyGuardConfig(obj.privacyGuard),
    performanceMode,
    radialWheel: normalizeRadialWheelConfig(obj.radialWheel),
    recorder: normalizeRecorderSettings(obj.recorder),
    obs: normalizeObsSettings(obj.obs),
    streamChat: normalizeStreamChatSettings(obj.streamChat),
    voiceHud: normalizeVoiceHudConfig(obj.voiceHud),
    musicHud: normalizeMusicHudConfig(obj.musicHud),
    waypointHud: normalizeWaypointHudConfig(obj.waypointHud),
    chatHistory: normalizeChatHistoryConfig(obj.chatHistory),
    music: normalizeMusicSettings(obj.music),
  };
}

export function applyPowerProfilePreset(
  current: DesktopSettings,
  profile: PowerProfileId,
  source: 'auto' | 'manual' = 'manual'
): DesktopSettings {
  if (profile === 'custom') {
    return normalizeDesktopSettings({
      ...current,
      powerProfile: 'custom',
      powerProfileSource: 'manual',
    });
  }
  const preset = getPowerProfilePreset(profile);
  return normalizeDesktopSettings({
    ...current,
    powerProfile: preset.profile,
    powerProfileSource: source,
    hibernateOnPlay: preset.hibernateOnPlay,
    preferNativeOverlay: preset.preferNativeOverlay,
    overlayRenderMode: preset.overlayRenderMode,
    overlayIdleUnloadSec: preset.overlayIdleUnloadSec,
    blurMode: preset.blurMode,
    litematicaDefaultMode: preset.litematicaDefaultMode,
    world3dLyricsEnabled: preset.world3dLyricsEnabled,
    smtcSyncMode: preset.smtcSyncMode,
    performanceMode: { ...preset.performanceMode },
    recorder: {
      ...current.recorder,
      fps: preset.recorderDefaults.fps,
      bitrateMbps: preset.recorderDefaults.bitrateMbps,
    },
  });
}

let cachedSettings: DesktopSettings = normalizeDesktopSettings(null);
let loaded = false;
let lastHardwareReport: HardwareProfileReport | null = null;
const fileWriteQueues = new Map<string, Promise<void>>();

function enqueueAtomicWrite(filePath: string, content: string): Promise<void> {
  const key = path.resolve(filePath);
  const prev = fileWriteQueues.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFileAtomic(filePath, content, 'utf8');
    });
  fileWriteQueues.set(key, next);
  void next.finally(() => {
    if (fileWriteQueues.get(key) === next) {
      fileWriteQueues.delete(key);
    }
  });
  return next;
}

export function getCachedHardwareProfile(): HardwareProfileReport | null {
  return lastHardwareReport ? { ...lastHardwareReport, gpuNames: [...lastHardwareReport.gpuNames] } : null;
}

export async function applyAutoHardwarePowerProfileIfUnset(
  report: HardwareProfileReport,
  filePath: string = DESKTOP_SETTINGS_PATH
): Promise<DesktopSettings> {
  lastHardwareReport = { ...report, gpuNames: [...report.gpuNames] };
  if (!loaded && filePath === DESKTOP_SETTINGS_PATH) {
    await loadDesktopSettings(filePath);
  }
  if (cachedSettings.powerProfileSource === 'manual') {
    return cloneDesktopSettings(cachedSettings);
  }
  const next = applyPowerProfilePreset(cachedSettings, report.recommendedProfile, 'auto');
  cachedSettings = next;
  await enqueueAtomicWrite(filePath, JSON.stringify(next, null, 2) + '\n');
  return cloneDesktopSettings(next);
}

function cloneDesktopSettings(src: DesktopSettings): DesktopSettings {
  return {
    ...src,
    compat: {
      ...src.compat,
      moduleOverrides: { ...src.compat.moduleOverrides },
    },
    overlayKeybind: { ...src.overlayKeybind },
    hudConfig: { ...src.hudConfig },
    privacyGuard: { ...src.privacyGuard },
    performanceMode: { ...src.performanceMode },
    radialWheel: { keybind: { ...src.radialWheel.keybind }, slots: [...src.radialWheel.slots] },
    recorder: { ...src.recorder },
    obs: { ...src.obs },
    streamChat: { ...src.streamChat },
    voiceHud: { ...src.voiceHud },
    musicHud: { ...src.musicHud },
    waypointHud: { ...src.waypointHud },
    chatHistory: { ...src.chatHistory, mentionKeywords: [...src.chatHistory.mentionKeywords] },
    music: {
      ...src.music,
      folders: [...src.music.folders],
    },
  };
}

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
      if (typeof shared?.overlayEnabled === 'boolean') {
        cachedSettings = {
          ...cachedSettings,
          overlayEnabled: shared.overlayEnabled,
        };
      }
      if (typeof shared?.world3dLyricsEnabled === 'boolean') {
        cachedSettings = {
          ...cachedSettings,
          world3dLyricsEnabled: shared.world3dLyricsEnabled,
        };
      }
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
      if (shared?.radialKeybind) {
        cachedSettings = {
          ...cachedSettings,
          radialWheel: {
            ...cachedSettings.radialWheel,
            keybind: normalizeOverlayKeybind(shared.radialKeybind),
          },
        };
      }
      if (shared?.voiceHud) {
        cachedSettings = {
          ...cachedSettings,
          voiceHud: normalizeVoiceHudConfig(shared.voiceHud),
        };
      }
      if (shared?.musicHud) {
        cachedSettings = {
          ...cachedSettings,
          musicHud: normalizeMusicHudConfig(shared.musicHud),
        };
      }
      if (shared?.waypointHud) {
        cachedSettings = {
          ...cachedSettings,
          waypointHud: normalizeWaypointHudConfig(shared.waypointHud),
        };
      }
      if (shared?.chatHistory) {
        cachedSettings = {
          ...cachedSettings,
          chatHistory: normalizeChatHistoryConfig(shared.chatHistory),
        };
      }
      if (typeof shared?.autoMuteGameMusic === 'boolean') {
        cachedSettings = {
          ...cachedSettings,
          music: {
            ...cachedSettings.music,
            autoMuteGameMusic: shared.autoMuteGameMusic,
          },
        };
      }
    } catch {}
  }
  loaded = true;
  return cloneDesktopSettings(cachedSettings);
}

export function getCachedDesktopSettings(): DesktopSettings {
  return cloneDesktopSettings(cachedSettings);
}

export function isDesktopSettingsLoaded(): boolean {
  return loaded;
}

export async function syncSharedOverlayConfig(patch: {
  overlayEnabled?: boolean;
  world3dLyricsEnabled?: boolean;
  keybind?: OverlayKeybind;
  pauseOnOpen?: boolean;
  hudConfig?: HudPinConfig;
  voiceHud?: VoiceHudConfig;
  musicHud?: MusicHudConfig;
  waypointHud?: WaypointHudConfig;
  chatHistory?: ChatHistoryConfig;
  autoMuteGameMusic?: boolean;
  privacyGuard?: PrivacyGuardConfig;
  radialKeybind?: OverlayKeybind;
}): Promise<void> {
  try {
    let existing: Record<string, unknown> = {};
    try {
      existing = JSON.parse(await readFile(SHARED_OVERLAY_CONFIG_PATH, 'utf8'));
    } catch {}
    const next = {
      ...existing,
      ...(patch.overlayEnabled !== undefined ? { overlayEnabled: patch.overlayEnabled } : {}),
      ...(patch.world3dLyricsEnabled !== undefined ? { world3dLyricsEnabled: patch.world3dLyricsEnabled } : {}),
      ...(patch.pauseOnOpen !== undefined ? { pauseOnOpen: patch.pauseOnOpen } : {}),
      ...(patch.keybind !== undefined ? { keybind: normalizeOverlayKeybind(patch.keybind) } : {}),
      ...(patch.hudConfig !== undefined ? { hudConfig: normalizeHudPinConfig(patch.hudConfig) } : {}),
      ...(patch.voiceHud !== undefined ? { voiceHud: normalizeVoiceHudConfig(patch.voiceHud) } : {}),
      ...(patch.musicHud !== undefined ? { musicHud: normalizeMusicHudConfig(patch.musicHud) } : {}),
      ...(patch.waypointHud !== undefined ? { waypointHud: normalizeWaypointHudConfig(patch.waypointHud) } : {}),
      ...(patch.chatHistory !== undefined ? { chatHistory: normalizeChatHistoryConfig(patch.chatHistory) } : {}),
      ...(patch.autoMuteGameMusic !== undefined ? { autoMuteGameMusic: patch.autoMuteGameMusic } : {}),
      ...(patch.privacyGuard !== undefined ? { privacyGuard: normalizePrivacyGuardConfig(patch.privacyGuard) } : {}),
      ...(patch.radialKeybind !== undefined ? { radialKeybind: normalizeOverlayKeybind(patch.radialKeybind) } : {}),
    };
    await enqueueAtomicWrite(SHARED_OVERLAY_CONFIG_PATH, JSON.stringify(next, null, 2) + '\n');
  } catch {}
}

export function mainTr(en: string, id: string): string {
  return cachedSettings.language === 'id' ? id : en;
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
  await enqueueAtomicWrite(filePath, JSON.stringify(merged, null, 2) + '\n');
  if (
    filePath === DESKTOP_SETTINGS_PATH &&
    (
      patch.overlayEnabled !== undefined ||
      patch.world3dLyricsEnabled !== undefined ||
      patch.overlayKeybind ||
      patch.hudConfig ||
      patch.voiceHud ||
      patch.musicHud ||
      patch.waypointHud ||
      patch.chatHistory ||
      patch.music ||
      patch.privacyGuard ||
      patch.radialWheel
    )
  ) {
    await syncSharedOverlayConfig({
      ...(patch.overlayEnabled !== undefined ? { overlayEnabled: merged.overlayEnabled } : {}),
      ...(patch.world3dLyricsEnabled !== undefined ? { world3dLyricsEnabled: merged.world3dLyricsEnabled } : {}),
      ...(patch.overlayKeybind ? { keybind: merged.overlayKeybind } : {}),
      ...(patch.hudConfig ? { hudConfig: merged.hudConfig } : {}),
      ...(patch.voiceHud ? { voiceHud: merged.voiceHud } : {}),
      ...(patch.musicHud ? { musicHud: merged.musicHud } : {}),
      ...(patch.waypointHud ? { waypointHud: merged.waypointHud } : {}),
      ...(patch.chatHistory ? { chatHistory: merged.chatHistory } : {}),
      ...(patch.music ? { autoMuteGameMusic: merged.music.autoMuteGameMusic } : {}),
      ...(patch.privacyGuard ? { privacyGuard: merged.privacyGuard } : {}),
      ...(patch.radialWheel ? { radialKeybind: merged.radialWheel.keybind } : {}),
    });
  }
  return cloneDesktopSettings(merged);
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
