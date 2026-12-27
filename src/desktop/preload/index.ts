import { contextBridge, ipcRenderer, webUtils } from 'electron';

export interface DownloadProgressPayload {
  id: string;
  name: string;
  percent: number;
  speed: string;
  downloadedBytes: number;
  totalBytes: number;
  status: 'downloading' | 'completed' | 'failed';
}

export interface UpdateProgressPayload {
  percent: number;
  speed: string;
  downloadedBytes: number;
  totalBytes: number;
}

export interface DesktopAPI {
  utils: {
    getPathForFile: (file: File) => string;
  };
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
  };
  instances: {
    getAll: () => Promise<{ active: any | null; list: any[]; status?: any }>;
    getStatus: () => Promise<any | null>;
    setActive: (id: string) => Promise<{ success: boolean; error?: string }>;
    scanAll: () => Promise<any[]>;
    deepScanDrives: () => Promise<any[]>;
    browseFolder: () => Promise<{ success: boolean; instance?: any; error?: string }>;
    openFolder: (targetPath?: string) => Promise<{ success: boolean; error?: string }>;
    switchMode: (mode: 'default' | 'modpack', containerName?: string) => Promise<{ success: boolean; active?: any; error?: string }>;
    getContainers: () => Promise<any[]>;
    setContainerType: (containerDir: string, type: 'loadmoder' | 'tlmods') => Promise<{ success: boolean; error?: string }>;
    switchVersionAndLoader: (loader: string, gameVersion: string) => Promise<{ success: boolean; savedCount?: number; restoredCount?: number; error?: string }>;
    updateConfig: (instanceId: string, updates: { name?: string; loader?: string; gameVersion?: string }) => Promise<{ success: boolean; error?: string }>;
    delete: (id: string) => Promise<{ success: boolean; error?: string }>;
    updateCustomPaths: (instanceId: string, paths: { modsDir?: string; resourcepacksDir?: string; shaderpacksDir?: string; modpacksDir?: string }) => Promise<{ success: boolean; error?: string }>;
    selectFolder: (title?: string) => Promise<{ success: boolean; path?: string }>;
    onChanged: (callback: () => void) => () => void;
  };
  minecraft: {
    getVersions: () => Promise<string[]>;
  };
  baseline: {
    getStatus: () => Promise<{ exists: boolean; createdAt?: string; filesCount?: number }>;
    restore: () => Promise<{ success: boolean; restoredCount?: number; error?: string }>;
  };
  mods: {
    list: (customDir?: string, includeSubfolders?: boolean) => Promise<{
      items: Array<{
        name: string;
        fileName: string;
        subfolder?: string;
        version?: string;
        enabled: boolean;
        size: number;
        formattedSize: string;
        updateAvailable?: {
          versionNumber: string;
          filename: string;
          downloadUrl: string;
          size: number;
        };
      }>;
      activeCount: number;
      totalCount: number;
      storageUsage: string;
    }>;
    listPacks: (type: 'shaderpacks' | 'resourcepacks') => Promise<Array<{
      fileName: string;
      size: number;
      formattedSize: string;
    }>>;
    toggle: (fileName: string, enable: boolean, customDir?: string) => Promise<{ success: boolean; error?: string }>;
    remove: (
      fileName: string,
      prune?: boolean,
      customDir?: string,
      type?: 'mod' | 'shader' | 'resourcepack'
    ) => Promise<{ success: boolean; removed?: string[]; error?: string }>;
    checkUpdates: (includeSubfolders?: boolean) => Promise<{
      updates: Array<{
        currentFile: string;
        nextVersion: string;
        nextFileName: string;
        size: number;
      }>;
      checkedCount?: number;
      gameVersion?: string;
      loader?: string;
    }>;
    applyUpdate: (currentFile: string) => Promise<{ success: boolean; error?: string }>;
    applyAllUpdates: (includeSubfolders?: boolean) => Promise<{
      success: boolean;
      updatedCount: number;
      errors?: Array<{ filename: string; error: string }>;
      error?: string;
    }>;
    getInstalledIndex: () => Promise<{
      projectIds: string[];
      slugs: string[];
      filenames: string[];
      versionMap: Record<string, string>;
      versionIdMap?: Record<string, string>;
    }>;
    installDroppedFiles: (filePaths: string[]) => Promise<{
      success: boolean;
      results: Array<{
        file: string;
        fileName: string;
        type: 'mod' | 'mrpack' | 'shader' | 'resourcepack' | 'unknown';
        success: boolean;
        error?: string;
      }>;
      error?: string;
    }>;
    installDroppedBuffers: (files: Array<{ name: string; buffer: Uint8Array }>) => Promise<{
      success: boolean;
      results: Array<{
        file: string;
        fileName: string;
        type: 'mod' | 'mrpack' | 'shader' | 'resourcepack' | 'unknown';
        success: boolean;
        error?: string;
      }>;
      error?: string;
    }>;
    installDroppedUrl: (url: string) => Promise<{
      success: boolean;
      results: Array<{
        file: string;
        fileName: string;
        type: 'mod' | 'mrpack' | 'shader' | 'resourcepack' | 'unknown';
        success: boolean;
        error?: string;
      }>;
      error?: string;
    }>;
    onChanged: (callback: () => void) => () => void;
  };
  modrinth: {
    search: (
      query: string,
      filter?: {
        type?: string;
        mcVersion?: string;
        loader?: string;
        category?: string;
        environment?: 'client' | 'server' | 'all';
        limit?: number;
        offset?: number;
        index?: 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated';
      }
    ) => Promise<{ hits: any[]; total_hits: number; offset: number; limit: number; error?: string }>;
    getProject: (slugOrId: string) => Promise<any>;
    getVersions: (slugOrId: string, filter?: { loader?: string; mcVersion?: string }) => Promise<any[]>;
    install: (
      slugOrId: string,
      options?: {
        type?: string;
        mcVersion?: string;
        loader?: string;
        versionId?: string;
        modsOnly?: boolean;
        cleanInstall?: boolean;
      }
    ) => Promise<{ success: boolean; message?: string; error?: string }>;
    installLocalMrpack: (
      filePath?: string,
      options?: { modsOnly?: boolean; cleanInstall?: boolean }
    ) => Promise<{ success: boolean; message?: string; error?: string }>;
  };
  modpack: {
    resolveContainer: (loader?: string, gameVersion?: string) => Promise<{
      containerDir: string;
      containerName: string;
      matchedLoader: string;
      launcher: string;
      activeProfile: string | null;
      activeProfileName: string | null;
    } | null>;
    inspect: (filePath: string) => Promise<{
      name?: string;
      versionId?: string;
      gameVersion?: string;
      loader?: string;
      containerName?: string;
      containerDir?: string;
      activeProfile?: string | null;
      activeProfileName?: string | null;
      error?: string;
    }>;
    listProfiles: () => Promise<any[]>;
    switchProfile: (profileId: string) => Promise<{ success: boolean; error?: string }>;
    disableActive: () => Promise<{ success: boolean; error?: string }>;
    removeProfile: (profileId: string) => Promise<{ success: boolean; error?: string }>;
    manualSaveProfile: () => Promise<{ success: boolean; profile?: any; filesCount?: number; error?: string }>;
    export: (options: {
      format: 'mrpack' | 'zip';
      name: string;
      version: string;
      summary?: string;
      includeConfigs?: boolean;
      includeResourcepacks?: boolean;
      includeShaderpacks?: boolean;
      profileId?: string;
    }) => Promise<{
      success: boolean;
      outputPath?: string;
      filesCount?: number;
      sizeBytes?: number;
      error?: string;
    }>;
  };
  snapshots: {
    list: () => Promise<any[]>;
    create: (note?: string) => Promise<{ success: boolean; snapshot?: any; error?: string }>;
    restore: (snapshotId: string) => Promise<{ success: boolean; restoredCount?: number; error?: string }>;
    delete: (snapshotId: string) => Promise<{ success: boolean; error?: string }>;
    saveCurrent: () => Promise<{ success: boolean; snapshot?: any; savedCount?: number; error?: string }>;
    switchProfile: (loader: string, gameVersion: string) => Promise<{ success: boolean; savedCount?: number; restoredCount?: number; error?: string }>;
  };
  logs: {
    analyze: () => Promise<any>;
    getLatestLog: () => Promise<string>;
  };
  bisect: {
    status: (customDir?: string) => Promise<{ active: boolean; step?: number; totalSteps?: number; remainingMods?: number; state?: any }>;
    step: (action: 'start' | 'good' | 'bad' | 'reset', customDir?: string) => Promise<{ success: boolean; message: string; state?: any; error?: string }>;
  };
  downloads: {
    onProgress: (callback: (payload: DownloadProgressPayload) => void) => () => void;
  };
  dialog: {
    selectMrpack: () => Promise<string | null>;
  };
  updater: {
    check: () => Promise<any>;
    checkCached: (
      fileName: string,
      expectedSha256?: string,
      expectedSize?: number,
      expectedSha512?: string
    ) => Promise<{ exists: boolean; filePath?: string; sha256?: string; sha512?: string; size?: number }>;
    download: (
      assetUrl: string,
      fileName: string,
      expectedSha256?: string,
      expectedSize?: number,
      expectedSha512?: string
    ) => Promise<{ success: boolean; filePath?: string; sha256?: string; sha512?: string; cached?: boolean; error?: string }>;
    install: (filePath: string, silent?: boolean) => Promise<{ success: boolean; error?: string }>;
    onProgress: (callback: (payload: UpdateProgressPayload) => void) => () => void;
  };
  overlay: {
    getStatus: () => Promise<{
      enabled: boolean;
      running: boolean;
      port: number;
      connectedClients: number;
      visible: boolean;
      pauseOnOpen: boolean;
      overlayScale: number;
      overlayKeybind?: { key: string; shift: boolean; ctrl: boolean; alt: boolean };
      hudConfig?: {
        pinned: boolean;
        position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
        compact: boolean;
        showFps: boolean;
        showCoords: boolean;
        showBiome: boolean;
        showMemory: boolean;
        showClock: boolean;
        showPing: boolean;
      };
      privacyGuard?: any;
      performanceMode?: any;
      performanceModeActive?: boolean;
      powerProfile?: 'eco' | 'balanced' | 'high-end' | 'custom';
      preferNativeOverlay?: boolean;
      overlayRenderModePreference?: 'auto' | 'native' | 'osr';
      renderMode?: 'native' | 'osr';
      osrFpsState?: 'stopped' | 'idle' | 'active';
      world3dLyricsEnabled?: boolean;
      compatCapabilities?: Record<string, boolean> | null;
      radialWheel?: any;
      radialState?: { open: boolean; execute?: boolean; updatedAt: string };
      cleanCaptureActive?: boolean;
      displayState?: {
        fullscreen: boolean;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        updatedAt: string;
      };
      enhancedHotSwapEnabled?: boolean;
      jbrRuntime?: any;
      pendingLockedOpsCount?: number;
      pendingLockedOps?: Array<{
        id: string;
        action: 'toggle' | 'remove';
        modsDir: string;
        fileName: string;
        enable?: boolean;
        createdAt: string;
      }>;
      telemetry: {
        fps: number;
        screenWidth: number;
        screenHeight: number;
        updatedAt: string;
      };
      context: {
        mode: 'homescreen' | 'in_world';
        mcVersion?: string;
        loader?: string;
        worldName?: string;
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
      recentHotswapResults: Array<{
        actionId: string;
        target?: string;
        success: boolean;
        requiresRestart?: boolean;
        loadedModIds?: string[];
        rolledBack?: boolean;
        error?: string;
        timestamp: string;
      }>;
    }>;
    setEnabled: (enabled: boolean) => Promise<any>;
    setPauseOnOpen: (enabled: boolean) => Promise<any>;
    setScale: (scale: number) => Promise<any>;
    setKeybind: (keybind: { key: string; shift: boolean; ctrl: boolean; alt: boolean }) => Promise<any>;
    setHudConfig: (
      hudConfig: Partial<{
        pinned: boolean;
        position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
        compact: boolean;
        showFps: boolean;
        showCoords: boolean;
        showBiome: boolean;
        showMemory: boolean;
        showClock: boolean;
        showPing: boolean;
      }>
    ) => Promise<any>;
    setPrivacyGuard: (config: any) => Promise<any>;
    setPerformanceMode: (config: any) => Promise<any>;
    setRadialConfig: (config: any) => Promise<any>;
    beginCleanCapture: (options?: { enableCleanCapture?: boolean }) => Promise<any>;
    endCleanCapture: (options?: { restoreFullscreenAfterRecord?: boolean }) => Promise<any>;
    close: () => Promise<{ success: boolean }>;
    relaunchMinecraft: () => Promise<{ success: boolean }>;
    cancelPendingOp: (idOrFileName: string) => Promise<{ success: boolean; status: any }>;
    getJbrStatus: (mcVersion?: string) => Promise<{
      major: 21 | 25;
      label: string;
      installed: boolean;
      javaExePath: string | null;
      installDir: string;
      approxSizeMb: number;
      downloading: boolean;
      progressPercent: number;
      stage?: string;
      enhancedHotSwapEnabled: boolean;
      activeInMinecraft: boolean;
    }>;
    setEnhancedHotSwap: (enabled: boolean) => Promise<{ success: boolean; settings: any; status: any }>;
    installJbr: (options?: { mcVersion?: string; switchNow?: boolean }) => Promise<{
      success: boolean;
      major?: 21 | 25;
      javaExePath?: string;
      relaunched?: boolean;
      error?: string;
      status?: any;
    }>;
    triggerAssetReload: (assetType: 'shader' | 'resourcepack' | 'all') => Promise<{ success: boolean }>;
    dispatchModAction: (action: {
      action: 'install' | 'update' | 'toggle' | 'remove';
      target: string;
      targetPaths?: string[];
      enable?: boolean;
      reason: string;
    }) => Promise<{ appliedImmediately: boolean; entry: any }>;
    onStatusChanged: (callback: (status: any) => void) => () => void;
    onTelemetry: (callback: (telemetry: any) => void) => () => void;
    onRadialState: (callback: (state: { open: boolean; execute?: boolean; updatedAt: string }) => void) => () => void;
    onRadialAction: (callback: (action: string) => void) => () => void;
  };
  media: {
    getSettings: () => Promise<{ recorder: any; defaultOutputDir: string }>;
    updateSettings: (recorder: any) => Promise<{ recorder: any; defaultOutputDir: string }>;
    getCaptureSources: (options?: { forceRefresh?: boolean }) => Promise<{ success: boolean; sources: any[]; error?: string }>;
    getRecorderState: () => Promise<any>;
    dispatchRecorderCommand: (command: any) => Promise<{ success: boolean; state: any }>;
    reportRecorderState: (state: any) => Promise<any>;
    reportRecorderResult: (result: any) => Promise<{ success: boolean }>;
    onRecorderCommand: (callback: (command: any) => void) => () => void;
    onRecorderStateChanged: (callback: (state: any) => void) => () => void;
    onRecorderResult: (callback: (result: any) => void) => () => void;
    startStream: (payload: {
      kind: 'recording' | 'replay' | 'clip';
      format: 'webm' | 'mp4';
      outputDir?: string;
    }) => Promise<{ success: boolean; streamId?: string; fileName?: string; filePath?: string; error?: string }>;
    appendStreamChunk: (payload: {
      streamId: string;
      bytes: Uint8Array;
    }) => Promise<{ success: boolean; bytesWritten?: number; error?: string }>;
    finishStream: (streamId: string) => Promise<{ success: boolean; filePath?: string; fileName?: string; sizeBytes?: number; error?: string }>;
    abortStream: (streamId: string) => Promise<{ success: boolean }>;
    saveRecording: (payload: {
      bytes: Uint8Array;
      kind: 'recording' | 'replay' | 'clip';
      format: 'webm' | 'mp4';
      outputDir?: string;
    }) => Promise<{ success: boolean; filePath?: string; fileName?: string; sizeBytes?: number; error?: string }>;
    openRecordingsFolder: (customDir?: string) => Promise<{ success: boolean; dir?: string; error?: string }>;
  };
  obs: {
    getSettings: () => Promise<{ settings: any; status: any }>;
    connect: (cfg?: { host?: string; port?: number; password?: string; autoConnect?: boolean }) => Promise<{ success: boolean; status: any; error?: string }>;
    disconnect: () => Promise<{ success: boolean; status: any }>;
    action: (action: 'startRecord' | 'stopRecord' | 'togglePause' | 'saveReplay' | 'refresh') => Promise<{ success: boolean; status: any; error?: string }>;
    setScene: (sceneName: string) => Promise<{ success: boolean; status: any; error?: string }>;
    onStatusChanged: (callback: (status: any) => void) => () => void;
  };
  screenshots: {
    list: (options?: { query?: string; dateFilter?: 'all' | 'today' | '7d' | '30d' }) => Promise<{ dir: string; items: any[] }>;
    readDataUrl: (fileName: string) => Promise<{ success: boolean; dataUrl?: string; error?: string }>;
    copyToClipboard: (fileName: string) => Promise<{ success: boolean; error?: string }>;
    delete: (fileName: string) => Promise<{ success: boolean; error?: string }>;
    openFolder: () => Promise<{ success: boolean; dir?: string; error?: string }>;
    onAdded: (callback: (item: any) => void) => () => void;
  };
  streamChat: {
    getState: () => Promise<{ settings: any; status: any; messages: any[] }>;
    updateSettings: (cfg: any) => Promise<{ settings: any }>;
    connectTwitch: (channel: string) => Promise<{ success: boolean; status: any; error?: string }>;
    disconnectTwitch: () => Promise<{ success: boolean; status: any }>;
    connectYouTube: (urlOrId: string) => Promise<{ success: boolean; status: any; error?: string }>;
    disconnectYouTube: () => Promise<{ success: boolean; status: any }>;
    stopAll: () => Promise<{ success: boolean; status: any }>;
    clearMessages: () => Promise<{ success: boolean }>;
    onMessage: (callback: (msg: any) => void) => () => void;
    onStatusChanged: (callback: (status: any) => void) => () => void;
  };
  gameHub: {
    listRuntimeMods: () => Promise<{ success: boolean; connected: boolean; modMenuInstalled: boolean; mods: any[]; error?: string }>;
    getModIcons: () => Promise<{ success: boolean; icons: Record<string, string> }>;
    openModConfigScreen: (modId: string) => Promise<{ modId: string; success: boolean; error?: string }>;
    listConfigFiles: (modId?: string) => Promise<{ success: boolean; files: any[]; error?: string }>;
    readConfigFile: (relPath: string) => Promise<{ success: boolean; relPath?: string; format?: string; content?: string; hasBackup?: boolean; error?: string }>;
    saveConfigFile: (relPath: string, content: string) => Promise<{ success: boolean; validation?: { valid: boolean; error?: string }; hasBackup?: boolean; error?: string }>;
    restoreConfigBackup: (relPath: string) => Promise<{ success: boolean; content?: string; error?: string }>;
    getShaderState: () => Promise<any>;
    getShaderPackOptions: (packName: string) => Promise<any>;
    applyShaderSettings: (payload: any) => Promise<{ success: boolean; reloaded?: boolean; error?: string }>;
    listResourcePacks: () => Promise<{ success: boolean; live: boolean; packs: any[] }>;
    applyResourcePacks: (selectedIds: string[]) => Promise<{ success: boolean; live?: boolean; error?: string }>;
    listSchematics: () => Promise<{ success: boolean; files: any[]; litematicaInstalled?: boolean; error?: string }>;
    loadSchematic: (relPath: string) => Promise<{ success: boolean; schematic?: any; checklist?: Record<string, boolean>; error?: string }>;
    saveSchematicChecklist: (schematicKey: string, checklist: Record<string, boolean>) => Promise<{ success: boolean; checklist?: Record<string, boolean>; error?: string }>;
    openSchematicsFolder: () => Promise<{ success: boolean; dir?: string }>;
    listKeybinds: () => Promise<{ success: boolean; live: boolean; controllingInstalled: boolean; searchablesInstalled: boolean; report?: any }>;
    rebindKey: (payload: any) => Promise<{ success: boolean; error?: string }>;
    openControlsScreen: () => Promise<{ success: boolean }>;
  };
  socialHub: {
    getSvcState: () => Promise<{ success: boolean; connected: boolean; state: any; voiceHud: any }>;
    svcAction: (payload: any) => Promise<{ success: boolean; state?: any; error?: string }>;
    setVoiceHudConfig: (patch: any) => Promise<{ success: boolean; voiceHud: any }>;
    onSvcStateChanged: (callback: (state: any) => void) => () => void;
    getMusicState: (forceRefresh?: boolean) => Promise<{ success: boolean; settings: any; musicHud?: any; tracks: any[] }>;
    updateMusicSettings: (patch: any) => Promise<{ success: boolean; settings: any }>;
    setMusicHudConfig: (patch: any) => Promise<{ success: boolean; musicHud: any }>;
    pushLocalMusicHud: (state: any) => Promise<{ success: boolean }>;
    getTrackLyrics: (title: string, artist: string, durationSec?: number, forceRefresh?: boolean) => Promise<{ success: boolean; lyrics: any }>;
    pickMusicFolder: () => Promise<{ success: boolean; canceled?: boolean; settings: any; tracks?: any[] }>;
    setMusicPlaybackState: (playing: boolean, autoMuteGameMusic?: boolean) => Promise<{ success: boolean }>;
    setMusicTabOpen: (open: boolean) => Promise<{ success: boolean }>;
    getSmtcNowPlaying: () => Promise<{ success: boolean; disabled?: boolean; nowPlaying: any }>;
    onSmtcUpdated: (callback: (snap: any) => void) => () => void;
    smtcCommand: (action: 'toggle' | 'play' | 'pause' | 'next' | 'previous') => Promise<{ success: boolean; error?: string }>;
    getSmtcVolume: (appId: string) => Promise<{ success: boolean; found: boolean; volume: number; muted: boolean; processName?: string }>;
    setSmtcVolume: (appId: string, volume0to1?: number, muted?: boolean) => Promise<{ success: boolean; found: boolean; volume: number; muted: boolean; processName?: string }>;
  };
  worldHub: {
    getServerInfo: () => Promise<{ success: boolean; connected: boolean; info?: any; error?: string }>;
    getChatHistory: (worldKey?: string) => Promise<{
      success: boolean;
      connected: boolean;
      entries: any[];
      activeWorldKey?: string;
      activeWorldLabel?: string;
      selectedWorldKey?: string;
      availableWorlds?: Array<{ worldKey: string; worldLabel: string; count: number }>;
      config: any;
      error?: string;
    }>;
    clearChatHistory: (worldKey?: string) => Promise<{ success: boolean }>;
    updateChatConfig: (patch: any) => Promise<{ success: boolean; config: any }>;
    onChatMessage: (callback: (entry: any) => void) => () => void;
    onWorldContextChanged: (callback: (ctx: any) => void) => () => void;
    getWaypoints: (options?: { worldKey?: string; subWorldId?: string }) => Promise<{
      success: boolean;
      activeScope?: { inWorld: boolean; worldKey: string; worldLabel: string; scopeKind: string; xaeroDirHint: string };
      selectedWorldKey?: string;
      selectedSubWorldId?: string;
      availableScopes?: Array<{ worldKey: string; label: string; kind: string; count: number; xaeroWorldDir?: string }>;
      waypoints: any[];
      waypointHud: any;
      xaeroDetected: boolean;
      xaeroFileCount: number;
      xaeroWorldGroups?: any[];
      matchedXaeroGroup?: any;
    }>;
    upsertWaypoint: (entry: any) => Promise<{ success: boolean; waypoints: any[]; saved: any }>;
    deleteWaypoint: (id: string, worldKey?: string) => Promise<{ success: boolean; waypoints: any[]; waypointHud: any }>;
    setWaypointHudConfig: (patch: any) => Promise<{ success: boolean; waypointHud: any }>;
    importXaeroWaypoints: (options?: { worldKey?: string; xaeroWorldDir?: string; xaeroSubWorldFile?: string }) => Promise<{
      success: boolean;
      importedCount: number;
      totalCount: number;
      waypoints: any[];
      xaeroDetected: boolean;
      matchedWorldDir?: string | null;
      error?: string;
    }>;
    exportXaeroWaypoints: (options?: { worldKey?: string; xaeroWorldDir?: string; xaeroSubWorldFile?: string }) => Promise<{
      success: boolean;
      exportedCount: number;
      targetDir?: string;
      fileName?: string;
      error?: string;
    }>;
    onWaypointsChanged: (callback: (payload: any) => void) => () => void;
  };
  perfHub: {
    runLagScan: () => Promise<{ success: boolean; connected: boolean; scan?: any; error?: string }>;
    runSparkCommand: (command: string) => Promise<{ success: boolean; error?: string }>;
  };
  flashback: {
    getState: () => Promise<{ success: boolean; connected: boolean; state: any }>;
    action: (payload: any) => Promise<{ success: boolean; state?: any; error?: string }>;
    listReplays: () => Promise<{ success: boolean; replaysDir: string; replays: any[] }>;
    openReplaysFolder: () => Promise<{ success: boolean; dir?: string; error?: string }>;
    revealReplay: (fileName: string) => Promise<{ success: boolean; error?: string }>;
    deleteReplay: (fileName: string) => Promise<{ success: boolean; error?: string }>;
    onStateChanged: (callback: (state: any) => void) => () => void;
  };
  companion: {
    getStatus: () => Promise<{
      installed: boolean;
      installedFile?: string;
      compatible: boolean;
      instanceName?: string;
      instanceVersion?: string;
      instanceLoader?: string;
      recommendedTarget: {
        id: string;
        mcVersion: string;
        loader: string;
        modVersion: string;
        fileName: string;
        source: 'bundled' | 'github';
        supportedVersionNote: string;
      } | null;
      availableTargets: Array<{
        id: string;
        mcVersion: string;
        loader: string;
        modVersion: string;
        fileName: string;
        source: 'bundled' | 'github';
        supportedVersionNote: string;
      }>;
      source: 'github' | 'bundled' | 'none';
      appVersion: string;
      onboardingDismissed: boolean;
    }>;
    install: (targetId?: string) => Promise<{ success: boolean; fileName?: string; installedPath?: string; error?: string }>;
    exportZip: (targetId?: string) => Promise<{ success: boolean; canceled?: boolean; zipPath?: string; fileName?: string; error?: string }>;
    dismissOnboarding: () => Promise<{ success: boolean }>;
  };
  app: {
    getDesktopSettings: () => Promise<{
      overlayEnabled?: boolean;
      minimizeToTray: boolean;
      hibernateOnPlay: boolean;
      preferNativeOverlay: boolean;
      overlayRenderMode?: 'auto' | 'native' | 'osr';
      overlayIdleUnloadSec?: 0 | 30 | 60;
      blurMode?: 'auto' | 'reduced' | 'full';
      litematicaDefaultMode?: '2d' | '3d' | 'list';
      world3dLyricsEnabled?: boolean;
      smtcSyncMode?: 'persistent' | 'on-demand' | 'off';
      screenshotWatcherEnabled?: boolean;
      compat?: any;
      powerProfile: 'eco' | 'balanced' | 'high-end' | 'custom';
      powerProfileSource: 'auto' | 'manual';
      overlayKeybind: { key: string; shift: boolean; ctrl: boolean; alt: boolean };
      companionOnboardingDismissedVersion?: string;
    }>;
    getHardwareProfile: () => Promise<{
      totalRamGb: number;
      gpuNames: string[];
      hasDiscreteGpu: boolean;
      recommendedProfile: 'eco' | 'balanced' | 'high-end';
      reason: string;
    } | null>;
    setPowerProfile: (profile: 'eco' | 'balanced' | 'high-end' | 'custom') => Promise<{ settings: any; status: any }>;
    updatePowerCompatSettings: (patch: Record<string, unknown>) => Promise<{ settings: any; status: any }>;
    setHibernateOnPlay: (enabled: boolean) => Promise<any>;
    setPreferNativeOverlay: (enabled: boolean) => Promise<{ settings: any; status: any }>;
    setMinimizeToTray: (enabled: boolean) => Promise<{
      minimizeToTray: boolean;
      overlayKeybind: { key: string; shift: boolean; ctrl: boolean; alt: boolean };
    }>;
    setLanguage: (lang: 'en' | 'id') => Promise<any>;
    showMainWindow: () => Promise<{ success: boolean }>;
    hideTrayMenu: () => Promise<{ success: boolean }>;
    quit: () => Promise<{ success: boolean }>;
    onSettingsChanged: (
      callback: (settings: any) => void
    ) => () => void;
  };
}

const api: DesktopAPI = {
  utils: {
    getPathForFile: (file: File): string => {
      try {
        if (webUtils && typeof webUtils.getPathForFile === 'function') {
          return webUtils.getPathForFile(file);
        }
      } catch (err) {
        console.warn('Failed to get path via webUtils:', err);
      }
      return (file as any).path || '';
    },
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  },
  instances: {
    getAll: () => ipcRenderer.invoke('instances:getAll'),
    getStatus: () => ipcRenderer.invoke('instances:getStatus'),
    setActive: (id: string) => ipcRenderer.invoke('instances:setActive', id),
    scanAll: () => ipcRenderer.invoke('instances:scanAll'),
    deepScanDrives: () => ipcRenderer.invoke('instances:deepScanDrives'),
    browseFolder: () => ipcRenderer.invoke('instances:browseFolder'),
    openFolder: (targetPath?: string) => ipcRenderer.invoke('instances:openFolder', targetPath),
    switchMode: (mode: 'default' | 'modpack', containerName?: string) =>
      ipcRenderer.invoke('instances:switchMode', mode, containerName),
    getContainers: () => ipcRenderer.invoke('instances:getContainers'),
    setContainerType: (containerDir: string, type: 'loadmoder' | 'tlmods') =>
      ipcRenderer.invoke('instances:setContainerType', containerDir, type),
    switchVersionAndLoader: (loader: string, gameVersion: string) =>
      ipcRenderer.invoke('instances:switchVersionAndLoader', loader, gameVersion),
    updateConfig: (instanceId: string, updates: { name?: string; loader?: string; gameVersion?: string }) =>
      ipcRenderer.invoke('instances:updateConfig', instanceId, updates),
    delete: (id: string) => ipcRenderer.invoke('instances:delete', id),
    updateCustomPaths: (instanceId: string, paths: { modsDir?: string; resourcepacksDir?: string; shaderpacksDir?: string; modpacksDir?: string }) =>
      ipcRenderer.invoke('instances:updateCustomPaths', instanceId, paths),
    selectFolder: (title?: string) => ipcRenderer.invoke('instances:selectFolder', title),
    onChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('instances:changed', listener);
      return () => {
        ipcRenderer.removeListener('instances:changed', listener);
      };
    },
  },
  minecraft: {
    getVersions: () => ipcRenderer.invoke('minecraft:getVersions'),
  },
  baseline: {
    getStatus: () => ipcRenderer.invoke('baseline:getStatus'),
    restore: () => ipcRenderer.invoke('baseline:restore'),
  },
  mods: {
    list: (customDir?: string, includeSubfolders?: boolean) =>
      ipcRenderer.invoke('mods:list', customDir, includeSubfolders),
    listPacks: (type: 'shaderpacks' | 'resourcepacks') => ipcRenderer.invoke('mods:listPacks', type),
    toggle: (fileName: string, enable: boolean, customDir?: string) =>
      ipcRenderer.invoke('mods:toggle', fileName, enable, customDir),
    remove: (fileName: string, prune?: boolean, customDir?: string, type?: 'mod' | 'shader' | 'resourcepack') =>
      ipcRenderer.invoke('mods:remove', fileName, prune, customDir, type),
    checkUpdates: (includeSubfolders?: boolean) => ipcRenderer.invoke('mods:checkUpdates', includeSubfolders),
    applyUpdate: (currentFile: string) => ipcRenderer.invoke('mods:applyUpdate', currentFile),
    applyAllUpdates: (includeSubfolders?: boolean) => ipcRenderer.invoke('mods:applyAllUpdates', includeSubfolders),
    getInstalledIndex: () => ipcRenderer.invoke('mods:getInstalledIndex'),
    installDroppedFiles: (filePaths: string[]) =>
      ipcRenderer.invoke('mods:installDroppedFiles', filePaths),
    installDroppedBuffers: (files: Array<{ name: string; buffer: Uint8Array }>) =>
      ipcRenderer.invoke('mods:installDroppedBuffers', files),
    installDroppedUrl: (url: string) =>
      ipcRenderer.invoke('mods:installDroppedUrl', url),
    onChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('mods:changed', listener);
      return () => {
        ipcRenderer.removeListener('mods:changed', listener);
      };
    },
  },
  modrinth: {
    search: (query: string, filter) => ipcRenderer.invoke('modrinth:search', query, filter),
    getProject: (slugOrId: string) => ipcRenderer.invoke('modrinth:getProject', slugOrId),
    getVersions: (slugOrId: string, filter) => ipcRenderer.invoke('modrinth:getVersions', slugOrId, filter),
    install: (slugOrId: string, options) => ipcRenderer.invoke('modrinth:install', slugOrId, options),
    installLocalMrpack: (filePath?: string, options?: any) =>
      ipcRenderer.invoke('modrinth:installLocalMrpack', filePath, options),
  },
  modpack: {
    resolveContainer: (loader?: string, gameVersion?: string) =>
      ipcRenderer.invoke('modpack:resolveContainer', loader, gameVersion),
    inspect: (filePath: string) => ipcRenderer.invoke('modpack:inspect', filePath),
    listProfiles: () => ipcRenderer.invoke('modpack:listProfiles'),
    switchProfile: (profileId: string) => ipcRenderer.invoke('modpack:switchProfile', profileId),
    disableActive: () => ipcRenderer.invoke('modpack:disableActive'),
    removeProfile: (profileId: string) => ipcRenderer.invoke('modpack:removeProfile', profileId),
    manualSaveProfile: () => ipcRenderer.invoke('modpack:manualSaveProfile'),
    export: (options) => ipcRenderer.invoke('modpack:export', options),
  },
  snapshots: {
    list: () => ipcRenderer.invoke('snapshots:list'),
    create: (note?: string) => ipcRenderer.invoke('snapshots:create', note),
    restore: (snapshotId: string) => ipcRenderer.invoke('snapshots:restore', snapshotId),
    delete: (snapshotId: string) => ipcRenderer.invoke('snapshots:delete', snapshotId),
    saveCurrent: () => ipcRenderer.invoke('snapshots:saveCurrent'),
    switchProfile: (loader: string, gameVersion: string) =>
      ipcRenderer.invoke('snapshots:switchProfile', loader, gameVersion),
  },
  logs: {
    analyze: () => ipcRenderer.invoke('logs:analyze'),
    getLatestLog: () => ipcRenderer.invoke('logs:getLatestLog'),
  },
  bisect: {
    status: (customDir?: string) => ipcRenderer.invoke('bisect:status', customDir),
    step: (action: 'start' | 'good' | 'bad' | 'reset', customDir?: string) =>
      ipcRenderer.invoke('bisect:step', action, customDir),
  },
  downloads: {
    onProgress: (callback: (payload: DownloadProgressPayload) => void) => {
      const listener = (_event: any, data: DownloadProgressPayload) => callback(data);
      ipcRenderer.on('download:progress', listener);
      return () => {
        ipcRenderer.removeListener('download:progress', listener);
      };
    },
  },
  dialog: {
    selectMrpack: () => ipcRenderer.invoke('dialog:selectMrpack'),
  },
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    checkCached: (fileName: string, expectedSha256?: string, expectedSize?: number, expectedSha512?: string) =>
      ipcRenderer.invoke('updater:checkCached', fileName, expectedSha256, expectedSize, expectedSha512),
    download: (assetUrl: string, fileName: string, expectedSha256?: string, expectedSize?: number, expectedSha512?: string) =>
      ipcRenderer.invoke('updater:download', assetUrl, fileName, expectedSha256, expectedSize, expectedSha512),
    install: (filePath: string, silent?: boolean) =>
      ipcRenderer.invoke('updater:install', filePath, silent),
    onProgress: (callback: (payload: UpdateProgressPayload) => void) => {
      const listener = (_event: any, data: UpdateProgressPayload) => callback(data);
      ipcRenderer.on('updater:progress', listener);
      return () => {
        ipcRenderer.removeListener('updater:progress', listener);
      };
    },
  },
  overlay: {
    getStatus: () => ipcRenderer.invoke('overlay:getStatus'),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke('overlay:setEnabled', enabled),
    setPauseOnOpen: (enabled: boolean) => ipcRenderer.invoke('overlay:setPauseOnOpen', enabled),
    setScale: (scale: number) => ipcRenderer.invoke('overlay:setScale', scale),
    setKeybind: (keybind) => ipcRenderer.invoke('overlay:setKeybind', keybind),
    setHudConfig: (hudConfig) => ipcRenderer.invoke('overlay:setHudConfig', hudConfig),
    setPrivacyGuard: (config) => ipcRenderer.invoke('overlay:setPrivacyGuard', config),
    setPerformanceMode: (config) => ipcRenderer.invoke('overlay:setPerformanceMode', config),
    setRadialConfig: (config) => ipcRenderer.invoke('overlay:setRadialConfig', config),
    beginCleanCapture: (options) => ipcRenderer.invoke('overlay:beginCleanCapture', options),
    endCleanCapture: (options) => ipcRenderer.invoke('overlay:endCleanCapture', options),
    close: () => ipcRenderer.invoke('overlay:close'),
    relaunchMinecraft: () => ipcRenderer.invoke('overlay:relaunchMinecraft'),
    cancelPendingOp: (idOrFileName: string) => ipcRenderer.invoke('overlay:cancelPendingOp', idOrFileName),
    getJbrStatus: (mcVersion?: string) => ipcRenderer.invoke('overlay:getJbrStatus', mcVersion),
    setEnhancedHotSwap: (enabled: boolean) => ipcRenderer.invoke('overlay:setEnhancedHotSwap', enabled),
    installJbr: (options?: { mcVersion?: string; switchNow?: boolean }) =>
      ipcRenderer.invoke('overlay:installJbr', options),
    triggerAssetReload: (assetType: 'shader' | 'resourcepack' | 'all') =>
      ipcRenderer.invoke('overlay:triggerAssetReload', assetType),
    dispatchModAction: (action) => ipcRenderer.invoke('overlay:dispatchModAction', action),
    onStatusChanged: (callback: (status: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('overlay:statusChanged', listener);
      return () => {
        ipcRenderer.removeListener('overlay:statusChanged', listener);
      };
    },
    onTelemetry: (callback: (telemetry: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('overlay:telemetry', listener);
      return () => {
        ipcRenderer.removeListener('overlay:telemetry', listener);
      };
    },
    onRadialState: (callback: (state: { open: boolean; execute?: boolean; updatedAt: string }) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('overlay:radialState', listener);
      return () => {
        ipcRenderer.removeListener('overlay:radialState', listener);
      };
    },
    onRadialAction: (callback: (action: string) => void) => {
      const listener = (_event: any, action: string) => callback(action);
      ipcRenderer.on('overlay:radialAction', listener);
      return () => {
        ipcRenderer.removeListener('overlay:radialAction', listener);
      };
    },
  },
  media: {
    getSettings: () => ipcRenderer.invoke('media:getSettings'),
    updateSettings: (recorder) => ipcRenderer.invoke('media:updateSettings', recorder),
    getCaptureSources: (options) => ipcRenderer.invoke('media:getCaptureSources', options),
    getRecorderState: () => ipcRenderer.invoke('media:getRecorderState'),
    dispatchRecorderCommand: (command) => ipcRenderer.invoke('media:dispatchRecorderCommand', command),
    reportRecorderState: (state) => ipcRenderer.invoke('media:reportRecorderState', state),
    reportRecorderResult: (result) => ipcRenderer.invoke('media:reportRecorderResult', result),
    onRecorderCommand: (callback: (command: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('media:recorderCommand', listener);
      return () => {
        ipcRenderer.removeListener('media:recorderCommand', listener);
      };
    },
    onRecorderStateChanged: (callback: (state: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('media:recorderStateChanged', listener);
      return () => {
        ipcRenderer.removeListener('media:recorderStateChanged', listener);
      };
    },
    onRecorderResult: (callback: (result: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('media:recorderResult', listener);
      return () => {
        ipcRenderer.removeListener('media:recorderResult', listener);
      };
    },
    startStream: (payload) => ipcRenderer.invoke('media:startStream', payload),
    appendStreamChunk: (payload) => ipcRenderer.invoke('media:appendStreamChunk', payload),
    finishStream: (streamId) => ipcRenderer.invoke('media:finishStream', streamId),
    abortStream: (streamId) => ipcRenderer.invoke('media:abortStream', streamId),
    saveRecording: (payload) => ipcRenderer.invoke('media:saveRecording', payload),
    openRecordingsFolder: (customDir?: string) => ipcRenderer.invoke('media:openRecordingsFolder', customDir),
  },
  obs: {
    getSettings: () => ipcRenderer.invoke('obs:getSettings'),
    connect: (cfg) => ipcRenderer.invoke('obs:connect', cfg),
    disconnect: () => ipcRenderer.invoke('obs:disconnect'),
    action: (action) => ipcRenderer.invoke('obs:action', action),
    setScene: (sceneName: string) => ipcRenderer.invoke('obs:setScene', sceneName),
    onStatusChanged: (callback: (status: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('obs:statusChanged', listener);
      return () => {
        ipcRenderer.removeListener('obs:statusChanged', listener);
      };
    },
  },
  screenshots: {
    list: (options) => ipcRenderer.invoke('screenshots:list', options),
    readDataUrl: (fileName: string) => ipcRenderer.invoke('screenshots:readDataUrl', fileName),
    copyToClipboard: (fileName: string) => ipcRenderer.invoke('screenshots:copyToClipboard', fileName),
    delete: (fileName: string) => ipcRenderer.invoke('screenshots:delete', fileName),
    openFolder: () => ipcRenderer.invoke('screenshots:openFolder'),
    onAdded: (callback: (item: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('media:screenshotAdded', listener);
      return () => {
        ipcRenderer.removeListener('media:screenshotAdded', listener);
      };
    },
  },
  streamChat: {
    getState: () => ipcRenderer.invoke('streamChat:getState'),
    updateSettings: (cfg) => ipcRenderer.invoke('streamChat:updateSettings', cfg),
    connectTwitch: (channel: string) => ipcRenderer.invoke('streamChat:connectTwitch', channel),
    disconnectTwitch: () => ipcRenderer.invoke('streamChat:disconnectTwitch'),
    connectYouTube: (urlOrId: string) => ipcRenderer.invoke('streamChat:connectYouTube', urlOrId),
    disconnectYouTube: () => ipcRenderer.invoke('streamChat:disconnectYouTube'),
    stopAll: () => ipcRenderer.invoke('streamChat:stopAll'),
    clearMessages: () => ipcRenderer.invoke('streamChat:clearMessages'),
    onMessage: (callback: (msg: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('streamChat:message', listener);
      return () => {
        ipcRenderer.removeListener('streamChat:message', listener);
      };
    },
    onStatusChanged: (callback: (status: any) => void) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('streamChat:statusChanged', listener);
      return () => {
        ipcRenderer.removeListener('streamChat:statusChanged', listener);
      };
    },
  },
  gameHub: {
    listRuntimeMods: () => ipcRenderer.invoke('gameHub:listRuntimeMods'),
    getModIcons: () => ipcRenderer.invoke('gameHub:getModIcons'),
    openModConfigScreen: (modId: string) => ipcRenderer.invoke('gameHub:openModConfigScreen', modId),
    listConfigFiles: (modId?: string) => ipcRenderer.invoke('gameHub:listConfigFiles', modId),
    readConfigFile: (relPath: string) => ipcRenderer.invoke('gameHub:readConfigFile', relPath),
    saveConfigFile: (relPath: string, content: string) =>
      ipcRenderer.invoke('gameHub:saveConfigFile', relPath, content),
    restoreConfigBackup: (relPath: string) => ipcRenderer.invoke('gameHub:restoreConfigBackup', relPath),
    getShaderState: () => ipcRenderer.invoke('gameHub:getShaderState'),
    getShaderPackOptions: (packName: string) => ipcRenderer.invoke('gameHub:getShaderPackOptions', packName),
    applyShaderSettings: (payload: any) => ipcRenderer.invoke('gameHub:applyShaderSettings', payload),
    listResourcePacks: () => ipcRenderer.invoke('gameHub:listResourcePacks'),
    applyResourcePacks: (selectedIds: string[]) => ipcRenderer.invoke('gameHub:applyResourcePacks', selectedIds),
    listSchematics: () => ipcRenderer.invoke('gameHub:listSchematics'),
    loadSchematic: (relPath: string) => ipcRenderer.invoke('gameHub:loadSchematic', relPath),
    saveSchematicChecklist: (schematicKey: string, checklist: Record<string, boolean>) =>
      ipcRenderer.invoke('gameHub:saveSchematicChecklist', schematicKey, checklist),
    openSchematicsFolder: () => ipcRenderer.invoke('gameHub:openSchematicsFolder'),
    listKeybinds: () => ipcRenderer.invoke('gameHub:listKeybinds'),
    rebindKey: (payload: any) => ipcRenderer.invoke('gameHub:rebindKey', payload),
    openControlsScreen: () => ipcRenderer.invoke('gameHub:openControlsScreen'),
  },
  socialHub: {
    getSvcState: () => ipcRenderer.invoke('socialHub:getSvcState'),
    svcAction: (payload: any) => ipcRenderer.invoke('socialHub:svcAction', payload),
    setVoiceHudConfig: (patch: any) => ipcRenderer.invoke('socialHub:setVoiceHudConfig', patch),
    onSvcStateChanged: (callback: (state: any) => void) => {
      const listener = (_event: any, state: any) => callback(state);
      ipcRenderer.on('socialHub:svcStateChanged', listener);
      return () => ipcRenderer.removeListener('socialHub:svcStateChanged', listener);
    },
    getMusicState: (forceRefresh?: boolean) => ipcRenderer.invoke('socialHub:getMusicState', forceRefresh),
    updateMusicSettings: (patch: any) => ipcRenderer.invoke('socialHub:updateMusicSettings', patch),
    setMusicHudConfig: (patch: any) => ipcRenderer.invoke('socialHub:setMusicHudConfig', patch),
    pushLocalMusicHud: (state: any) => ipcRenderer.invoke('socialHub:pushLocalMusicHud', state),
    getTrackLyrics: (title: string, artist: string, durationSec?: number, forceRefresh?: boolean) =>
      ipcRenderer.invoke('socialHub:getTrackLyrics', title, artist, durationSec, forceRefresh),
    pickMusicFolder: () => ipcRenderer.invoke('socialHub:pickMusicFolder'),
    setMusicPlaybackState: (playing: boolean, autoMuteGameMusic?: boolean) =>
      ipcRenderer.invoke('socialHub:setMusicPlaybackState', playing, autoMuteGameMusic),
    setMusicTabOpen: (open: boolean) => ipcRenderer.invoke('socialHub:setMusicTabOpen', open),
    getSmtcNowPlaying: () => ipcRenderer.invoke('socialHub:getSmtcNowPlaying'),
    onSmtcUpdated: (callback: (snap: any) => void) => {
      const listener = (_event: any, snap: any) => callback(snap);
      ipcRenderer.on('socialHub:smtcUpdated', listener);
      return () => ipcRenderer.removeListener('socialHub:smtcUpdated', listener);
    },
    smtcCommand: (action: 'toggle' | 'play' | 'pause' | 'next' | 'previous') =>
      ipcRenderer.invoke('socialHub:smtcCommand', action),
    getSmtcVolume: (appId: string) => ipcRenderer.invoke('socialHub:getSmtcVolume', appId),
    setSmtcVolume: (appId: string, volume0to1?: number, muted?: boolean) =>
      ipcRenderer.invoke('socialHub:setSmtcVolume', appId, volume0to1, muted),
  },
  worldHub: {
    getServerInfo: () => ipcRenderer.invoke('worldHub:getServerInfo'),
    getChatHistory: (worldKey?: string) => ipcRenderer.invoke('worldHub:getChatHistory', worldKey),
    clearChatHistory: (worldKey?: string) => ipcRenderer.invoke('worldHub:clearChatHistory', worldKey),
    updateChatConfig: (patch: any) => ipcRenderer.invoke('worldHub:updateChatConfig', patch),
    onChatMessage: (callback: (entry: any) => void) => {
      const listener = (_event: any, entry: any) => callback(entry);
      ipcRenderer.on('worldHub:chatMessage', listener);
      return () => ipcRenderer.removeListener('worldHub:chatMessage', listener);
    },
    onWorldContextChanged: (callback: (ctx: any) => void) => {
      const listener = (_event: any, ctx: any) => callback(ctx);
      ipcRenderer.on('worldHub:worldContextChanged', listener);
      return () => ipcRenderer.removeListener('worldHub:worldContextChanged', listener);
    },
    getWaypoints: (options?: { worldKey?: string; subWorldId?: string }) =>
      ipcRenderer.invoke('worldHub:getWaypoints', options),
    upsertWaypoint: (entry: any) => ipcRenderer.invoke('worldHub:upsertWaypoint', entry),
    deleteWaypoint: (id: string, worldKey?: string) => ipcRenderer.invoke('worldHub:deleteWaypoint', id, worldKey),
    setWaypointHudConfig: (patch: any) => ipcRenderer.invoke('worldHub:setWaypointHudConfig', patch),
    importXaeroWaypoints: (options?: { worldKey?: string; xaeroWorldDir?: string; xaeroSubWorldFile?: string }) =>
      ipcRenderer.invoke('worldHub:importXaeroWaypoints', options),
    exportXaeroWaypoints: (options?: { worldKey?: string; xaeroWorldDir?: string; xaeroSubWorldFile?: string }) =>
      ipcRenderer.invoke('worldHub:exportXaeroWaypoints', options),
    onWaypointsChanged: (callback: (payload: any) => void) => {
      const listener = (_event: any, payload: any) => callback(payload);
      ipcRenderer.on('worldHub:waypointsChanged', listener);
      return () => ipcRenderer.removeListener('worldHub:waypointsChanged', listener);
    },
  },
  perfHub: {
    runLagScan: () => ipcRenderer.invoke('perfHub:runLagScan'),
    runSparkCommand: (command: string) => ipcRenderer.invoke('perfHub:runSparkCommand', command),
  },
  flashback: {
    getState: () => ipcRenderer.invoke('flashback:getState'),
    action: (payload: any) => ipcRenderer.invoke('flashback:action', payload),
    listReplays: () => ipcRenderer.invoke('flashback:listReplays'),
    openReplaysFolder: () => ipcRenderer.invoke('flashback:openReplaysFolder'),
    revealReplay: (fileName: string) => ipcRenderer.invoke('flashback:revealReplay', fileName),
    deleteReplay: (fileName: string) => ipcRenderer.invoke('flashback:deleteReplay', fileName),
    onStateChanged: (callback: (state: any) => void) => {
      const listener = (_event: any, state: any) => callback(state);
      ipcRenderer.on('flashback:stateChanged', listener);
      return () => ipcRenderer.removeListener('flashback:stateChanged', listener);
    },
  },
  companion: {
    getStatus: () => ipcRenderer.invoke('companion:getStatus'),
    install: (targetId?: string) => ipcRenderer.invoke('companion:install', targetId),
    exportZip: (targetId?: string) => ipcRenderer.invoke('companion:exportZip', targetId),
    dismissOnboarding: () => ipcRenderer.invoke('companion:dismissOnboarding'),
  },
  app: {
    getDesktopSettings: () => ipcRenderer.invoke('app:getDesktopSettings'),
    getHardwareProfile: () => ipcRenderer.invoke('app:getHardwareProfile'),
    setPowerProfile: (profile) => ipcRenderer.invoke('app:setPowerProfile', profile),
    updatePowerCompatSettings: (patch) => ipcRenderer.invoke('app:updatePowerCompatSettings', patch),
    setHibernateOnPlay: (enabled: boolean) => ipcRenderer.invoke('app:setHibernateOnPlay', enabled),
    setPreferNativeOverlay: (enabled: boolean) => ipcRenderer.invoke('app:setPreferNativeOverlay', enabled),
    setMinimizeToTray: (enabled: boolean) => ipcRenderer.invoke('app:setMinimizeToTray', enabled),
    setLanguage: (lang: 'en' | 'id') => ipcRenderer.invoke('app:setLanguage', lang),
    showMainWindow: () => ipcRenderer.invoke('app:showMainWindow'),
    hideTrayMenu: () => ipcRenderer.invoke('app:hideTrayMenu'),
    quit: () => ipcRenderer.invoke('app:quit'),
    onSettingsChanged: (callback) => {
      const listener = (_event: any, data: any) => callback(data);
      ipcRenderer.on('app:settingsChanged', listener);
      return () => {
        ipcRenderer.removeListener('app:settingsChanged', listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('api', api);
