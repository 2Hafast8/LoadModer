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
      minimizeToTray: boolean;
      overlayKeybind: { key: string; shift: boolean; ctrl: boolean; alt: boolean };
      companionOnboardingDismissedVersion?: string;
    }>;
    setMinimizeToTray: (enabled: boolean) => Promise<{
      minimizeToTray: boolean;
      overlayKeybind: { key: string; shift: boolean; ctrl: boolean; alt: boolean };
    }>;
    showMainWindow: () => Promise<{ success: boolean }>;
    hideTrayMenu: () => Promise<{ success: boolean }>;
    quit: () => Promise<{ success: boolean }>;
    onSettingsChanged: (
      callback: (settings: {
        minimizeToTray: boolean;
        overlayKeybind: { key: string; shift: boolean; ctrl: boolean; alt: boolean };
      }) => void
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
  },
  companion: {
    getStatus: () => ipcRenderer.invoke('companion:getStatus'),
    install: (targetId?: string) => ipcRenderer.invoke('companion:install', targetId),
    exportZip: (targetId?: string) => ipcRenderer.invoke('companion:exportZip', targetId),
    dismissOnboarding: () => ipcRenderer.invoke('companion:dismissOnboarding'),
  },
  app: {
    getDesktopSettings: () => ipcRenderer.invoke('app:getDesktopSettings'),
    setMinimizeToTray: (enabled: boolean) => ipcRenderer.invoke('app:setMinimizeToTray', enabled),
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
