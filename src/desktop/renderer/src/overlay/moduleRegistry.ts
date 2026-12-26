import type { HubPanelId, PanelId, PopoutPanelId } from './layoutEngine.js';

export type OverlaySubModuleId =
  | 'recorder'
  | 'screenshots'
  | 'mod-menu'
  | 'shader-settings'
  | 'resource-packs'
  | 'litematica'
  | 'keybind-conflicts'
  | 'music-player'
  | 'simple-voice-chat'
  | 'server-info'
  | 'chat-history'
  | 'waypoints'
  | 'perf-mode'
  | 'lag-finder'
  | 'stream-chat';

export interface OverlaySubModuleDef {
  id: OverlaySubModuleId;
  hubId: HubPanelId;
  popoutPanelId?: PopoutPanelId;
  phase: 1 | 2 | 3 | 4;
  requiresStreamerMode?: boolean;
  keywords: string[];
}

export interface OverlayHubDef {
  id: HubPanelId;
  defaultSubModule: OverlaySubModuleId;
  subModules: OverlaySubModuleId[];
}

export const OVERLAY_SUB_MODULES: Record<OverlaySubModuleId, OverlaySubModuleDef> = {
  recorder: {
    id: 'recorder',
    hubId: 'hub-media',
    popoutPanelId: 'popout-recorder',
    phase: 1,
    keywords: ['record', 'video', 'replay', 'instant', 'obs', 'clean capture', 'rekam', 'klip', 'flashback'],
  },
  screenshots: {
    id: 'screenshots',
    hubId: 'hub-media',
    popoutPanelId: 'popout-screenshots',
    phase: 1,
    keywords: ['screenshot', 'f2', 'gallery', 'galeri', 'foto', 'clipboard', 'gambar'],
  },
  'mod-menu': {
    id: 'mod-menu',
    hubId: 'hub-game',
    phase: 2,
    keywords: ['mod menu', 'config', 'runtime', 'mods', 'pengaturan mod'],
  },
  'shader-settings': {
    id: 'shader-settings',
    hubId: 'hub-game',
    phase: 2,
    keywords: ['shader', 'iris', 'oculus', 'optifine', 'grafis'],
  },
  'resource-packs': {
    id: 'resource-packs',
    hubId: 'hub-game',
    phase: 2,
    keywords: ['resource pack', 'texture', 'tekstur', 'live reload'],
  },
  litematica: {
    id: 'litematica',
    hubId: 'hub-world',
    popoutPanelId: 'popout-litematica',
    phase: 2,
    keywords: ['litematica', 'schematic', 'litematic', '3d', 'material list', 'skematik', 'build'],
  },
  'keybind-conflicts': {
    id: 'keybind-conflicts',
    hubId: 'hub-game',
    phase: 2,
    keywords: ['keybind', 'conflict', 'bentrok', 'controlling', 'searchables', 'tombol'],
  },
  'music-player': {
    id: 'music-player',
    hubId: 'hub-social',
    phase: 3,
    keywords: ['music', 'musik', 'spotify', 'youtube music', 'smtc', 'melody', 'audio'],
  },
  'simple-voice-chat': {
    id: 'simple-voice-chat',
    hubId: 'hub-social',
    phase: 3,
    keywords: ['voice', 'simple voice chat', 'mic', 'mute', 'deafen', 'suara'],
  },
  'server-info': {
    id: 'server-info',
    hubId: 'hub-world',
    phase: 4,
    keywords: ['server', 'ip', 'motd', 'tps', 'ping', 'players', 'tab list'],
  },
  'chat-history': {
    id: 'chat-history',
    hubId: 'hub-world',
    phase: 4,
    keywords: ['chat', 'history', 'mention', 'riwayat', 'filter'],
  },
  waypoints: {
    id: 'waypoints',
    hubId: 'hub-world',
    phase: 4,
    keywords: ['waypoint', 'death', 'xaero', 'koordinat', 'compass', 'pin'],
  },
  'perf-mode': {
    id: 'perf-mode',
    hubId: 'hub-perf',
    popoutPanelId: 'popout-perf',
    phase: 1,
    keywords: ['performance', 'fps', 'blur', 'zero-lag', 'privacy', 'streamer', 'radial'],
  },
  'stream-chat': {
    id: 'stream-chat',
    hubId: 'hub-media',
    popoutPanelId: 'popout-stream-chat',
    phase: 1,
    requiresStreamerMode: true,
    keywords: ['stream', 'chat', 'twitch', 'youtube', 'live', 'streamer'],
  },
  'lag-finder': {
    id: 'lag-finder',
    hubId: 'hub-perf',
    phase: 4,
    keywords: ['spark', 'lag', 'entity', 'mspt', 'tps', 'chunk', 'profiler'],
  },
};

export const OVERLAY_HUBS: Record<HubPanelId, OverlayHubDef> = {
  'hub-game': {
    id: 'hub-game',
    defaultSubModule: 'mod-menu',
    subModules: ['mod-menu', 'shader-settings', 'resource-packs', 'keybind-conflicts'],
  },
  'hub-world': {
    id: 'hub-world',
    defaultSubModule: 'waypoints',
    subModules: ['waypoints', 'litematica', 'server-info', 'chat-history'],
  },
  'hub-social': {
    id: 'hub-social',
    defaultSubModule: 'music-player',
    subModules: ['music-player', 'simple-voice-chat'],
  },
  'hub-media': {
    id: 'hub-media',
    defaultSubModule: 'recorder',
    subModules: ['recorder', 'screenshots', 'stream-chat'],
  },
  'hub-perf': {
    id: 'hub-perf',
    defaultSubModule: 'perf-mode',
    subModules: ['perf-mode', 'lag-finder'],
  },
};

export const HUB_PANEL_IDS: HubPanelId[] = [
  'hub-game',
  'hub-world',
  'hub-social',
  'hub-media',
  'hub-perf',
];

export function isHubPanelId(id: PanelId): id is HubPanelId {
  return (HUB_PANEL_IDS as string[]).includes(id);
}
