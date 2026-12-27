import { ipcMain, BrowserWindow, dialog, shell, clipboard, nativeImage } from 'electron';
import path from 'node:path';
import os from 'node:os';
import { lstat, readdir, stat, rm, mkdir, readFile, copyFile, writeFile } from 'node:fs/promises';
import { USER_AGENT } from '../../constants.js';
import { instanceConfig } from '../../core/instance/config.js';
import { instanceDetector, detectLauncherFromPath, detectLauncherFromFolder } from '../../core/instance/detector.js';
import { getLauncherCapabilities, isLoadModerModpackContainerName, type InstanceContext } from '../../core/instance/capabilities.js';
import { toggleModFile } from '../../core/instance/modToggle.js';
import { scanModFiles, resolveModPathSafe } from '../../core/instance/modScanner.js';
import { BisectRunner } from '../../core/troubleshoot/bisect.js';
import { logAnalyzer } from '../../core/troubleshoot/logAnalyzer.js';
import { modpackExporter } from '../../core/modpack/exporter.js';
import { modrinthClient } from '../../api/client.js';
import { DependencyGraph } from '../../core/dependency/graph.js';
import { resolveAndInstallDependencies } from '../../core/dependency/resolver.js';
import { formatBytes } from '../../utils/format.js';
import { hashFile } from '../../utils/crypto.js';
import { findMinecraftDirs, listLocalDrives, resolveManualMinecraftPath } from '../../core/instance/driveScanner.js';
import { ModpackUnpacker } from '../../core/modpack/unpacker.js';
import { registerMrpackFilesToGraph } from '../../core/modpack/mrpackMetadata.js';
import { ModpackProfileManager } from '../../core/modpack/profileManager.js';
import { BaselineManager } from '../../core/modpack/baselineManager.js';
import { profileSnapshotManager } from '../../core/profile/snapshotManager.js';
import { getMinecraftReleaseVersions, FALLBACK_MINECRAFT_VERSIONS } from '../../core/minecraft/versions.js';
import { ModsWatcher } from '../../core/watcher/modsWatcher.js';
import { InstalledAssetsIndex } from '../../core/instance/installedIndex.js';
import { installLocalFiles } from '../../core/instance/localInstaller.js';
import { isTrueUpdate } from '../../utils/versionCompare.js';
import { desktopUpdater } from './updaterService.js';
import { desktopOverlayService } from '../overlay/service.js';
import { minecraftRelaunchManager } from '../overlay/relaunchManager.js';
import { obsWebSocketClient } from '../overlay/obsClient.js';
import {
  deleteScreenshotSafe,
  listScreenshotsInDir,
  readScreenshotDataUrl,
  resolveScreenshotPathSafe,
  screenshotWatcherService,
} from '../overlay/screenshotService.js';
import {
  abortAllMediaFileStreams,
  abortMediaFileStream,
  appendMediaFileChunk,
  finishMediaFileStream,
  getDefaultRecordingsDir,
  getRecorderRuntimeState,
  listCaptureSources,
  saveMediaBufferToDisk,
  setRecorderRuntimeState,
  startMediaFileStream,
  type RecorderCommandPayload,
  type RecorderResultPayload,
  type RecorderRuntimeSnapshot,
} from '../overlay/mediaService.js';
import { streamChatService } from '../overlay/streamChatService.js';
import {
  clearMusicLibraryCache,
  scanMusicFolders,
} from '../overlay/musicLibraryService.js';
import {
  getWindowsSmtcAppVolume,
  getWindowsSmtcNowPlaying,
  persistentSmtcWatcher,
  sendWindowsSmtcCommand,
  setWindowsSmtcAppVolume,
  type SmtcCommandAction,
} from '../overlay/windowsSmtcService.js';
import { fetchTrackLyrics } from '../overlay/lyricsService.js';
import {
  deleteWaypointAtomic,
  discoverXaeroWaypointFiles,
  exportWaypointsToXaeroAtomic,
  filterWaypointsByScope,
  importXaeroWaypoints,
  loadWaypoints,
  matchXaeroGroupForScope,
  normalizeWaypointDimension,
  upsertWaypointAtomic,
} from '../overlay/waypointService.js';
import type {
  FlashbackActionPayload,
  MusicHudSyncPayload,
  SvcActionPayload,
  WaypointEntry,
} from '../overlay/protocol.js';
import {
  deleteFlashbackReplay,
  listFlashbackReplays,
  resolveFlashbackReplaysDir,
  resolveSafeReplayPath,
} from '../overlay/flashbackService.js';
import {
  listModConfigFiles,
  readModConfigFile,
  restoreModConfigBackup,
  saveModConfigFileAtomic,
} from '../overlay/modConfigService.js';
import { getInstalledModIcons } from '../overlay/modIconService.js';
import {
  parseShaderPackOptions,
  readActiveShaderState,
  saveShaderSettingsAtomic,
  type ShaderStackType,
} from '../overlay/shaderSettingsService.js';
import {
  listResourcePacksOffline,
  saveResourcePacksOfflineAtomic,
} from '../overlay/resourcePackService.js';
import {
  listSchematicsInInstance,
  loadParsedSchematic,
  loadSchematicChecklist,
  saveSchematicChecklistAtomic,
} from '../overlay/schematicService.js';
import {
  analyzeKeybindConflicts,
  readKeybindsOffline,
} from '../overlay/keybindService.js';
import {
  getJbrRuntimeStatus,
  installJbrRuntime,
  resolveJbrMajorForMcVersion,
} from '../overlay/jbrRuntimeManager.js';
import {
  exportCompanionModZip,
  getCompanionModStatus,
  installCompanionModToInstance,
  listHybridCompanionArtifacts,
} from './companionModService.js';
import {
  applyPowerProfilePreset,
  getCachedDesktopSettings,
  getCachedHardwareProfile,
  isDesktopSettingsLoaded,
  loadDesktopSettings,
  mainTr,
  normalizeChatHistoryConfig,
  normalizeCompatSettings,
  normalizeHudPinConfig,
  normalizeLitematicaDefaultMode,
  normalizeMusicHudConfig,
  normalizeObsSettings,
  normalizeOverlayBlurMode,
  normalizeOverlayIdleUnloadSec,
  normalizeOverlayKeybind,
  normalizeOverlayRenderModePreference,
  normalizePerformanceModeConfig,
  normalizePowerProfileId,
  normalizePrivacyGuardConfig,
  normalizeRadialWheelConfig,
  normalizeRecorderSettings,
  normalizeSmtcSyncMode,
  normalizeStreamChatSettings,
  normalizeWaypointHudConfig,
  syncSharedOverlayConfig,
  updateDesktopSettings,
} from './desktopSettings.js';
import { APP_VERSION } from '../../constants.js';
import { assertMinecraftNotRunning } from '../../core/instance/processGuard.js';
import pLimit from 'p-limit';
import type { LauncherType, LoaderType, MinecraftInstance } from '../../types/instance.js';
import type { SearchIndex } from '../../api/client.js';
import type { ModVersion, VersionType } from '../../types/modrinth.js';

let activeWatcher: ModsWatcher | null = null;

const MAX_DROPPED_FILE_BYTES = 256 * 1024 * 1024;
const PROFILE_ID_RE = /^[a-zA-Z0-9_-]+$/;

export function isSameModJarDuplicate(jarFileName: string, slug: string): boolean {
  if (!jarFileName || !slug) return false;
  if (!jarFileName.toLowerCase().endsWith('.jar')) return false;
  const stem = jarFileName.slice(0, -4);
  const slugTokens = slug
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (slugTokens.join('').length < 3) return false;
  const slugPattern = slugTokens
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[-_.]?');
  // Require a version/loader delimiter + digit immediately after the slug so addons (e.g. sodium-extra) never match.
  const re = new RegExp(
    `^${slugPattern}[-_+.](?:(?:fabric|neoforge|forge|quilt|mc|v)[-_+.]?)*\\d`,
    'i'
  );
  return re.test(stem);
}

export async function cleanupAllIpcBackgroundServices(): Promise<void> {
  if (activeWatcher) {
    try {
      activeWatcher.stop();
    } catch {}
    activeWatcher = null;
  }
  try {
    screenshotWatcherService.stop();
  } catch {}
  try {
    streamChatService.stopAll();
  } catch {}
  try {
    obsWebSocketClient.disconnect();
  } catch {}
  await abortAllMediaFileStreams().catch(() => {});
}

function showOpenDialogSafe(
  win: BrowserWindow | null | undefined,
  options: Electron.OpenDialogOptions
) {
  return win && !win.isDestroyed()
    ? dialog.showOpenDialog(win, options)
    : dialog.showOpenDialog(options);
}

function showSaveDialogSafe(
  win: BrowserWindow | null | undefined,
  options: Electron.SaveDialogOptions
) {
  return win && !win.isDestroyed()
    ? dialog.showSaveDialog(win, options)
    : dialog.showSaveDialog(options);
}

function isPathInsideDir(candidatePath: string, rootDir: string): boolean {
  const resolvedCandidate = path.resolve(candidatePath);
  const resolvedRoot = path.resolve(rootDir);
  const rel = path.relative(resolvedRoot, resolvedCandidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function sanitizeDroppedFilename(rawName: string, fallback: string): string {
  const base = path.basename(rawName || '').replace(/[^a-zA-Z0-9._+-]/g, '_');
  if (!base || base === '.' || base === '..') return fallback;
  return base;
}

function safeSend(win: BrowserWindow | null | undefined, channel: string, payload?: unknown): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    try {
      win.webContents.send(channel, payload);
    } catch {}
  }
}

function setupWatcher(modsDir: string, instanceDir: string, getMainWindow?: () => BrowserWindow | null): void {
  if (activeWatcher) {
    activeWatcher.stop();
    activeWatcher = null;
  }
  try {
    activeWatcher = new ModsWatcher(modsDir, instanceDir);
    const notifyRenderer = () => {
      safeSend(getMainWindow?.(), 'mods:changed');
      desktopOverlayService.notifyRenderer('mods:changed');
    };
    activeWatcher.on('sync', notifyRenderer);
    activeWatcher.on('file-event', notifyRenderer);
    activeWatcher.start();
  } catch {
  }
}

function createDownloadNotifier(
  id: string,
  name: string,
  getMainWindow?: () => BrowserWindow | null
) {
  let lastUpdate = 0;
  let lastBytes = 0;
  return {
    onProgress: (received: number, total: number) => {
      const now = Date.now();
      if (now - lastUpdate < 120 && received < total) return;
      const elapsedSec = Math.max(0.001, (now - lastUpdate) / 1000);
      const speedBps = received >= lastBytes ? (received - lastBytes) / elapsedSec : 0;
      lastUpdate = now;
      lastBytes = received;

      const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
      const speed =
        speedBps > 1048576
          ? `${(speedBps / 1048576).toFixed(1)} MB/s`
          : `${(speedBps / 1024).toFixed(0)} KB/s`;

      const payload = {
        id,
        name,
        percent,
        speed,
        downloadedBytes: received,
        totalBytes: total,
        status: (received >= total && total > 0 ? 'completed' : 'downloading') as 'completed' | 'downloading',
      };
      safeSend(getMainWindow?.(), 'download:progress', payload);
      desktopOverlayService.notifyRenderer('download:progress', payload);
    },
    done: () => {
      const payload = {
        id,
        name,
        percent: 100,
        speed: '0 KB/s',
        downloadedBytes: 0,
        totalBytes: 0,
        status: 'completed' as const,
      };
      safeSend(getMainWindow?.(), 'download:progress', payload);
      desktopOverlayService.notifyRenderer('download:progress', payload);
    },
    failed: () => {
      const payload = {
        id,
        name,
        percent: 0,
        speed: '0 KB/s',
        downloadedBytes: 0,
        totalBytes: 0,
        status: 'failed' as const,
      };
      safeSend(getMainWindow?.(), 'download:progress', payload);
      desktopOverlayService.notifyRenderer('download:progress', payload);
    },
  };
}

export interface IpcLifecycleHooks {
  onQuitApp?: () => void;
  onDesktopSettingsChanged?: () => void;
  onShowMainWindow?: () => void;
  onHideTrayMenu?: () => void;
}

export function registerIpcHandlers(
  getMainWindow?: () => BrowserWindow | null,
  lifecycleHooks?: IpcLifecycleHooks
): void {
  instanceConfig.load().then(() => {
    const active = instanceConfig.getActiveInstance();
    if (active?.modsDir && active?.rootDir) {
      setupWatcher(active.modsDir, active.rootDir, getMainWindow);
    }
  }).catch(() => {});

  ipcMain.handle('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
  });

  ipcMain.handle('window:maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.close();
  });

  ipcMain.handle('window:isMaximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win?.isMaximized() ?? false;
  });

async function resolveIsTLMods(active: any): Promise<boolean> {
  if (!active) return false;
  let cDir = '';
  if (active.mode === 'modpack' && active.activeContainer) {
    const parentDir = active.modpacksDir || (active.rootDir ? path.join(active.rootDir, 'versions') : '');
    cDir = parentDir ? path.join(parentDir, active.activeContainer) : '';
  } else if (
    active.rootDir &&
    path.basename(path.dirname(active.rootDir)).toLowerCase() === 'versions'
  ) {
    cDir = active.rootDir;
  }

  if (cDir) {
    try {
      const diag = await ModpackProfileManager.detectContainerType(cDir);
      return diag.type === 'tlmods';
    } catch {
      return !isLoadModerModpackContainerName(path.basename(cDir));
    }
  }
  return false;
}

async function formatInstanceWithCaps(inst: any) {
  if (!inst) return null;
  const isTLMods = await resolveIsTLMods(inst);

  const context: InstanceContext = {
    rootDir: inst.rootDir,
    mode: inst.mode ?? 'default',
    activeContainer: inst.activeContainer,
    isTLMods,
  };

  return {
    ...inst,
    capabilities: getLauncherCapabilities(inst.launcher, context),
    mode: inst.mode ?? 'default',
    activeContainer: inst.activeContainer,
  };
}

async function computeInstanceStatus(active: any) {
  if (!active) {
    return null;
  }

  const containerDir = active.rootDir ?? (active.modsDir ? path.dirname(active.modsDir) : '');
  let activeModpack: any = null;
  if (containerDir) {
    try {
      activeModpack = await ModpackProfileManager.getActiveProfile(containerDir);
      if (!activeModpack) {
        const containers = await ModpackProfileManager.discoverClientContainers(containerDir, active.launcher);
        const anyActive = containers.find((c) => c.activeProfileName);
        if (anyActive) {
          activeModpack = {
            activeProfile: anyActive.activeProfileName,
            name: anyActive.activeProfileName ?? undefined,
            loader: anyActive.loader,
            gameVersion: anyActive.gameVersion,
          };
        }
      }
    } catch {}
  }

  let modsCount = 0;
  let activeCount = 0;
  let storageUsage = '0 B';

  if (active.modsDir) {
    try {
      const files = await readdir(active.modsDir);
      const modFiles = files.filter((f) => f.endsWith('.jar') || f.endsWith('.jar.disabled'));
      activeCount = modFiles.filter((f) => !f.endsWith('.disabled')).length;
      modsCount = modFiles.length;

      let totalBytes = 0;
      for (const f of modFiles) {
        try {
          const s = await stat(path.join(active.modsDir, f));
          totalBytes += s.size;
        } catch {}
      }
      storageUsage = formatBytes(totalBytes);
    } catch {}
  }

  const isTLMods = await resolveIsTLMods(active);

  const context: InstanceContext = {
    rootDir: active.rootDir,
    mode: active.mode ?? 'default',
    activeContainer: active.activeContainer,
    isTLMods,
  };
  const caps = getLauncherCapabilities(active.launcher, context);
  const statusText = caps.supportsContainers
    ? activeModpack?.activeProfile
      ? `● Modpack: ${activeModpack.name ?? activeModpack.activeProfile}`
      : '● Siap (Clean State)'
    : '● Siap';

  return {
    instanceName: active.name ?? 'Default',
    gameVersion: active.gameVersion ?? '-',
    loader: active.loader ?? '-',
    mode: (active.mode ?? 'default') as 'default' | 'modpack',
    activeContainer: active.activeContainer,
    supportsModeSwitch: caps.supportsModeSwitch,
    modsCount,
    activeCount,
    storageUsage,
    statusText,
  };
}

  ipcMain.handle('instances:getAll', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance() ?? null;
      const detected = await instanceDetector.scanAll();

      const savedInstances = instanceConfig.get().instances ?? {};
      const deletedSet = new Set(
        (instanceConfig.get().deletedInstances ?? []).map((x) => x.toLowerCase())
      );
      const list: any[] = [];
      const handledSavedKeys = new Set<string>();

      for (const d of detected) {
        const normRoot = path.resolve(d.rootDir).toLowerCase();
        if (deletedSet.has(d.id.toLowerCase()) || deletedSet.has(normRoot)) {
          continue;
        }

        const savedEntry = Object.entries(savedInstances).find(
          ([sId, sCfg]) => sId === d.id || (sCfg.rootDir && path.resolve(sCfg.rootDir).toLowerCase() === normRoot)
        );

        if (savedEntry) {
          const [savedId, savedCfg] = savedEntry;
          handledSavedKeys.add(savedId);
          list.push({
            id: savedId,
            name: savedCfg.name ?? d.name,
            launcher: (savedCfg.launcher ?? d.launcher) as LauncherType,
            rootDir: savedCfg.rootDir ?? d.rootDir,
            modsDir: savedCfg.modsDir ?? d.modsDir,
            resourcepacksDir: savedCfg.resourcepacksDir ?? d.resourcepacksDir,
            shaderpacksDir: savedCfg.shaderpacksDir ?? d.shaderpacksDir,
            modpacksDir: savedCfg.modpacksDir ?? d.modpacksDir,
            gameVersion: savedCfg.gameVersion ?? d.gameVersion,
            loader: (savedCfg.loader ?? d.loader) as LoaderType | undefined,
            mode: savedCfg.mode ?? d.mode ?? 'default',
            activeContainer: savedCfg.activeContainer ?? d.activeContainer,
          });
        } else {
          list.push({
            ...d,
            mode: d.mode ?? 'default',
          });
        }
      }

      for (const [id, cfg] of Object.entries(savedInstances)) {
        if (!handledSavedKeys.has(id)) {
          const normRoot = cfg.rootDir ? path.resolve(cfg.rootDir).toLowerCase() : '';
          if (deletedSet.has(id.toLowerCase()) || (normRoot && deletedSet.has(normRoot))) {
            continue;
          }
          const alreadyInList = list.some(
            (i) => i.id === id || (i.rootDir && path.resolve(i.rootDir).toLowerCase() === normRoot)
          );
          if (!alreadyInList) {
            list.push({
              id,
              name: cfg.name ?? id,
              launcher: (cfg.launcher ?? 'Custom') as LauncherType,
              rootDir: cfg.rootDir,
              modsDir: cfg.modsDir,
              resourcepacksDir: cfg.resourcepacksDir,
              shaderpacksDir: cfg.shaderpacksDir,
              modpacksDir: cfg.modpacksDir,
              gameVersion: cfg.gameVersion,
              loader: cfg.loader as LoaderType | undefined,
              mode: cfg.mode ?? 'default',
              activeContainer: cfg.activeContainer,
            });
          }
        }
      }

      const status = await computeInstanceStatus(active);

      const activeFormatted = await formatInstanceWithCaps(active);
      const listFormatted = await Promise.all(list.map((item) => formatInstanceWithCaps(item)));

      return {
        active: activeFormatted,
        list: listFormatted,
        status,
      };
    } catch (err: any) {
      console.error('Error fetching instances:', err);
      return { active: null, list: [], status: null, error: err.message };
    }
  });

  ipcMain.handle('instances:getStatus', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      return await computeInstanceStatus(active);
    } catch {
      return null;
    }
  });

  ipcMain.handle('instances:setActive', async (_event, id: string) => {
    try {
      await instanceConfig.load();
      const detected = await instanceDetector.scanAll();
      const saved = instanceConfig.get().instances ?? {};
      const match = detected.find((i) => i.id === id);
      const existing = saved[id];

      if (match) {
        instanceConfig.saveInstance(
          id,
          {
            name: existing?.name ?? match.name,
            launcher: match.launcher,
            rootDir: match.rootDir,
            modsDir: existing?.modsDir ?? match.modsDir,
            gameVersion: existing?.gameVersion ?? match.gameVersion,
            loader: existing?.loader ?? match.loader,
            mode: existing?.mode ?? match.mode ?? 'default',
            activeContainer: existing?.activeContainer ?? match.activeContainer,
          },
          true
        );
        const updated = instanceConfig.getActiveInstance();
        if (updated?.modsDir && updated?.rootDir) {
          setupWatcher(updated.modsDir, updated.rootDir, getMainWindow);
        }
      } else {
        instanceConfig.setActiveInstance(id);
        const active = instanceConfig.getActiveInstance();
        if (active?.modsDir && active?.rootDir) {
          setupWatcher(active.modsDir, active.rootDir, getMainWindow);
        }
      }
      await instanceConfig.save();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('instances:switchMode', async (_event, mode: 'default' | 'modpack', containerName?: string) => {
    try {
      await assertMinecraftNotRunning("berpindah mode instance");
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active launcher instance', 'Tidak ada instance launcher yang aktif'));

      const baseDir = active.rootDir;
      if (mode === 'default') {
        await ModpackProfileManager.disableAllModpackContainers(baseDir, active.launcher);
        active.mode = 'default';
        active.activeContainer = undefined;
        active.modsDir = path.join(active.rootDir, 'mods');
      } else {
        const containers = await ModpackProfileManager.discoverClientContainers(baseDir, active.launcher);
        const targetContainer = containers.find((c) => c.containerName === containerName) ?? containers[0];
        if (!targetContainer) {
          throw new Error(mainTr(`Modpack container "${containerName}" not found.`, `Wadah modpack "${containerName}" tidak ditemukan.`));
        }
        if (targetContainer.isTLMods) {
          await ModpackProfileManager.ensureTLModsProfile(targetContainer.containerDir);
        }
        for (const c of containers) {
          if (c.containerName !== targetContainer.containerName && c.activeProfileName) {
            await ModpackProfileManager.disableProfile(c.containerDir);
          }
        }
        active.mode = 'modpack';
        active.activeContainer = targetContainer.containerName;
        active.modsDir = path.join(targetContainer.containerDir, 'mods');
        active.gameVersion = targetContainer.gameVersion;
        active.loader = targetContainer.loader;
      }

      await instanceConfig.save();
      setupWatcher(active.modsDir, active.rootDir, getMainWindow);
      const activeFormatted = await formatInstanceWithCaps(active);
      return { success: true, active: activeFormatted };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('instances:getContainers', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) return [];
      const targetDir = active.modpacksDir || active.rootDir;
      return await ModpackProfileManager.discoverClientContainers(targetDir, active.launcher);
    } catch {
      return [];
    }
  });

  ipcMain.handle('instances:setContainerType', async (_event, containerDir: string, type: 'loadmoder' | 'tlmods') => {
    try {
      if (!containerDir) throw new Error(mainTr('Container directory cannot be empty', 'Direktori wadah tidak boleh kosong'));
      await ModpackProfileManager.setContainerType(containerDir, type);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || mainTr('Failed to change container type', 'Gagal mengubah tipe wadah') };
    }
  });

  ipcMain.handle('instances:updateConfig', async (_event, instanceId: string, updates: { name?: string; loader?: string; gameVersion?: string }) => {
    try {
      await instanceConfig.load();
      const cfg = instanceConfig.get();
      const target = cfg.instances[instanceId];
      if (!target) throw new Error(mainTr(`Instance "${instanceId}" not found`, `Instance "${instanceId}" tidak ditemukan`));

      if (updates.name) target.name = updates.name.trim();
      if (updates.loader) target.loader = updates.loader as LoaderType;
      if (updates.gameVersion) target.gameVersion = updates.gameVersion.trim();

      await instanceConfig.save();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('instances:switchVersionAndLoader', async (_event, loader: string, gameVersion: string) => {
    try {
      await instanceConfig.load();
      const activeKey = instanceConfig.get().activeInstance;
      if (!activeKey) throw new Error(mainTr('No active launcher instance', 'Tidak ada instance launcher aktif'));

      const result = await profileSnapshotManager.switchProfile(activeKey, loader, gameVersion);
      const active = instanceConfig.getActiveInstance();
      if (active?.modsDir && active?.rootDir) {
        setupWatcher(active.modsDir, active.rootDir, getMainWindow);
      }
      return {
        success: true,
        savedCount: result.savedCount,
        restoredCount: result.restoredCount,
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('minecraft:getVersions', async () => {
    try {
      return await getMinecraftReleaseVersions();
    } catch {
      return FALLBACK_MINECRAFT_VERSIONS;
    }
  });

  ipcMain.handle('baseline:getStatus', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) return { exists: false };

      const targetDir = active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
      const exists = await BaselineManager.hasBaseline(targetDir);
      if (!exists) return { exists: false };

      try {
        const manifestPath = BaselineManager.getManifestPath(targetDir);
        const data = JSON.parse(await readFile(manifestPath, 'utf8'));
        return {
          exists: true,
          createdAt: data.createdAt,
          filesCount: data.filesCount,
        };
      } catch {
        return { exists: true };
      }
    } catch {
      return { exists: false };
    }
  });

  ipcMain.handle('baseline:restore', async () => {
    try {
      await assertMinecraftNotRunning("memulihkan baseline");
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active instance', 'Tidak ada instance aktif'));

      const targetDir = active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
      const restoredCount = await BaselineManager.restoreBaseline(targetDir);
      return { success: true, restoredCount };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('instances:scanAll', async () => {
    try {
      return await instanceDetector.scanAll();
    } catch (err: any) {
      console.error('Error scanning instances:', err);
      return [];
    }
  });

  ipcMain.handle('instances:deepScanDrives', async () => {
    try {
      const drives = await listLocalDrives();
      const scanResult = await findMinecraftDirs(drives, { maxDepth: 4 });
      const instances: MinecraftInstance[] = [];

      for (const dir of scanResult.found) {
        const info = detectLauncherFromPath(dir);
        instances.push({
          id: info.id,
          name: info.name,
          launcher: info.launcher,
          rootDir: dir,
          modsDir: path.join(dir, 'mods'),
        });
      }

      return instances;
    } catch (err: any) {
      console.error('Deep scan drives error:', err);
      return [];
    }
  });

  ipcMain.handle('instances:browseFolder', async (event) => {
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      const res = await showOpenDialogSafe(win, {
        properties: ['openDirectory'],
        title: mainTr('Select .minecraft or Launcher Instance Folder', 'Pilih Folder .minecraft atau Launcher Instance'),
      });
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.focus();
      }

      if (res.canceled || res.filePaths.length === 0) {
        return { success: false };
      }

      const selected = res.filePaths[0];
      const valid = await resolveManualMinecraftPath(selected);
      const rootDir = valid.ok ? valid.rootDir : path.resolve(selected);
      const info = await detectLauncherFromFolder(rootDir);
      const modsDir = path.join(rootDir, 'mods');
      await mkdir(modsDir, { recursive: true });

      const inspected = await instanceDetector.inspectGameDir(rootDir, {
        id: info.id,
        name: info.name,
        launcher: info.launcher,
      });

      await instanceConfig.load();
      instanceConfig.saveInstance(
        info.id,
        {
          name: info.name,
          launcher: info.launcher,
          rootDir,
          modsDir,
          gameVersion: inspected.gameVersion,
          loader: inspected.loader,
        },
        true
      );
      await instanceConfig.save();
      setupWatcher(modsDir, rootDir, getMainWindow);

      return {
        success: true,
        instance: {
          id: info.id,
          name: info.name,
          launcher: info.launcher,
          rootDir,
          modsDir,
          gameVersion: inspected.gameVersion,
          loader: inspected.loader,
        },
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('instances:delete', async (_event, id: string) => {
    try {
      await assertMinecraftNotRunning("menghapus profil instance");
      await instanceConfig.load();
      instanceConfig.deleteInstance(id);
      await instanceConfig.save();

      const active = instanceConfig.getActiveInstance();
      if (active?.modsDir && active?.rootDir) {
        setupWatcher(active.modsDir, active.rootDir, getMainWindow);
      } else if (activeWatcher) {
        activeWatcher.stop();
        activeWatcher = null;
      }

      const win = getMainWindow?.();
      safeSend(win, 'instances:changed');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'instances:updateCustomPaths',
    async (
      _event,
      instanceId: string,
      paths: {
        modsDir?: string;
        resourcepacksDir?: string;
        shaderpacksDir?: string;
        modpacksDir?: string;
      }
    ) => {
      try {
        await assertMinecraftNotRunning(mainTr('update directory paths', 'memperbarui jalur direktori'));
        await instanceConfig.load();
        instanceConfig.updateCustomPaths(instanceId, paths);
        await instanceConfig.save();

        const active = instanceConfig.getActiveInstance();
        if (active && instanceId === instanceConfig.get().activeInstance) {
          if (active.modsDir && active.rootDir) {
            setupWatcher(active.modsDir, active.rootDir, getMainWindow);
          }
        }

        const win = getMainWindow?.();
        safeSend(win, 'instances:changed');
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('instances:selectFolder', async (event, title?: string) => {
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      const res = await showOpenDialogSafe(win, {
        properties: ['openDirectory'],
        title: title ?? mainTr('Select Directory', 'Pilih Direktori'),
      });
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.focus();
      }
      if (res.canceled || res.filePaths.length === 0) {
        return { success: false };
      }
      return { success: true, path: res.filePaths[0] };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('instances:openFolder', async (_event, targetPath?: string) => {
    try {
      let folderToOpen = targetPath;
      if (!folderToOpen) {
        await instanceConfig.load();
        const active = instanceConfig.getActiveInstance();
        folderToOpen = active?.rootDir;
      }
      if (!folderToOpen) throw new Error(mainTr('Instance directory not configured', 'Direktori instance belum ditentukan'));
      const resolved = path.resolve(folderToOpen);
      const info = await stat(resolved).catch(() => null);
      if (!info || !info.isDirectory()) {
        throw new Error('Target bukan direktori yang valid');
      }
      const res = await shell.openPath(resolved);
      if (res) {
        return { success: false, error: res };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('mods:list', async (_event, customDir?: string, includeSubfolders: boolean = false) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      const modsDir = customDir ?? active?.modsDir;

      if (!modsDir) {
        return { items: [], activeCount: 0, totalCount: 0, storageUsage: '0 B' };
      }

      const modFiles = await scanModFiles(modsDir, { includeSubfolders });
      let totalBytes = 0;
      let activeCount = 0;

      const items = await Promise.all(
        modFiles.map(async (entry) => {
          let size = 0;
          try {
            const s = await stat(entry.fullPath);
            size = s.size;
            totalBytes += size;
          } catch {}

          if (entry.enabled) activeCount++;

          const cleanName = entry.fileName.replace(/\.disabled$/i, '').replace(/\.jar$/i, '');
          return {
            name: cleanName,
            fileName: entry.relativePath,
            subfolder: entry.subfolder || undefined,
            enabled: entry.enabled,
            size,
            formattedSize: formatBytes(size),
          };
        })
      );

      return {
        items,
        activeCount,
        totalCount: items.length,
        storageUsage: formatBytes(totalBytes),
      };
    } catch (err: any) {
      console.error('Error listing mods:', err);
      return { items: [], activeCount: 0, totalCount: 0, storageUsage: '0 B', error: err.message };
    }
  });

  ipcMain.handle('mods:listPacks', async (_event, type: 'shaderpacks' | 'resourcepacks') => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) return [];

      const baseDir =
        active.mode === 'modpack' && active.modsDir
          ? path.dirname(active.modsDir)
          : active.rootDir;

      const folder =
        type === 'shaderpacks'
          ? (active.mode === 'modpack' ? path.join(baseDir, 'shaderpacks') : (active.shaderpacksDir || path.join(active.rootDir, 'shaderpacks')))
          : (active.mode === 'modpack' ? path.join(baseDir, 'resourcepacks') : (active.resourcepacksDir || path.join(active.rootDir, 'resourcepacks')));
      let dirEntries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }> = [];
      try {
        dirEntries = await readdir(folder, { withFileTypes: true });
      } catch {
        return [];
      }

      const validEntries = dirEntries.filter(
        (entry) =>
          !entry.name.startsWith('.') &&
          (entry.isDirectory() || (entry.isFile() && entry.name.toLowerCase().endsWith('.zip')))
      );
      const items = await Promise.all(
        validEntries.map(async (entry) => {
          const fileName = entry.name;
          const filePath = path.join(folder, fileName);
          let size = 0;
          try {
            const s = await stat(filePath);
            size = s.size;
          } catch {}
          return {
            fileName,
            size,
            formattedSize: entry.isDirectory() ? 'Folder' : formatBytes(size),
          };
        })
      );

      return items;
    } catch (err: any) {
      console.error(`Error listing ${type}:`, err);
      return [];
    }
  });

  ipcMain.handle('mods:toggle', async (_event, fileName: string, enable: boolean, customDir?: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      const modsDir = customDir ?? active?.modsDir;
      if (!modsDir) throw new Error(mainTr('Mods folder not configured', 'Folder mods belum ditentukan'));

      const activeJarName = fileName.replace(/\.disabled$/i, '');
      const overlayConnected = desktopOverlayService.getStatus().connectedClients > 0;
      resolveModPathSafe(modsDir, fileName);

      if (overlayConnected) {
        if (!enable) {
          minecraftRelaunchManager.queueLockedOp({
            action: 'toggle',
            modsDir,
            fileName,
            enable: false,
          });
          desktopOverlayService.notifyStatusUpdated();
          const count = minecraftRelaunchManager.getPendingOps().length;
          return {
            success: true,
            queuedForRelaunch: true,
            requiresRelaunch: true,
            message: `${activeJarName} masuk Antrean Relaunch (${count} perubahan) — klik Relaunch MC saat siap.`,
          };
        }

        const existingPending = minecraftRelaunchManager.findPendingOp(modsDir, fileName);
        if (existingPending && existingPending.action === 'toggle' && existingPending.enable === false) {
          minecraftRelaunchManager.cancelLockedOp(existingPending.id);
          desktopOverlayService.notifyStatusUpdated();
          return {
            success: true,
            cancelledPendingOp: true,
            message: `Pembatalan: ${activeJarName} tetap aktif.`,
          };
        }

        await toggleModFile(modsDir, fileName, true, { skipProcessGuard: true });
        await profileSnapshotManager.syncActiveProfile();
        const enabledJarPath = resolveModPathSafe(modsDir, activeJarName);
        const dispatchRes = desktopOverlayService.dispatchModAction({
          action: 'toggle',
          target: activeJarName,
          targetPaths: [enabledJarPath],
          enable: true,
          reason: 'Mod diaktifkan live',
        });
        safeSend(getMainWindow?.(), 'mods:changed');
        desktopOverlayService.notifyRenderer('mods:changed');
        return {
          success: true,
          message: dispatchRes.appliedImmediately
            ? `${activeJarName} diaktifkan & dimuat langsung di Homescreen.`
            : `${activeJarName} diaktifkan & masuk Staged Queue (akan dimuat di Homescreen).`,
        };
      }

      await toggleModFile(modsDir, fileName, enable);
      await profileSnapshotManager.syncActiveProfile();
      safeSend(getMainWindow?.(), 'mods:changed');
      desktopOverlayService.notifyRenderer('mods:changed');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'mods:remove',
    async (
      _event,
      fileName: string,
      prune = true,
      customDir?: string,
      type: 'mod' | 'shader' | 'resourcepack' = 'mod'
    ) => {
      try {
        const overlayConnected = desktopOverlayService.getStatus().connectedClients > 0;
        if (!overlayConnected) {
          await assertMinecraftNotRunning(mainTr('delete files', 'menghapus berkas'));
        }
        await instanceConfig.load();
        const active = instanceConfig.getActiveInstance();
        if (!active?.rootDir) throw new Error(mainTr('Instance not configured', 'Instance belum ditentukan'));

        const baseDir =
          active.mode === 'modpack' && active.modsDir
            ? path.dirname(active.modsDir)
            : active.rootDir;

        let targetDir = customDir ?? active.modsDir;
        if (customDir) {
          const allInstances = Object.values(instanceConfig.get().instances);
          const allowed = allInstances.some(
            (inst) =>
              (inst.rootDir && isPathInsideDir(customDir, inst.rootDir)) ||
              (inst.modsDir && isPathInsideDir(customDir, inst.modsDir))
          );
          if (!allowed) {
            throw new Error('Direktori target di luar instance Minecraft yang terdaftar');
          }
        }
        if (type === 'shader') {
          targetDir =
            active.mode === 'modpack'
              ? path.join(baseDir, 'shaderpacks')
              : (active.shaderpacksDir || path.join(active.rootDir, 'shaderpacks'));
        } else if (type === 'resourcepack') {
          targetDir =
            active.mode === 'modpack'
              ? path.join(baseDir, 'resourcepacks')
              : (active.resourcepacksDir || path.join(active.rootDir, 'resourcepacks'));
        }

        const safeName = type === 'mod' ? fileName.replace(/\\/g, '/') : path.basename(fileName);
        const targetPath = type === 'mod' ? resolveModPathSafe(targetDir, safeName) : path.join(targetDir, safeName);

        // Active mods while Minecraft is running are always stacked into the Relaunch Queue
        // instead of live-unloaded mid-JVM, preventing leftover UI widgets / crashes on click.
        if (type === 'mod' && overlayConnected && !safeName.toLowerCase().endsWith('.disabled')) {
          minecraftRelaunchManager.queueLockedOp({
            action: 'remove',
            modsDir: targetDir,
            fileName: safeName,
          });
          desktopOverlayService.notifyStatusUpdated();
          const count = minecraftRelaunchManager.getPendingOps().length;
          return {
            success: true,
            removed: [],
            queuedForRelaunch: true,
            requiresRelaunch: true,
            message: `${safeName} masuk Antrean Relaunch (${count} perubahan) — tumpuk perubahan lain dulu lalu klik Relaunch MC.`,
          };
        }

        await rm(targetPath, { force: true });

        if (type === 'shader' || type === 'resourcepack') {
          const graph = new DependencyGraph(active.rootDir);
          await graph.load();
          const matched = graph.findAsset(type, safeName);
          if (matched) graph.removeAsset(type, matched.slug);
          await graph.save();
          if (overlayConnected) {
            desktopOverlayService.triggerAssetReload(type);
          }
          safeSend(getMainWindow?.(), 'mods:changed');
          desktopOverlayService.notifyRenderer('mods:changed');
          return { success: true, removed: [safeName] };
        }

        const graph = new DependencyGraph(active.rootDir);
        await graph.load();

        const baseOnly = path.posix.basename(safeName);
        const matchClean = baseOnly.replace(/\.disabled$/i, '');
        const relClean = safeName.replace(/\.disabled$/i, '');
        const lockEntry = Object.entries(graph.data.mods).find(
          ([slug, m]) =>
            m.filename === safeName ||
            m.filename === relClean ||
            m.filename === baseOnly ||
            m.filename === matchClean ||
            slug.toLowerCase() === baseOnly.toLowerCase()
        );
        const targetSlug = lockEntry ? lockEntry[0] : baseOnly;
        const { orphanedSlugs } = graph.removeMod(targetSlug);

        const removedFiles = [safeName];
        if (prune && orphanedSlugs.length > 0) {
          for (const orphanSlug of orphanedSlugs) {
            const orphanMod = graph.data.mods[orphanSlug];
            if (orphanMod?.filename) {
              const orphanPath = resolveModPathSafe(targetDir, orphanMod.filename);
              if (overlayConnected && !orphanMod.filename.toLowerCase().endsWith('.disabled')) {
                minecraftRelaunchManager.queueLockedOp({
                  action: 'remove',
                  modsDir: targetDir,
                  fileName: orphanMod.filename,
                });
              } else {
                await rm(orphanPath, { force: true }).catch(() => {});
                await rm(`${orphanPath}.disabled`, { force: true }).catch(() => {});
                removedFiles.push(orphanMod.filename);
              }
            }
            graph.removeMod(orphanSlug);
          }
        }

        await graph.reconcileWithDisk(targetDir, active.rootDir);
        await graph.save();
        await profileSnapshotManager.syncActiveProfile();

        safeSend(getMainWindow?.(), 'mods:changed');
        desktopOverlayService.notifyRenderer('mods:changed');
        return { success: true, removed: removedFiles, message: `${safeName} berhasil dihapus.` };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('mods:installDroppedFiles', async (_event, filePaths: string[]) => {
    try {
      if (!Array.isArray(filePaths) || filePaths.length === 0) {
        return { success: false, error: mainTr('No files received', 'Tidak ada berkas yang diterima') };
      }

      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir || !active?.modsDir) {
        return { success: false, error: mainTr('No active Minecraft instance selected', 'Tidak ada instance Minecraft aktif yang dipilih') };
      }

      const baseDir =
        active.mode === 'modpack' && active.modsDir
          ? path.dirname(active.modsDir)
          : active.rootDir;

      const results = await installLocalFiles(filePaths, baseDir, active.modsDir, undefined, {
        launcher: active.launcher,
      });
      const anySuccess = results.some((r) => r.success);
      if (anySuccess) {
        await profileSnapshotManager.syncActiveProfile();
        const win = getMainWindow?.();
        safeSend(win, 'mods:changed');
        safeSend(win, 'instances:changed');
      }

      return {
        success: anySuccess,
        results,
      };
    } catch (err: any) {
      return { success: false, error: err.message, results: [] };
    }
  });

  ipcMain.handle('mods:installDroppedBuffers', async (_event, files: Array<{ name: string; buffer: Uint8Array }>) => {
    const tempFilePaths: string[] = [];
    try {
      if (!Array.isArray(files) || files.length === 0) {
        return { success: false, error: mainTr('No files received', 'Tidak ada berkas yang diterima') };
      }

      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir || !active?.modsDir) {
        return { success: false, error: mainTr('No active Minecraft instance selected', 'Tidak ada instance Minecraft aktif yang dipilih') };
      }

      const tempDropDir = path.join(os.tmpdir(), 'loadmoder-dropped');
      await mkdir(tempDropDir, { recursive: true });

      let totalBytes = 0;
      for (const item of files) {
        const buf = Buffer.from(item.buffer);
        totalBytes += buf.byteLength;
        if (buf.byteLength > MAX_DROPPED_FILE_BYTES || totalBytes > MAX_DROPPED_FILE_BYTES) {
          throw new Error(mainTr('File size exceeds the 256 MB maximum limit', 'Ukuran berkas melebihi batas maksimum 256 MB'));
        }
        const safeName = sanitizeDroppedFilename(item.name, 'dropped-mod.jar');
        const tempPath = path.join(tempDropDir, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${safeName}`);
        await writeFile(tempPath, buf);
        tempFilePaths.push(tempPath);
      }

      const baseDir =
        active.mode === 'modpack' && active.modsDir
          ? path.dirname(active.modsDir)
          : active.rootDir;

      const results = await installLocalFiles(tempFilePaths, baseDir, active.modsDir, undefined, {
        launcher: active.launcher,
      });

      const anySuccess = results.some((r) => r.success);
      if (anySuccess) {
        await profileSnapshotManager.syncActiveProfile();
        const win = getMainWindow?.();
        safeSend(win, 'mods:changed');
        safeSend(win, 'instances:changed');
      }

      return {
        success: anySuccess,
        results,
      };
    } catch (err: any) {
      return { success: false, error: err.message, results: [] };
    } finally {
      for (const p of tempFilePaths) {
        await rm(p, { force: true }).catch(() => {});
      }
    }
  });

  ipcMain.handle('mods:installDroppedUrl', async (_event, url: string) => {
    let tempPath: string | null = null;
    try {
      if (!url || typeof url !== 'string') {
        return { success: false, error: mainTr('Invalid URL link', 'Tautan URL tidak valid') };
      }

      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir || !active?.modsDir) {
        return { success: false, error: mainTr('No active Minecraft instance selected', 'Tidak ada instance Minecraft aktif yang dipilih') };
      }

      const parsedUrl = new URL(url);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Hanya tautan HTTP/HTTPS yang diperbolehkan');
      }
      let rawName = sanitizeDroppedFilename(decodeURIComponent(path.basename(parsedUrl.pathname)), 'downloaded-mod.jar');
      if (!rawName.endsWith('.jar') && !rawName.endsWith('.mrpack') && !rawName.endsWith('.zip')) {
        rawName = 'downloaded-mod.jar';
      }

      const tempDropDir = path.join(os.tmpdir(), 'loadmoder-dropped');
      await mkdir(tempDropDir, { recursive: true });
      tempPath = path.join(tempDropDir, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${rawName}`);

      const resp = await fetch(parsedUrl.toString(), { headers: { 'User-Agent': USER_AGENT } });
      if (!resp.ok || !resp.body) {
        throw new Error(mainTr(`Failed to download file from URL (HTTP ${resp.status})`, `Gagal mengunduh berkas dari URL (HTTP ${resp.status})`));
      }

      const contentLength = Number(resp.headers.get('content-length') || 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_DROPPED_FILE_BYTES) {
        throw new Error('Ukuran unduhan melebihi batas maksimum 256 MB');
      }

      const chunks: Buffer[] = [];
      let downloaded = 0;
      const reader = resp.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            downloaded += value.byteLength;
            if (downloaded > MAX_DROPPED_FILE_BYTES) {
              await reader.cancel().catch(() => {});
              throw new Error('Ukuran unduhan melebihi batas maksimum 256 MB');
            }
            chunks.push(Buffer.from(value));
          }
        }
      } finally {
        reader.releaseLock();
      }
      await writeFile(tempPath, Buffer.concat(chunks));

      const baseDir =
        active.mode === 'modpack' && active.modsDir
          ? path.dirname(active.modsDir)
          : active.rootDir;

      const results = await installLocalFiles([tempPath], baseDir, active.modsDir, undefined, {
        launcher: active.launcher,
      });

      const anySuccess = results.some((r) => r.success);
      if (anySuccess) {
        await profileSnapshotManager.syncActiveProfile();
        const win = getMainWindow?.();
        safeSend(win, 'mods:changed');
        safeSend(win, 'instances:changed');
      }

      return {
        success: anySuccess,
        results,
      };
    } catch (err: any) {
      return { success: false, error: err.message, results: [] };
    } finally {
      if (tempPath) {
        await rm(tempPath, { force: true }).catch(() => {});
      }
    }
  });

  ipcMain.handle('mods:checkUpdates', async (_event, includeSubfolders: boolean = false) => {
    try {
      await instanceConfig.load();
      const activeKey = instanceConfig.get().activeInstance;
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir || !active?.modsDir || !activeKey) {
        return { updates: [], checkedCount: 0, gameVersion: 'Belum Ada', loader: 'Belum Ada' };
      }

      let gameVersion = active.gameVersion;
      let loader = active.loader;

      if (!gameVersion || !loader) {
        try {
          const inspected = await instanceDetector.inspectGameDir(active.rootDir, {
            id: activeKey,
            name: active.name,
            launcher: active.launcher as LauncherType,
          });
          if (inspected.gameVersion) gameVersion = inspected.gameVersion;
          if (inspected.loader) loader = inspected.loader;

          if (gameVersion || loader) {
            instanceConfig.saveInstance(
              activeKey,
              {
                ...active,
                gameVersion: gameVersion ?? active.gameVersion,
                loader: loader ?? active.loader,
              },
              true
            );
            await instanceConfig.save();
          }
        } catch {}
      }

      const scanned = await scanModFiles(active.modsDir, { includeSubfolders });
      const activeJars = scanned.filter((f) => f.enabled);
      if (activeJars.length === 0) {
        return { updates: [], checkedCount: 0, gameVersion: gameVersion ?? 'Auto', loader: loader ?? 'Auto' };
      }

      const limit = pLimit(8);
      const fileHashes = await Promise.all(
        activeJars.map((jar) =>
          limit(async () => {
            const sha1 = await hashFile(jar.fullPath, 'sha1');
            return { filename: jar.relativePath, sha1, filePath: jar.fullPath };
          })
        )
      );

      const currentVersionsMap = await modrinthClient
        .getVersionsByHashes(fileHashes.map((f) => f.sha1))
        .catch(() => ({} as Record<string, ModVersion>));

      let hasAlpha = false;
      let hasBeta = false;
      for (const ver of Object.values(currentVersionsMap)) {
        if (ver.version_type === 'alpha') hasAlpha = true;
        if (ver.version_type === 'beta') hasBeta = true;
        if (!loader && ver.loaders && ver.loaders.length > 0) {
          loader = ver.loaders[0] as LoaderType;
        }
        if (!gameVersion && ver.game_versions && ver.game_versions.length > 0) {
          gameVersion = ver.game_versions[0];
        }
      }

      if (!hasAlpha) {
        hasAlpha = fileHashes.some((f) => /[-_.]alpha/i.test(f.filename));
      }
      if (!hasBeta) {
        hasBeta = fileHashes.some((f) => /[-_.]beta/i.test(f.filename));
      }

      const versionTypes: VersionType[] = hasAlpha
        ? ['release', 'beta', 'alpha']
        : hasBeta
        ? ['release', 'beta']
        : ['release'];

      const targetGameVersion = gameVersion || '1.20.1';
      const targetLoader = loader || 'fabric';

      const latestMap = await modrinthClient.getLatestByHashes(
        fileHashes.map((f) => f.sha1),
        { gameVersion: targetGameVersion, loader: targetLoader },
        versionTypes
      );

      const updates: Array<{
        currentFile: string;
        nextVersion: string;
        nextFileName: string;
        size: number;
      }> = [];

      for (const item of fileHashes) {
        const nextVer = latestMap[item.sha1];
        const currentVer = currentVersionsMap[item.sha1];
        if (nextVer && isTrueUpdate(item, currentVer, nextVer)) {
          const nextFile = nextVer.files.find((f: any) => f.primary) ?? nextVer.files[0];
          updates.push({
            currentFile: item.filename,
            nextVersion: nextVer.version_number,
            nextFileName: nextFile.filename,
            size: nextFile.size,
          });
        }
      }

      return {
        updates,
        checkedCount: activeJars.length,
        gameVersion: targetGameVersion,
        loader: targetLoader,
      };
    } catch (err: any) {
      console.error('Check updates error:', err);
      return { updates: [], checkedCount: 0, error: err.message };
    }
  });

  ipcMain.handle('mods:getInstalledIndex', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      const index = await InstalledAssetsIndex.load(active, { resolveRemoteHashes: true });
      return index.getSummary();
    } catch (err: any) {
      return { projectIds: [], slugs: [], filenames: [], versionMap: {}, versionIdMap: {} };
    }
  });

  ipcMain.handle('mods:applyUpdate', async (_event, currentFile: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir || !active?.modsDir || !active?.gameVersion || !active?.loader) {
        throw new Error(mainTr('Instance configuration is incomplete', 'Instance belum lengkap'));
      }

      const normalizedCurrent = currentFile.replace(/\\/g, '/');
      const currentPath = resolveModPathSafe(active.modsDir, normalizedCurrent);
      const sha1 = await hashFile(currentPath, 'sha1');
      const latestMap = await modrinthClient.getLatestByHashes(
        [sha1],
        { gameVersion: active.gameVersion, loader: active.loader },
        ['release', 'beta']
      );

      const nextVer = latestMap[sha1];
      if (!nextVer) throw new Error(mainTr('No update version available', 'Tidak ada versi pembaruan'));

      const nextFile = nextVer.files.find((f: any) => f.primary) ?? nextVer.files[0];
      if (!nextFile) throw new Error(mainTr('Download file not found', 'Berkas unduhan tidak ditemukan'));

      if (!nextFile.hashes?.sha512) {
        throw new Error(mainTr(`File ${nextFile.filename} is missing a SHA-512 hash.`, `Berkas ${nextFile.filename} tidak memiliki hash SHA-512.`));
      }

      const safeNext = path.basename(nextFile.filename);
      const currentSubfolder = path.posix.dirname(normalizedCurrent);
      let nextRelative =
        currentSubfolder && currentSubfolder !== '.' ? `${currentSubfolder}/${safeNext}` : safeNext;
      let destPath = resolveModPathSafe(active.modsDir, nextRelative);

      const notifier = createDownloadNotifier(`update-${safeNext}`, safeNext, getMainWindow);
      try {
        try {
          await modrinthClient.download(nextFile.url, destPath, {
            sha512: nextFile.hashes.sha512,
            size: nextFile.size,
            onProgress: notifier.onProgress,
          });
        } catch (dlBusyErr: any) {
          const isSamePathLocked =
            path.resolve(currentPath) === path.resolve(destPath) &&
            ['EBUSY', 'EPERM', 'EACCES'].includes(dlBusyErr?.code);
          if (!isSamePathLocked) {
            throw dlBusyErr;
          }
          const ext = path.extname(safeNext) || '.jar';
          const stem = safeNext.slice(0, safeNext.length - ext.length);
          const safeVerTag = (nextVer.version_number || 'updated').replace(/[^a-zA-Z0-9._-]/g, '_');
          const altName = `${stem}-${safeVerTag}${ext}`;
          nextRelative =
            currentSubfolder && currentSubfolder !== '.' ? `${currentSubfolder}/${altName}` : altName;
          destPath = resolveModPathSafe(active.modsDir, nextRelative);
          await modrinthClient.download(nextFile.url, destPath, {
            sha512: nextFile.hashes.sha512,
            size: nextFile.size,
            onProgress: notifier.onProgress,
          });
        }
        notifier.done();
      } catch (dlErr) {
        notifier.failed();
        throw dlErr;
      }

      const overlayConnected = desktopOverlayService.getStatus().connectedClients > 0;
      if (path.resolve(currentPath) !== path.resolve(destPath)) {
        try {
          await rm(currentPath, { force: true });
        } catch (rmErr: any) {
          if (['EBUSY', 'EPERM', 'EACCES'].includes(rmErr?.code)) {
            minecraftRelaunchManager.queueLockedOp({
              action: 'remove',
              modsDir: active.modsDir,
              fileName: normalizedCurrent,
            });
            desktopOverlayService.notifyStatusUpdated();
          }
        }
      }

      const graph = new DependencyGraph(active.rootDir, active.gameVersion, active.loader);
      await graph.load();
      await graph.reconcileWithDisk(active.modsDir);

      const currentBasename = path.posix.basename(normalizedCurrent);
      const existingLockEntry = Object.entries(graph.data.mods).find(
        ([, m]) =>
          m.filename === normalizedCurrent ||
          m.filename === currentBasename ||
          m.projectId === nextVer.project_id
      );
      const slug = existingLockEntry ? existingLockEntry[0] : nextVer.project_id;
      const isRoot = existingLockEntry ? existingLockEntry[1].isRoot : true;
      const reqDeps = (nextVer.dependencies || [])
        .filter((d: any) => d.dependency_type === 'required' && Boolean(d.project_id))
        .map((d: any) => d.project_id);

      graph.removeMod(normalizedCurrent);
      graph.removeMod(currentBasename);
      graph.registerMod(slug, {
        versionId: nextVer.id,
        projectId: nextVer.project_id,
        versionNumber: nextVer.version_number,
        filename: nextRelative,
        sha512: nextFile.hashes.sha512,
        isRoot,
        dependencies: reqDeps,
      });

      const installedDepPaths: string[] = [];
      const missingDeps = reqDeps.filter((depId: string) => !graph.findMod(depId));
      if (missingDeps.length > 0) {
        let depNotifier: any = null;
        try {
          const depResult = await resolveAndInstallDependencies({
            mainModSlug: slug,
            mainVersion: nextVer,
            modsDir: active.modsDir,
            gameVersion: active.gameVersion,
            loader: active.loader,
            graph,
            onDownloadProgress: (info) => {
              if (!depNotifier || depNotifier.name !== info.name) {
                depNotifier = {
                  name: info.name,
                  notifier: createDownloadNotifier(`dep-${info.name}`, info.name, getMainWindow),
                };
              }
              depNotifier.notifier.onProgress(info.received, info.total);
              if (info.received >= info.total && info.total > 0) {
                depNotifier.notifier.done();
              }
            },
          });
          for (const dep of depResult.installed) {
            installedDepPaths.push(path.join(active.modsDir, dep.filename));
          }
        } catch (depErr) {
          console.warn('Dependency resolution notice during update:', depErr);
        }
      }

      await graph.save();
      await profileSnapshotManager.syncActiveProfile();

      let liveNote = '';
      if (overlayConnected) {
        const dispatchRes = desktopOverlayService.dispatchModAction({
          action: 'update',
          target: path.basename(destPath),
          targetPaths: [...installedDepPaths, destPath],
          oldTargetPath: path.resolve(currentPath) !== path.resolve(destPath) ? currentPath : undefined,
          enable: true,
          reason: `Diperbarui ke ${nextVer.version_number}`,
        });
        liveNote = dispatchRes.appliedImmediately
          ? ' • Dikirim ke Companion Mod (Live Update Homescreen).'
          : ' • Masuk Staged Queue (akan diterapkan di Homescreen).';
      }

      const win = getMainWindow?.();
      safeSend(win, 'mods:changed');
      safeSend(win, 'instances:changed');
      desktopOverlayService.notifyRenderer('mods:changed');
      desktopOverlayService.notifyRenderer('instances:changed');

      return { success: true, message: mainTr(`Successfully updated to ${path.basename(destPath)}${liveNote}`, `Berhasil memperbarui ke ${path.basename(destPath)}${liveNote}`) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('mods:applyAllUpdates', async (_event, includeSubfolders: boolean = false) => {
    try {
      await instanceConfig.load();
      const activeKey = instanceConfig.get().activeInstance;
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir || !active?.modsDir || !activeKey) {
        throw new Error(mainTr('No active Minecraft instance selected', 'Tidak ada instance Minecraft aktif yang dipilih'));
      }

      let gameVersion = active.gameVersion;
      let loader = active.loader;

      if (!gameVersion || !loader) {
        try {
          const inspected = await instanceDetector.inspectGameDir(active.rootDir, {
            id: activeKey,
            name: active.name,
            launcher: active.launcher as LauncherType,
          });
          if (inspected.gameVersion) gameVersion = inspected.gameVersion;
          if (inspected.loader) loader = inspected.loader;

          if (gameVersion || loader) {
            instanceConfig.saveInstance(
              activeKey,
              {
                ...active,
                gameVersion: gameVersion ?? active.gameVersion,
                loader: loader ?? active.loader,
              },
              true
            );
            await instanceConfig.save();
          }
        } catch {}
      }

      const targetGameVersion = gameVersion || '1.20.1';
      const targetLoader = loader || 'fabric';

      const scanned = await scanModFiles(active.modsDir, { includeSubfolders });
      const activeJars = scanned.filter((f) => f.enabled);
      if (activeJars.length === 0) {
        return { success: true, updatedCount: 0 };
      }

      const limit = pLimit(8);
      const fileHashes = await Promise.all(
        activeJars.map((jar) =>
          limit(async () => {
            const sha1 = await hashFile(jar.fullPath, 'sha1');
            return { filename: jar.relativePath, subfolder: jar.subfolder, sha1, filePath: jar.fullPath };
          })
        )
      );

      const currentVersionsMap = await modrinthClient
        .getVersionsByHashes(fileHashes.map((f) => f.sha1))
        .catch(() => ({} as Record<string, ModVersion>));

      let hasAlpha = false;
      let hasBeta = false;
      for (const cur of Object.values(currentVersionsMap)) {
        if (cur.version_type === 'alpha') hasAlpha = true;
        if (cur.version_type === 'beta') hasBeta = true;
      }

      const versionTypes: VersionType[] = hasAlpha
        ? ['release', 'beta', 'alpha']
        : hasBeta
        ? ['release', 'beta']
        : ['release'];

      const latestMap = await modrinthClient.getLatestByHashes(
        fileHashes.map((f) => f.sha1),
        { gameVersion: targetGameVersion, loader: targetLoader },
        versionTypes
      );

      const updates: Array<{
        current: string;
        subfolder: string;
        currentPath: string;
        nextVersion: ModVersion;
        nextFile: any;
      }> = [];

      for (const item of fileHashes) {
        const nextVer = latestMap[item.sha1];
        const currentVer = currentVersionsMap[item.sha1];
        if (nextVer && isTrueUpdate(item, currentVer, nextVer)) {
          const nextFile = nextVer.files.find((f: any) => f.primary) ?? nextVer.files[0];
          if (nextFile) {
            updates.push({
              current: item.filename,
              subfolder: item.subfolder,
              currentPath: item.filePath,
              nextVersion: nextVer,
              nextFile,
            });
          }
        }
      }

      if (updates.length === 0) {
        return { success: true, updatedCount: 0 };
      }

      const graph = new DependencyGraph(active.rootDir, targetGameVersion, targetLoader);
      await graph.load();
      await graph.reconcileWithDisk(active.modsDir);

      let updatedCount = 0;
      const errors: Array<{ filename: string; error: string }> = [];
      const overlayConnected = desktopOverlayService.getStatus().connectedClients > 0;
      const hotswapUpdates: Array<{ target: string; targetPaths: string[]; oldTargetPath?: string; versionNumber: string }> = [];

      for (const up of updates) {
        try {
          if (!up.nextFile.hashes?.sha512) {
            throw new Error(mainTr(`File ${up.nextFile.filename} is missing a SHA-512 hash.`, `Berkas ${up.nextFile.filename} tidak memiliki hash SHA-512.`));
          }

          const safeNext = path.basename(up.nextFile.filename);
          let nextRelative = up.subfolder ? `${up.subfolder}/${safeNext}` : safeNext;
          let newDest = resolveModPathSafe(active.modsDir, nextRelative);

          const notifier = createDownloadNotifier(`update-${safeNext}`, safeNext, getMainWindow);
          try {
            try {
              await modrinthClient.download(up.nextFile.url, newDest, {
                sha512: up.nextFile.hashes.sha512,
                size: up.nextFile.size,
                onProgress: notifier.onProgress,
              });
            } catch (dlBusyErr: any) {
              const isSamePathLocked =
                path.resolve(up.currentPath) === path.resolve(newDest) &&
                ['EBUSY', 'EPERM', 'EACCES'].includes(dlBusyErr?.code);
              if (!isSamePathLocked) {
                throw dlBusyErr;
              }
              const ext = path.extname(safeNext) || '.jar';
              const stem = safeNext.slice(0, safeNext.length - ext.length);
              const safeVerTag = (up.nextVersion.version_number || 'updated').replace(/[^a-zA-Z0-9._-]/g, '_');
              const altName = `${stem}-${safeVerTag}${ext}`;
              nextRelative = up.subfolder ? `${up.subfolder}/${altName}` : altName;
              newDest = resolveModPathSafe(active.modsDir, nextRelative);
              await modrinthClient.download(up.nextFile.url, newDest, {
                sha512: up.nextFile.hashes.sha512,
                size: up.nextFile.size,
                onProgress: notifier.onProgress,
              });
            }
            notifier.done();
          } catch (dlErr) {
            notifier.failed();
            throw dlErr;
          }

          if (path.resolve(up.currentPath) !== path.resolve(newDest)) {
            try {
              await rm(up.currentPath, { force: true });
            } catch (rmErr: any) {
              if (['EBUSY', 'EPERM', 'EACCES'].includes(rmErr?.code)) {
                minecraftRelaunchManager.queueLockedOp({
                  action: 'remove',
                  modsDir: active.modsDir,
                  fileName: up.current,
                });
              }
            }
          }

          const currentBase = path.posix.basename(up.current);
          const existingLockEntry = Object.entries(graph.data.mods).find(
            ([, m]) =>
              m.filename === up.current ||
              m.filename === currentBase ||
              m.projectId === up.nextVersion.project_id
          );
          const slug = existingLockEntry ? existingLockEntry[0] : up.nextVersion.project_id;
          const isRoot = existingLockEntry ? existingLockEntry[1].isRoot : true;
          const reqDeps = (up.nextVersion.dependencies || [])
            .filter((d: any) => d.dependency_type === 'required' && Boolean(d.project_id))
            .map((d: any) => d.project_id);

          graph.removeMod(up.current);
          graph.removeMod(currentBase);
          graph.registerMod(slug, {
            projectId: up.nextVersion.project_id,
            versionId: up.nextVersion.id,
            versionNumber: up.nextVersion.version_number,
            filename: nextRelative,
            sha512: up.nextFile.hashes.sha512,
            isRoot,
            dependencies: reqDeps,
          });

          const installedDepPaths: string[] = [];
          const missingDeps = reqDeps.filter((depId: string) => !graph.findMod(depId));
          if (missingDeps.length > 0) {
            let depNotifier: any = null;
            try {
              const depResult = await resolveAndInstallDependencies({
                mainModSlug: slug,
                mainVersion: up.nextVersion,
                modsDir: active.modsDir,
                gameVersion: targetGameVersion,
                loader: targetLoader,
                graph,
                onDownloadProgress: (info) => {
                  if (!depNotifier || depNotifier.name !== info.name) {
                    depNotifier = {
                      name: info.name,
                      notifier: createDownloadNotifier(`dep-${info.name}`, info.name, getMainWindow),
                    };
                  }
                  depNotifier.notifier.onProgress(info.received, info.total);
                  if (info.received >= info.total && info.total > 0) {
                    depNotifier.notifier.done();
                  }
                },
              });
              for (const dep of depResult.installed) {
                installedDepPaths.push(path.join(active.modsDir, dep.filename));
              }
            } catch (depErr) {
              console.warn(`Dependency resolution warning during bulk update of ${safeNext}:`, depErr);
            }
          }

          hotswapUpdates.push({
            target: path.basename(newDest),
            targetPaths: [...installedDepPaths, newDest],
            oldTargetPath: path.resolve(up.currentPath) !== path.resolve(newDest) ? up.currentPath : undefined,
            versionNumber: up.nextVersion.version_number,
          });
          updatedCount++;
        } catch (itemErr: any) {
          errors.push({
            filename: up.current,
            error: itemErr.message || mainTr('Failed to update file', 'Gagal memperbarui berkas'),
          });
        }
      }

      if (updatedCount > 0) {
        await graph.save();
        await profileSnapshotManager.syncActiveProfile();
        if (overlayConnected) {
          for (const hsu of hotswapUpdates) {
            desktopOverlayService.dispatchModAction({
              action: 'update',
              target: hsu.target,
              targetPaths: hsu.targetPaths,
              oldTargetPath: hsu.oldTargetPath,
              enable: true,
              reason: `Diperbarui ke ${hsu.versionNumber}`,
            });
          }
          desktopOverlayService.notifyStatusUpdated();
        }
        const win = getMainWindow?.();
        safeSend(win, 'mods:changed');
        safeSend(win, 'instances:changed');
        desktopOverlayService.notifyRenderer('mods:changed');
        desktopOverlayService.notifyRenderer('instances:changed');
      }

      return {
        success: updatedCount > 0 || errors.length === 0,
        updatedCount,
        errors: errors.length > 0 ? errors : undefined,
      };
    } catch (err: any) {
      return { success: false, updatedCount: 0, error: err.message };
    }
  });

  ipcMain.handle(
    'modrinth:search',
    async (
      _event,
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
    ) => {
      try {
        const results = await modrinthClient.search(
          query,
          {
            projectType: (filter?.type as any) ?? 'mod',
            loader: filter?.loader && filter.loader !== 'all' ? filter.loader : undefined,
            gameVersion: filter?.mcVersion && filter.mcVersion !== 'all' ? filter.mcVersion : undefined,
            category: filter?.category && filter.category !== 'all' ? filter.category : undefined,
            environment: filter?.environment && filter.environment !== 'all' ? (filter.environment as 'client' | 'server') : undefined,
          },
          filter?.limit ?? 24,
          (filter?.index as SearchIndex) ?? 'relevance',
          filter?.offset ?? 0
        );
        return {
          hits: results.hits ?? [],
          total_hits: results.total_hits ?? 0,
          offset: results.offset ?? 0,
          limit: results.limit ?? (filter?.limit ?? 24),
        };
      } catch (err: any) {
        console.error('Error searching Modrinth:', err);
        return { hits: [], total_hits: 0, offset: 0, limit: filter?.limit ?? 24, error: err.message };
      }
    }
  );

  ipcMain.handle('modrinth:getProject', async (_event, slugOrId: string) => {
    try {
      return await modrinthClient.getProject(slugOrId);
    } catch (err: any) {
      console.error('Error getting project metadata:', err);
      return null;
    }
  });

  ipcMain.handle('modrinth:getVersions', async (_event, slugOrId: string, filter?: { loader?: string; mcVersion?: string }) => {
    try {
      return await modrinthClient.getProjectVersions(slugOrId, {
        loader: filter?.loader,
        gameVersion: filter?.mcVersion,
      });
    } catch (err: any) {
      console.error('Error getting project versions:', err);
      return [];
    }
  });

  ipcMain.handle(
    'modrinth:install',
    async (
      _event,
      slugOrId: string,
      options?: {
        type?: string;
        mcVersion?: string;
        loader?: string;
        versionId?: string;
        modsOnly?: boolean;
        cleanInstall?: boolean;
      }
    ) => {
      try {
        await instanceConfig.load();
        const active = instanceConfig.getActiveInstance();
        if (!active?.rootDir) {
          throw new Error(mainTr('Please select an active instance in the Instances tab first.', 'Silakan pilih instance aktif terlebih dahulu di tab Instances.'));
        }

        const activeKey = instanceConfig.get().activeInstance;
        const pType = options?.type ?? 'mod';
        let gameVersion = options?.mcVersion ?? active.gameVersion;
        let loader = options?.loader ?? active.loader;

        if (!gameVersion || !loader) {
          try {
            const inspected = await instanceDetector.inspectGameDir(active.rootDir, {
              id: activeKey ?? 'custom',
              name: active.name,
              launcher: active.launcher as LauncherType,
            });
            if (inspected.gameVersion) gameVersion = inspected.gameVersion;
            if (inspected.loader) loader = inspected.loader;

            if (activeKey && (gameVersion || loader)) {
              instanceConfig.saveInstance(activeKey, {
                ...active,
                gameVersion: gameVersion ?? active.gameVersion,
                loader: loader ?? active.loader,
              });
              await instanceConfig.save();
            }
          } catch {}
        }

        if (pType === 'modpack' || slugOrId.endsWith('.mrpack')) {
          const isTLMods = await resolveIsTLMods(active);
          const caps = getLauncherCapabilities(active.launcher, {
            rootDir: active.rootDir,
            mode: active.mode,
            activeContainer: active.activeContainer,
            isTLMods,
          });
          if (!caps.supportsModpack) {
            throw new Error(
              caps.incompatibilityReason ??
              mainTr(
              `Launcher "${active.launcher}" does not support the .mrpack format directly. Use a third-party launcher such as TLauncher or Legacy Launcher for modpacks.`,
              `Launcher "${active.launcher}" tidak mendukung format .mrpack secara langsung. Gunakan launcher pihak ketiga seperti TLauncher atau Legacy Launcher untuk modpack.`
            )
            );
          }

          let targetVersion: any;
          if (options?.versionId) {
            targetVersion = await modrinthClient.getVersion(options.versionId);
          } else {
            let versions = await modrinthClient.getProjectVersions(slugOrId, {
              loader: loader ?? undefined,
              gameVersion: gameVersion ?? undefined,
            });

            if (!versions || versions.length === 0) {
              throw new Error(mainTr(`No compatible modpack version found for ${slugOrId}`, `Tidak ditemukan versi modpack yang cocok untuk ${slugOrId}`));
            }
            targetVersion = versions[0];
          }

          const primaryFile = targetVersion.files.find((f: any) => f.primary) ?? targetVersion.files[0];
          if (!primaryFile) throw new Error(mainTr('No valid modpack (.mrpack) download file found', 'Tidak ada berkas unduhan modpack (.mrpack) yang valid'));
          const safeFilename = path.basename(primaryFile.filename);

          const tempDir = path.join(active.rootDir, '.loadmoder', 'temp');
          await mkdir(tempDir, { recursive: true });
          const tempMrpackPath = path.join(tempDir, safeFilename);

          const packLabel = targetVersion.name || slugOrId;
          const notifier = createDownloadNotifier(`mrpack-${Date.now()}`, packLabel, getMainWindow);
          try {
            await modrinthClient.download(primaryFile.url, tempMrpackPath, {
              sha512: primaryFile.hashes.sha512,
              size: primaryFile.size,
              onProgress: notifier.onProgress,
            });
            notifier.done();
          } catch (dlErr) {
            notifier.failed();
            throw dlErr;
          }

          const unpacker = new ModpackUnpacker(modrinthClient);
          let packLoader = loader ?? active.loader ?? 'fabric';
          let packGameVersion = gameVersion ?? active.gameVersion ?? '1.20.1';

          try {
            const inspectedIndex = await unpacker.inspect(tempMrpackPath);
            if (inspectedIndex.dependencies) {
              for (const [dep, ver] of Object.entries(inspectedIndex.dependencies)) {
                const lower = dep.toLowerCase();
                if (lower.includes('fabric')) packLoader = 'fabric';
                else if (lower.includes('neoforge')) packLoader = 'neoforge';
                else if (lower.includes('forge')) packLoader = 'forge';
                else if (lower.includes('quilt')) packLoader = 'quilt';
                if (lower === 'minecraft' && typeof ver === 'string') packGameVersion = ver;
              }
            }
          } catch {}

          const container = await ModpackProfileManager.resolveContainerForLoader(
            active.rootDir,
            packLoader,
            packGameVersion,
            active.launcher
          );

          await BaselineManager.createBaselineOnce(container.containerDir);

          const activeProfile = await ModpackProfileManager.getActiveProfile(container.containerDir);
          if (activeProfile?.activeProfile || options?.cleanInstall) {
            await ModpackProfileManager.saveActiveToProfile(container.containerDir);
            await ModpackProfileManager.clearContainerLiveFiles(container.containerDir);
          }

          const downloadsDir = ModpackProfileManager.getDownloadsDir(container.containerDir);
          await mkdir(downloadsDir, { recursive: true });
          const targetVaultPath = path.join(downloadsDir, safeFilename);

          if (path.resolve(tempMrpackPath) !== path.resolve(targetVaultPath)) {
            await copyFile(tempMrpackPath, targetVaultPath);
            await rm(tempMrpackPath, { force: true }).catch(() => {});
          }

          const modsOnly = options?.modsOnly ?? false;
          const unpackResult = await unpacker.install(targetVaultPath, {
            instanceDir: container.containerDir,
            targetEnv: 'client',
            modsOnly,
          });

          const profileId = path
            .basename(safeFilename, '.mrpack')
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, '_');

          await ModpackProfileManager.createProfileAfterInstall(container.containerDir, {
            id: profileId,
            name: packLabel,
            versionId: unpackResult.index.versionId || targetVersion.id,
            loader: container.matchedLoader,
            gameVersion: packGameVersion,
          });

          await ModpackProfileManager.syncProfilesFromDownloads(container.containerDir);

          const packGraph = new DependencyGraph(
            container.containerDir,
            packGameVersion ?? '',
            container.matchedLoader
          );
          await packGraph.load();
          registerMrpackFilesToGraph(packGraph, unpackResult.index, { modsOnly });
          await packGraph.save();

          await ModpackProfileManager.saveActiveToProfile(container.containerDir);

          await ModpackProfileManager.setActiveProfileInfo(container.containerDir, {
            activeProfile: profileId,
            name: packLabel,
            versionId: unpackResult.index.versionId || targetVersion.id,
            loader: container.matchedLoader,
            gameVersion: packGameVersion,
            updatedAt: new Date().toISOString(),
          });

          const activeKey = instanceConfig.get().activeInstance;
          if (activeKey && instanceConfig.get().instances[activeKey]) {
            const inst = instanceConfig.get().instances[activeKey];
            inst.mode = 'modpack';
            inst.activeContainer = container.containerName;
            inst.modsDir = path.join(container.containerDir, 'mods');
            if (packGameVersion) inst.gameVersion = packGameVersion;
            if (container.matchedLoader) inst.loader = container.matchedLoader as any;
            await instanceConfig.save();
          }

          const win = getMainWindow?.();
          safeSend(win, 'mods:changed');
          safeSend(win, 'instances:changed');

          return {
            success: true,
            message: mainTr(
              `Modpack "${packLabel}" installed & activated in container ${container.containerName} (${unpackResult.installedFiles.length} files processed).`,
              `Modpack "${packLabel}" berhasil dipasang & diaktifkan di wadah ${container.containerName} (${unpackResult.installedFiles.length} berkas diproses).`
            ),
          };
        }

        const assetBaseDir =
          active.mode === 'modpack' && active.modsDir
            ? path.dirname(active.modsDir)
            : active.rootDir;

        if (pType === 'shader') {
          let targetVersion: any;
          if (options?.versionId) {
            targetVersion = await modrinthClient.getVersion(options.versionId);
          } else {
            const versions = await modrinthClient.getProjectVersions(slugOrId, {});
            if (!versions || versions.length === 0) throw new Error(mainTr('Shader version not found', 'Versi shader tidak ditemukan'));
            targetVersion = versions[0];
          }

          const primaryFile = targetVersion.files.find((f: any) => f.primary) ?? targetVersion.files[0];
          const shaderDir =
            active.mode === 'modpack'
              ? path.join(assetBaseDir, 'shaderpacks')
              : (active.shaderpacksDir || path.join(active.rootDir, 'shaderpacks'));
          await mkdir(shaderDir, { recursive: true });
          const safeName = path.basename(primaryFile.filename);
          const dest = path.join(shaderDir, safeName);
          const notifier = createDownloadNotifier(`shader-${safeName}`, safeName, getMainWindow);
          try {
            await modrinthClient.download(primaryFile.url, dest, {
              sha512: primaryFile.hashes.sha512,
              size: primaryFile.size,
              onProgress: notifier.onProgress,
            });
            notifier.done();
          } catch (dlErr) {
            notifier.failed();
            throw dlErr;
          }

          const graph = new DependencyGraph(active.rootDir, gameVersion ?? '', loader ?? '');
          await graph.load();
          graph.registerAsset('shader', slugOrId, {
            filename: safeName,
            sha512: primaryFile.hashes.sha512,
          });

          let depCount = 0;
          try {
            const project = await modrinthClient.getProject(slugOrId).catch(() => undefined);
            const depResult = await resolveAndInstallDependencies({
              mainModSlug: slugOrId,
              mainVersion: targetVersion,
              project,
              modsDir: active.modsDir,
              gameVersion: gameVersion ?? active.gameVersion ?? '',
              loader: loader ?? active.loader ?? '',
              graph,
            });
            depCount = depResult.installed.length;
          } catch (depErr) {
            console.warn('Shader dependency resolution note:', depErr);
          }

          await graph.save();
          desktopOverlayService.triggerAssetReload('shader');

          const depMsg = depCount > 0 ? ` (+ ${depCount} dependensi otomatis dipasang)` : '';
          return { success: true, message: `Shader pack ${safeName} berhasil dipasang.${depMsg}` };
        }

        if (pType === 'resourcepack') {
          let targetVersion: any;
          if (options?.versionId) {
            targetVersion = await modrinthClient.getVersion(options.versionId);
          } else {
            const versions = await modrinthClient.getProjectVersions(slugOrId, {});
            if (!versions || versions.length === 0) throw new Error(mainTr('Resource pack version not found', 'Versi resource pack tidak ditemukan'));
            targetVersion = versions[0];
          }

          const primaryFile = targetVersion.files.find((f: any) => f.primary) ?? targetVersion.files[0];
          const rpDir =
            active.mode === 'modpack'
              ? path.join(assetBaseDir, 'resourcepacks')
              : (active.resourcepacksDir || path.join(active.rootDir, 'resourcepacks'));
          await mkdir(rpDir, { recursive: true });
          const safeName = path.basename(primaryFile.filename);
          const dest = path.join(rpDir, safeName);
          const notifier = createDownloadNotifier(`rp-${safeName}`, safeName, getMainWindow);
          try {
            await modrinthClient.download(primaryFile.url, dest, {
              sha512: primaryFile.hashes.sha512,
              size: primaryFile.size,
              onProgress: notifier.onProgress,
            });
            notifier.done();
          } catch (dlErr) {
            notifier.failed();
            throw dlErr;
          }

          const graph = new DependencyGraph(active.rootDir, gameVersion ?? '', loader ?? '');
          await graph.load();
          graph.registerAsset('resourcepack', slugOrId, {
            filename: safeName,
            sha512: primaryFile.hashes.sha512,
          });

          let depCount = 0;
          try {
            const project = await modrinthClient.getProject(slugOrId).catch(() => undefined);
            const depResult = await resolveAndInstallDependencies({
              mainModSlug: slugOrId,
              mainVersion: targetVersion,
              project,
              modsDir: active.modsDir,
              gameVersion: gameVersion ?? active.gameVersion ?? '',
              loader: loader ?? active.loader ?? '',
              graph,
            });
            depCount = depResult.installed.length;
          } catch (depErr) {
            console.warn('Resource pack dependency resolution note:', depErr);
          }

          await graph.save();
          desktopOverlayService.triggerAssetReload('resourcepack');

          const depMsg = depCount > 0 ? ` (+ ${depCount} dependensi otomatis dipasang)` : '';
          return { success: true, message: `Resource pack ${safeName} berhasil dipasang.${depMsg}` };
        }

        const instanceLoader = (active.loader ?? '').toLowerCase();
        const requestedLoader = (options?.loader ?? instanceLoader).toLowerCase();
        if (instanceLoader && requestedLoader && instanceLoader !== requestedLoader) {
          const isCompatible =
            (instanceLoader === 'quilt' && requestedLoader === 'fabric') ||
            (instanceLoader === 'fabric' && requestedLoader === 'quilt');
          if (!isCompatible) {
            throw new Error(
              mainTr(
                `Incompatible: You tried installing a mod for ${requestedLoader.toUpperCase()}, but the active instance uses ${instanceLoader.toUpperCase()}.`,
                `Tidak Kompatibel: Anda mencoba memasang mod untuk loader ${requestedLoader.toUpperCase()}, tetapi instance aktif menggunakan ${instanceLoader.toUpperCase()}.`
              )
            );
          }
        }
        const effectiveLoader = instanceLoader || requestedLoader || undefined;
        const effectiveGameVersion = (active.gameVersion ?? options?.mcVersion ?? '').trim() || undefined;

        let targetVersion: any;
        if (options?.versionId) {
          targetVersion = await modrinthClient.getVersion(options.versionId);
        } else {
          const versions = await modrinthClient.getProjectVersions(slugOrId, {
            loader: effectiveLoader,
            gameVersion: effectiveGameVersion,
          });

          if (!versions || versions.length === 0) {
            const infoLoader = effectiveLoader ? `loader ${effectiveLoader.toUpperCase()}` : 'loader apapun';
            const infoVer = effectiveGameVersion ? `Minecraft ${effectiveGameVersion}` : 'versi apapun';
            throw new Error(
              mainTr(
                `No compatible version found for "${slugOrId}" on ${infoVer} with ${infoLoader}.`,
                `Tidak ditemukan versi yang cocok untuk "${slugOrId}" pada ${infoVer} dengan ${infoLoader}.`
              )
            );
          }
          targetVersion = versions.find((v: any) => v.version_type === 'release') ?? versions[0];
        }

        if (effectiveLoader && targetVersion.loaders && targetVersion.loaders.length > 0) {
          const versionLoaders = targetVersion.loaders.map((l: string) => l.toLowerCase());
          const isLoaderMatch =
            versionLoaders.includes(effectiveLoader) ||
            (effectiveLoader === 'quilt' && versionLoaders.includes('fabric'));

          if (!isLoaderMatch) {
            throw new Error(
              mainTr(
                `Incompatible: Mod "${targetVersion.name || slugOrId}" (${versionLoaders.join(', ')}) does not match the active instance loader (${effectiveLoader.toUpperCase()}).`,
                `Tidak Kompatibel: Mod "${targetVersion.name || slugOrId}" (${versionLoaders.join(', ')}) tidak cocok untuk loader instance aktif (${effectiveLoader.toUpperCase()}).`
              )
            );
          }
        }

        if (effectiveGameVersion && targetVersion.game_versions && targetVersion.game_versions.length > 0) {
          const isGameVerMatch = targetVersion.game_versions.includes(effectiveGameVersion);
          if (!isGameVerMatch) {
            throw new Error(
              mainTr(
                `Incompatible: Mod "${targetVersion.name || slugOrId}" supports (${targetVersion.game_versions.join(', ')}), which does not match active Minecraft (${effectiveGameVersion}).`,
                `Tidak Kompatibel: Mod "${targetVersion.name || slugOrId}" mendukung versi (${targetVersion.game_versions.join(', ')}), tidak cocok untuk Minecraft instance aktif (${effectiveGameVersion}).`
              )
            );
          }
        }

        const primaryFile = targetVersion.files.find((f: any) => f.primary) ?? targetVersion.files[0];
        if (!primaryFile) throw new Error(mainTr('No downloadable file found for this version.', 'Tidak ada berkas unduhan pada versi ini.'));

        const safeDest = path.basename(primaryFile.filename);
        const destPath = path.join(active.modsDir, safeDest);

        const instanceDir = active.rootDir;
        const graph = new DependencyGraph(instanceDir, gameVersion ?? '', loader ?? '');
        await graph.load();

        const incompatibilities = (targetVersion.dependencies ?? []).filter(
          (d: any) => d.dependency_type === 'incompatible'
        );
        for (const inc of incompatibilities) {
          const incId = inc.project_id || inc.version_id;
          if (incId) {
            const conflict = graph.findMod(incId);
            if (conflict) {
              throw new Error(
                mainTr(
                  `Conflict: Mod "${targetVersion.name || slugOrId}" is incompatible with installed "${conflict.entry.filename}".`,
                  `Bentrok: Mod "${targetVersion.name || slugOrId}" tidak kompatibel dengan "${conflict.entry.filename}" yang sudah terpasang.`
                )
              );
            }
          }
        }

        const reverseConflicts = graph.checkIncompatibilities([targetVersion.project_id, slugOrId]);
        if (reverseConflicts.length > 0) {
          throw new Error(
            mainTr(
              `Conflict: Installed mod(s) "${reverseConflicts.join(', ')}" report incompatibility with this mod.`,
              `Bentrok: Mod "${reverseConflicts.join(', ')}" yang sudah terpasang menyatakan tidak kompatibel dengan mod ini.`
            )
          );
        }

        const existingMod = graph.findMod(slugOrId) || graph.findMod(targetVersion.project_id);
        if (existingMod) {
          if (existingMod.entry.versionId === targetVersion.id || existingMod.entry.filename === safeDest) {
            return {
              success: false,
              error: mainTr(
                `Mod "${existingMod.entry.filename}" with the same version is already installed in this instance.`,
                `Mod "${existingMod.entry.filename}" dengan versi yang sama sudah terpasang di instance ini.`
              ),
            };
          }
          const oldPath = path.join(active.modsDir, existingMod.entry.filename);
          await rm(oldPath, { force: true });
          await rm(`${oldPath}.disabled`, { force: true });
          graph.removeMod(existingMod.slug);
        }

        const diskJars = await readdir(active.modsDir).catch(() => [] as string[]);
        for (const jar of diskJars) {
          if (jar !== safeDest && isSameModJarDuplicate(jar, slugOrId)) {
            await rm(path.join(active.modsDir, jar), { force: true });
            await rm(path.join(active.modsDir, `${jar}.disabled`), { force: true });
          }
        }

        const notifier = createDownloadNotifier(`mod-${safeDest}`, safeDest, getMainWindow);
        try {
          await modrinthClient.download(primaryFile.url, destPath, {
            sha512: primaryFile.hashes.sha512,
            size: primaryFile.size,
            onProgress: notifier.onProgress,
          });
          notifier.done();
        } catch (dlErr) {
          notifier.failed();
          throw dlErr;
        }

        graph.registerMod(slugOrId, {
          versionId: targetVersion.id,
          projectId: targetVersion.project_id,
          versionNumber: targetVersion.version_number,
          filename: safeDest,
          sha512: primaryFile.hashes.sha512,
          isRoot: true,
          dependencies: (targetVersion.dependencies ?? []).map((d: any) => d.project_id).filter(Boolean),
        });

        let depCount = 0;
        const installedDepPaths: string[] = [];
        try {
          const project = await modrinthClient.getProject(slugOrId).catch(() => undefined);
          let depNotifier: any = null;
          const depResult = await resolveAndInstallDependencies({
            mainModSlug: slugOrId,
            mainVersion: targetVersion,
            project,
            modsDir: active.modsDir,
            gameVersion: effectiveGameVersion ?? active.gameVersion ?? '',
            loader: effectiveLoader ?? active.loader ?? '',
            graph,
            onDownloadProgress: (info) => {
              if (!depNotifier || depNotifier.name !== info.name) {
                depNotifier = {
                  name: info.name,
                  notifier: createDownloadNotifier(`dep-${info.name}`, info.name, getMainWindow),
                };
              }
              depNotifier.notifier.onProgress(info.received, info.total);
              if (info.received >= info.total && info.total > 0) {
                depNotifier.notifier.done();
              }
            },
          });
          depCount = depResult.installed.length;
          for (const dep of depResult.installed) {
            installedDepPaths.push(path.join(active.modsDir, dep.filename));
          }
        } catch (depErr) {
          console.warn('Dependency resolution notice:', depErr);
        }

        await graph.save();
        await profileSnapshotManager.syncActiveProfile();

        const targetPaths = [...installedDepPaths, destPath];
        const dispatchRes = desktopOverlayService.dispatchModAction({
          action: 'install',
          target: safeDest,
          targetPaths,
          enable: true,
          reason: 'Dipasang melalui LoadModer',
        });

        const win = getMainWindow?.();
        safeSend(win, 'mods:changed');
        desktopOverlayService.notifyRenderer('mods:changed');

        const depMsg = depCount > 0 ? ` (+ ${depCount} dependensi otomatis dipasang)` : '';
        const liveNote =
          desktopOverlayService.getStatus().connectedClients > 0
            ? dispatchRes.appliedImmediately
              ? ' • Dikirim ke Companion Mod (Homescreen Hot-Swap).'
              : ' • Masuk Staged Queue (akan diterapkan di Homescreen).'
            : '';
        return { success: true, message: mainTr(`Successfully installed ${safeDest}${depMsg}${liveNote}`, `Berhasil menginstal ${safeDest}${depMsg}${liveNote}`) };
      } catch (err: any) {
        console.error('Error installing project:', err);
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'modrinth:installLocalMrpack',
    async (
      event,
      customFilePath?: string,
      options?: { modsOnly?: boolean; cleanInstall?: boolean }
    ) => {
      try {
        await instanceConfig.load();
        const active = instanceConfig.getActiveInstance();
        if (!active?.rootDir) throw new Error(mainTr('Please select an active instance first.', 'Silakan pilih instance aktif terlebih dahulu.'));

        const isTLMods = await resolveIsTLMods(active);
        const caps = getLauncherCapabilities(active.launcher, {
          rootDir: active.rootDir,
          mode: active.mode,
          activeContainer: active.activeContainer,
          isTLMods,
        });
        if (!caps.supportsModpack) {
          throw new Error(
            caps.incompatibilityReason ??
            mainTr(
              `Launcher "${active.launcher}" does not support the .mrpack format directly. Use a third-party launcher such as TLauncher or Legacy Launcher for modpacks.`,
              `Launcher "${active.launcher}" tidak mendukung format .mrpack secara langsung. Gunakan launcher pihak ketiga seperti TLauncher atau Legacy Launcher untuk modpack.`
            )
          );
        }

        let mrpackPath = customFilePath;
        if (!mrpackPath) {
          const win = BrowserWindow.fromWebContents(event.sender);
          const res = await showOpenDialogSafe(win, {
            properties: ['openFile'],
            filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }],
            title: mainTr('Select .mrpack Modpack File', 'Pilih Berkas .mrpack Modpack'),
          });
          if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
            win.webContents.focus();
          }
          if (res.canceled || res.filePaths.length === 0) return { success: false };
          mrpackPath = res.filePaths[0];
        }

        const unpacker = new ModpackUnpacker(modrinthClient);
        let packLoader = active.loader ?? 'fabric';
        let packGameVersion = active.gameVersion ?? '1.20.1';
        let packTitle = path.basename(mrpackPath, '.mrpack');

        try {
          const modpackIndex = await unpacker.inspect(mrpackPath);
          if (modpackIndex.name) packTitle = modpackIndex.name;
          if (modpackIndex.dependencies) {
            for (const [dep, ver] of Object.entries(modpackIndex.dependencies)) {
              const lower = dep.toLowerCase();
              if (lower.includes('fabric')) packLoader = 'fabric';
              else if (lower.includes('neoforge')) packLoader = 'neoforge';
              else if (lower.includes('forge')) packLoader = 'forge';
              else if (lower.includes('quilt')) packLoader = 'quilt';
              if (lower === 'minecraft' && typeof ver === 'string') packGameVersion = ver;
            }
          }
        } catch {}

        const container = await ModpackProfileManager.resolveContainerForLoader(
          active.rootDir,
          packLoader,
          packGameVersion,
          active.launcher
        );

        await BaselineManager.createBaselineOnce(container.containerDir);

        const activeProfile = await ModpackProfileManager.getActiveProfile(container.containerDir);
        if (activeProfile?.activeProfile) {
          await ModpackProfileManager.saveActiveToProfile(container.containerDir);
          await ModpackProfileManager.clearContainerLiveFiles(container.containerDir);
        }

        const downloadsDir = ModpackProfileManager.getDownloadsDir(container.containerDir);
        await mkdir(downloadsDir, { recursive: true });

        const safeFilename = path.basename(mrpackPath);
        const vaultPath = path.join(downloadsDir, safeFilename);
        if (path.resolve(mrpackPath) !== path.resolve(vaultPath)) {
          await copyFile(mrpackPath, vaultPath);
        }

        const modsOnly = options?.modsOnly ?? false;
        const result = await unpacker.install(vaultPath, {
          instanceDir: container.containerDir,
          targetEnv: 'client',
          modsOnly,
        });

        const profileId = path
          .basename(safeFilename, '.mrpack')
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '_');

        await ModpackProfileManager.createProfileAfterInstall(container.containerDir, {
          id: profileId,
          name: packTitle,
          versionId: result.index.versionId || '1.0.0',
          loader: container.matchedLoader,
          gameVersion: packGameVersion,
        });

        await ModpackProfileManager.syncProfilesFromDownloads(container.containerDir);

        const packGraph = new DependencyGraph(
          container.containerDir,
          packGameVersion ?? '',
          container.matchedLoader
        );
        await packGraph.load();
        registerMrpackFilesToGraph(packGraph, result.index, { modsOnly });
        await packGraph.save();

        await ModpackProfileManager.saveActiveToProfile(container.containerDir);

        await ModpackProfileManager.setActiveProfileInfo(container.containerDir, {
          activeProfile: profileId,
          name: packTitle,
          versionId: result.index.versionId || '1.0.0',
          loader: container.matchedLoader,
          gameVersion: packGameVersion,
          updatedAt: new Date().toISOString(),
        });

        const activeKey = instanceConfig.get().activeInstance;
        if (activeKey && instanceConfig.get().instances[activeKey]) {
          const inst = instanceConfig.get().instances[activeKey];
          inst.mode = 'modpack';
          inst.activeContainer = container.containerName;
          inst.modsDir = path.join(container.containerDir, 'mods');
          if (packGameVersion) inst.gameVersion = packGameVersion;
          if (container.matchedLoader) inst.loader = container.matchedLoader as any;
          await instanceConfig.save();
        }

        const win = getMainWindow?.();
        safeSend(win, 'mods:changed');
        safeSend(win, 'instances:changed');

        return {
          success: true,
          message: mainTr(
            `Modpack "${result.index.name}" installed & activated in container ${container.containerName} (${result.installedFiles.length} files processed).`,
            `Modpack "${result.index.name}" berhasil dipasang & diaktifkan di wadah ${container.containerName} (${result.installedFiles.length} berkas diproses).`
          ),
        };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('modpack:resolveContainer', async (_event, loader?: string, gameVersion?: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) return null;

      const container = await ModpackProfileManager.resolveContainerForLoader(
        active.rootDir,
        loader,
        gameVersion,
        active.launcher
      );

      const activeProfile = await ModpackProfileManager.getActiveProfile(container.containerDir);

      return {
        containerDir: container.containerDir,
        containerName: container.containerName,
        matchedLoader: container.matchedLoader,
        launcher: active.launcher,
        activeProfile: activeProfile?.activeProfile ?? null,
        activeProfileName: activeProfile?.name ?? activeProfile?.activeProfile ?? null,
      };
    } catch {
      return null;
    }
  });

  ipcMain.handle('modpack:inspect', async (_event, filePath: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active instance', 'Tidak ada instance aktif'));

      const unpacker = new ModpackUnpacker(modrinthClient);
      const index = await unpacker.inspect(filePath);

      let packLoader = active.loader ?? 'fabric';
      let packGameVersion = active.gameVersion ?? '1.20.1';
      if (index.dependencies) {
        for (const [dep, ver] of Object.entries(index.dependencies)) {
          const lower = dep.toLowerCase();
          if (lower.includes('fabric')) packLoader = 'fabric';
          else if (lower.includes('neoforge')) packLoader = 'neoforge';
          else if (lower.includes('forge')) packLoader = 'forge';
          else if (lower.includes('quilt')) packLoader = 'quilt';
          if (lower === 'minecraft' && typeof ver === 'string') packGameVersion = ver;
        }
      }

      const container = await ModpackProfileManager.resolveContainerForLoader(
        active.rootDir,
        packLoader,
        packGameVersion,
        active.launcher
      );

      const activeProfile = await ModpackProfileManager.getActiveProfile(container.containerDir);

      return {
        name: index.name,
        versionId: index.versionId,
        gameVersion: packGameVersion,
        loader: packLoader,
        containerName: container.containerName,
        containerDir: container.containerDir,
        activeProfile: activeProfile?.activeProfile ?? null,
        activeProfileName: activeProfile?.name ?? activeProfile?.activeProfile ?? null,
      };
    } catch (err: any) {
      return { error: err.message };
    }
  });

  ipcMain.handle('modpack:listProfiles', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) return [];

      const targetDir = active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
      return await ModpackProfileManager.listProfiles(targetDir);
    } catch (err: any) {
      console.error('List modpack profiles error:', err);
      return [];
    }
  });

  ipcMain.handle('modpack:switchProfile', async (_event, profileId: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active instance', 'Instance belum aktif'));

      const targetDir = active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
      await ModpackProfileManager.activateProfile(targetDir, profileId);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('modpack:disableActive', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active instance', 'Instance belum aktif'));

      const targetDir = active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
      await ModpackProfileManager.disableProfile(targetDir);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('modpack:removeProfile', async (_event, profileId: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active instance', 'Instance belum aktif'));

      const targetDir = active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
      await ModpackProfileManager.removeProfile(targetDir, profileId);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('modpack:manualSaveProfile', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active instance', 'Instance belum aktif'));

      const targetDir = active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
      const res = await ModpackProfileManager.manualSaveTLModsProfile(targetDir);
      return { success: true, profile: res.profile, filesCount: res.filesCount };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'modpack:export',
    async (
      event,
      options: {
        format: 'mrpack' | 'zip';
        name: string;
        version: string;
        summary?: string;
        includeConfigs?: boolean;
        includeResourcepacks?: boolean;
        includeShaderpacks?: boolean;
        profileId?: string;
      }
    ) => {
      try {
        await instanceConfig.load();
        const active = instanceConfig.getActiveInstance();
        if (!active?.rootDir && !active?.modsDir) {
          throw new Error(mainTr('Please select an active instance first.', 'Silakan pilih instance aktif terlebih dahulu.'));
        }

        const win = BrowserWindow.fromWebContents(event.sender);
        const ext = options.format === 'mrpack' ? 'mrpack' : 'zip';
        const safeBaseName = (options.name || 'modpack').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
        const defaultFilename = `${safeBaseName}-${options.version || '1.0.0'}.${ext}`;

        const res = await showSaveDialogSafe(win, {
          title: 'Simpan Ekspor Modpack',
          defaultPath: defaultFilename,
          filters: [
            options.format === 'mrpack'
              ? { name: 'Modrinth Modpack (*.mrpack)', extensions: ['mrpack'] }
              : { name: 'ZIP Archive (*.zip)', extensions: ['zip'] },
          ],
        });
        if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
          win.webContents.focus();
        }

        if (res.canceled || !res.filePath) {
          return { success: false, error: 'Dibatalkan oleh pengguna' };
        }

        let sourceProfileDir: string | undefined = undefined;
        const effectiveModsDir = active.modsDir;
        const effectiveInstanceDir = active.rootDir || (active.modsDir ? path.dirname(active.modsDir) : '');

        if (options.profileId && effectiveInstanceDir) {
          if (!PROFILE_ID_RE.test(options.profileId)) {
            throw new Error(mainTr('Invalid modpack profile ID', 'ID profil modpack tidak valid'));
          }
          const profilesRoot = ModpackProfileManager.getProfilesDir(effectiveInstanceDir);
          const profilePath = path.join(profilesRoot, options.profileId);
          if (!isPathInsideDir(profilePath, profilesRoot)) {
            throw new Error(mainTr('Invalid modpack profile ID', 'ID profil modpack tidak valid'));
          }
          try {
            const st = await stat(profilePath);
            if (st.isDirectory()) {
              sourceProfileDir = profilePath;
            }
          } catch {}
        }

        const result = await modpackExporter.exportModpack({
          format: options.format,
          instanceDir: effectiveInstanceDir,
          modsDir: effectiveModsDir,
          outputPath: res.filePath,
          name: options.name,
          version: options.version,
          summary: options.summary,
          gameVersion: active.gameVersion || '1.20.1',
          loader: active.loader || 'fabric',
          includeConfigs: options.includeConfigs ?? true,
          includeResourcepacks: options.includeResourcepacks ?? false,
          includeShaderpacks: options.includeShaderpacks ?? false,
          sourceProfileDir,
        });

        return {
          success: true,
          outputPath: result.outputPath,
          filesCount: result.filesCount,
          sizeBytes: result.sizeBytes,
        };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('snapshots:list', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active) return [];
      return await profileSnapshotManager.listSnapshots(active);
    } catch {
      return [];
    }
  });

  ipcMain.handle('snapshots:create', async (_event, note?: string) => {
    try {
      await instanceConfig.load();
      const activeKey = instanceConfig.get().activeInstance;
      const active = instanceConfig.getActiveInstance();
      if (!active || !activeKey) throw new Error(mainTr('No active instance', 'Tidak ada instance aktif'));
      const snapshot = await profileSnapshotManager.createBackupPoint(activeKey, active, note);
      return { success: true, snapshot };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('snapshots:restore', async (_event, snapshotId: string) => {
    try {
      await instanceConfig.load();
      const activeKey = instanceConfig.get().activeInstance;
      const active = instanceConfig.getActiveInstance();
      if (!active || !activeKey) throw new Error(mainTr('No active instance', 'Tidak ada instance aktif'));
      const res = await profileSnapshotManager.restoreBackupPoint(activeKey, active, snapshotId);
      return { success: true, restoredCount: res.restoredCount };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('snapshots:delete', async (_event, snapshotId: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active) throw new Error(mainTr('No active instance', 'Tidak ada instance aktif'));
      const ok = await profileSnapshotManager.deleteSnapshot(active, snapshotId);
      return { success: ok };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('snapshots:saveCurrent', async () => {
    try {
      await instanceConfig.load();
      const activeKey = instanceConfig.get().activeInstance;
      const active = instanceConfig.getActiveInstance();
      if (!active || !activeKey) throw new Error(mainTr('No active instance', 'Tidak ada instance aktif'));
      const res = await profileSnapshotManager.saveCurrentSnapshot(activeKey, active, {
        preserveLiveFiles: true,
      });
      const win = getMainWindow?.();
      safeSend(win, 'instances:changed');
      safeSend(win, 'mods:changed');
      return { success: true, snapshot: res.snapshot, savedCount: res.savedCount };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('snapshots:switchProfile', async (_event, loader: string, gameVersion: string) => {
    try {
      await assertMinecraftNotRunning("berpindah profil versi");
      await instanceConfig.load();
      const cfg = instanceConfig.get();
      const activeKey = cfg.activeInstance;
      if (!activeKey) throw new Error(mainTr('No active instance', 'Tidak ada instance aktif'));
      const res = await profileSnapshotManager.switchProfile(activeKey, loader, gameVersion);
      const active = instanceConfig.getActiveInstance();
      if (active?.modsDir && active?.rootDir) {
        setupWatcher(active.modsDir, active.rootDir, getMainWindow);
      }
      const win = getMainWindow?.();
      safeSend(win, 'instances:changed');
      safeSend(win, 'mods:changed');
      return { success: true, savedCount: res.savedCount, restoredCount: res.restoredCount };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('logs:analyze', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) throw new Error(mainTr('No active instance', 'Instance belum aktif'));
      return await logAnalyzer.analyze(active.rootDir);
    } catch (err: any) {
      return {
        hasLogs: false,
        findings: [],
        error: err.message,
      };
    }
  });

  ipcMain.handle('logs:getLatestLog', async () => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) return '';
      return await logAnalyzer.getLatestLog(active.rootDir);
    } catch {
      return '';
    }
  });

  ipcMain.handle('bisect:status', async (_event, customDir?: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      const modsDir = customDir ?? active?.modsDir;
      if (!modsDir) return { active: false };

      const statePath = path.join(modsDir, '.loadmoder_bisect.json');
      const s = await stat(statePath).catch(() => null);
      if (!s) return { active: false };

      return { active: true, runner: true };
    } catch {
      return { active: false };
    }
  });

  ipcMain.handle('bisect:step', async (_event, action: 'start' | 'good' | 'bad' | 'reset', customDir?: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      const modsDir = customDir ?? active?.modsDir;
      if (!modsDir) throw new Error(mainTr('Mods folder is not configured.', 'Folder mods belum ditentukan.'));

      const runner = new BisectRunner(modsDir);
      if (action === 'start') {
        const res = await runner.start();
        return {
          success: true,
          message: `Sesi bisect dimulai. Sedang menguji ${res.testingCount} dari ${res.totalMods} mod.`,
        };
      } else if (action === 'good' || action === 'bad') {
        const res = await runner.report(action);
        if (res.finished) {
          return {
            success: true,
            message: `Penyebab crash ditemukan: ${res.culprit}`,
            culprit: res.culprit,
            finished: true,
          };
        }
        return {
          success: true,
          message: `Langkah ${res.step}: Tersisa ${res.remaining} kandidat mod untuk diuji.`,
          remaining: res.remaining,
          step: res.step,
          finished: false,
        };
      } else if (action === 'reset') {
        await runner.reset();
        return { success: true, message: 'Sesi bisect dibatalkan dan seluruh mod dipulihkan ke status semula.' };
      }
      return { success: false, message: mainTr('Unrecognized bisect action.', 'Aksi bisect tidak dikenali.') };
    } catch (err: any) {
      return { success: false, error: err.message, message: err.message };
    }
  });

  ipcMain.handle('dialog:selectMrpack', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const res = await showOpenDialogSafe(win, {
      properties: ['openFile'],
      filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }],
      title: mainTr('Select .mrpack Modpack File', 'Pilih Berkas .mrpack Modpack'),
    });
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.focus();
    }
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('updater:check', async () => {
    return await desktopUpdater.check();
  });

  ipcMain.handle('updater:checkCached', async (_event, fileName: string, expectedSha256?: string, expectedSize?: number, expectedSha512?: string) => {
    return await desktopUpdater.checkCached(fileName, expectedSha256, expectedSize, expectedSha512);
  });

  ipcMain.handle('updater:download', async (event, assetUrl: string, fileName: string, expectedSha256?: string, expectedSize?: number, expectedSha512?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow?.();
    return await desktopUpdater.download(assetUrl, fileName, expectedSha256, expectedSize, expectedSha512, (progress) => {
      safeSend(win, 'updater:progress', progress);
    });
  });

  ipcMain.handle('updater:install', async (_event, filePath: string, silent: boolean = false) => {
    return await desktopUpdater.install(filePath, silent);
  });

  desktopOverlayService.onStatusChange((status) => {
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'overlay:statusChanged', status);
    }
  });

  desktopOverlayService.onFlashbackStateChange((state) => {
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'flashback:stateChanged', state);
    }
  });

  desktopOverlayService.setRadialDirectActionHandlers({
    onTogglePrivacy: async () => {
      const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      const next = normalizePrivacyGuardConfig({ enabled: !current.privacyGuard.enabled }, current.privacyGuard);
      const updated = await updateDesktopSettings({ privacyGuard: next });
      desktopOverlayService.setPrivacyGuard(next);
      const win = getMainWindow?.();
      if (win && !win.isDestroyed() && win.isVisible()) {
        safeSend(win, 'app:settingsChanged', updated);
      }
      desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    },
    onTogglePerf: async () => {
      const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      const nextMode = current.performanceMode.mode === 'on' ? 'off' : 'on';
      const next = normalizePerformanceModeConfig({ mode: nextMode }, current.performanceMode);
      const updated = await updateDesktopSettings({ performanceMode: next });
      desktopOverlayService.setPerformanceMode(next);
      const win = getMainWindow?.();
      if (win && !win.isDestroyed() && win.isVisible()) {
        safeSend(win, 'app:settingsChanged', updated);
      }
      desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    },
  });

  desktopOverlayService.onClientConfigSync(async (cfg) => {
    try {
      const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      let base = current;
      let powerChanged = false;
      if (
        cfg.powerProfile &&
        cfg.powerProfile !== current.powerProfile &&
        cfg.powerProfile !== 'custom'
      ) {
        base = applyPowerProfilePreset(current, cfg.powerProfile, 'manual');
        powerChanged = true;
      }

      const patch: Record<string, unknown> = {
        ...(powerChanged ? base : {}),
        overlayKeybind: cfg.keybind,
      };
      if (typeof cfg.overlayEnabled === 'boolean') {
        patch.overlayEnabled = cfg.overlayEnabled;
      }
      if (typeof cfg.world3dLyricsEnabled === 'boolean') {
        patch.world3dLyricsEnabled = cfg.world3dLyricsEnabled;
      }
      if (cfg.overlayRenderMode && cfg.overlayRenderMode !== base.overlayRenderMode) {
        patch.overlayRenderMode = cfg.overlayRenderMode;
        patch.preferNativeOverlay = cfg.overlayRenderMode !== 'osr';
        if (!powerChanged) {
          patch.powerProfile = 'custom';
          patch.powerProfileSource = 'manual';
        }
        powerChanged = true;
      }
      if (cfg.blurMode && cfg.blurMode !== base.blurMode) {
        patch.blurMode = cfg.blurMode;
        patch.performanceMode = {
          ...base.performanceMode,
          reduceBlur: cfg.blurMode === 'reduced',
        };
        if (!powerChanged) {
          patch.powerProfile = 'custom';
          patch.powerProfileSource = 'manual';
        }
        powerChanged = true;
      }
      if (cfg.hudConfig) {
        patch.hudConfig = cfg.hudConfig;
      }
      if (cfg.streamChatHud) {
        patch.streamChat = {
          ...current.streamChat,
          pinned: cfg.streamChatHud.pinned,
          position: cfg.streamChatHud.position,
          compact: cfg.streamChatHud.compact,
          maxMessages: cfg.streamChatHud.maxMessages,
        };
      }
      if (cfg.voiceHud) {
        patch.voiceHud = { ...cfg.voiceHud };
      }
      if (cfg.musicHud) {
        patch.musicHud = { ...cfg.musicHud };
      }
      if (cfg.waypointHud) {
        patch.waypointHud = { ...cfg.waypointHud };
      }
      if (cfg.chatHistory) {
        patch.chatHistory = {
          ...cfg.chatHistory,
          mentionKeywords: [...cfg.chatHistory.mentionKeywords],
        };
      }
      if (typeof cfg.autoMuteGameMusic === 'boolean') {
        patch.music = {
          ...current.music,
          autoMuteGameMusic: cfg.autoMuteGameMusic,
        };
      }
      if (cfg.radialKeybind) {
        patch.radialWheel = {
          ...current.radialWheel,
          keybind: { ...cfg.radialKeybind },
        };
      }
      if (cfg.privacyGuard) {
        patch.privacyGuard = {
          ...current.privacyGuard,
          enabled: cfg.privacyGuard.enabled,
          censorCoords: cfg.privacyGuard.censorCoords,
          censorServerIp: cfg.privacyGuard.censorServerIp,
          censorWorldName: cfg.privacyGuard.censorWorldName,
          censorChatAndPlayers: cfg.privacyGuard.censorChatAndPlayers,
        };
      }
      const updated = await updateDesktopSettings(patch);
      if (powerChanged) {
        desktopOverlayService.setPerformanceMode(updated.performanceMode);
        desktopOverlayService.setOverlayIdleUnloadSec(updated.overlayIdleUnloadSec);
        desktopOverlayService.setWorld3dLyricsEnabled(updated.world3dLyricsEnabled);
        desktopOverlayService.setSmtcSyncMode(updated.smtcSyncMode);
        desktopOverlayService.setPowerProfile(
          updated.powerProfile,
          updated.preferNativeOverlay,
          updated.overlayRenderMode,
          updated.blurMode
        );
      }
      safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
      desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
      lifecycleHooks?.onDesktopSettingsChanged?.();
    } catch (err) {
      console.warn('[LoadModer IPC] Failed to sync client config:', err);
    }
  });

  const syncGraphAfterQueuedRemovals = async (modsDir: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.rootDir) return;
      const graph = new DependencyGraph(active.rootDir);
      await graph.load();
      await graph.reconcileWithDisk(modsDir, active.rootDir);
      await graph.save();
    } catch {}
  };

  const applySingleLockedOp = async (op: {
    action: 'toggle' | 'remove';
    modsDir: string;
    fileName: string;
    enable?: boolean;
  }) => {
    if (op.action === 'toggle') {
      await toggleModFile(op.modsDir, op.fileName, Boolean(op.enable), { skipProcessGuard: true });
    } else if (op.action === 'remove') {
      const safeTarget = resolveModPathSafe(op.modsDir, op.fileName);
      await rm(safeTarget, { force: true });
      await syncGraphAfterQueuedRemovals(op.modsDir);
    }
    await profileSnapshotManager.syncActiveProfile().catch(() => {});
    safeSend(getMainWindow?.(), 'mods:changed');
    desktopOverlayService.notifyRenderer('mods:changed');
  };

  desktopOverlayService.setLockedOpsApplier(
    async (ops) => {
      const touchedDirs = new Set<string>();
      for (const op of ops) {
        try {
          if (op.action === 'toggle') {
            await toggleModFile(op.modsDir, op.fileName, Boolean(op.enable), { skipProcessGuard: true });
          } else if (op.action === 'remove') {
            const safeTarget = resolveModPathSafe(op.modsDir, op.fileName);
            await rm(safeTarget, { force: true });
            touchedDirs.add(op.modsDir);
          }
        } catch (err) {
          console.warn(`[LoadModer Relaunch] Failed pending op ${op.action} on ${op.fileName}:`, err);
        }
      }
      for (const dir of touchedDirs) {
        await syncGraphAfterQueuedRemovals(dir);
      }
      await profileSnapshotManager.syncActiveProfile().catch(() => {});
      safeSend(getMainWindow?.(), 'mods:changed');
      desktopOverlayService.notifyRenderer('mods:changed');
    },
    applySingleLockedOp
  );

  ipcMain.handle('overlay:getStatus', async () => {
    return desktopOverlayService.getStatus();
  });

  ipcMain.handle('overlay:setEnabled', async (_event, enabled: boolean) => {
    const nextEnabled = Boolean(enabled);
    const updated = await updateDesktopSettings({ overlayEnabled: nextEnabled });
    const status = await desktopOverlayService.setEnabled(nextEnabled);
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'app:settingsChanged', updated);
    }
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return status;
  });

  ipcMain.handle('overlay:setPauseOnOpen', async (_event, enabled: boolean) => {
    await syncSharedOverlayConfig({ pauseOnOpen: Boolean(enabled) });
    return desktopOverlayService.setPauseOnOpen(Boolean(enabled));
  });

  ipcMain.handle('overlay:setScale', async (_event, scale: number) => {
    return desktopOverlayService.setOverlayScale(Number(scale));
  });

  ipcMain.handle('overlay:setKeybind', async (_event, rawKeybind: unknown) => {
    const normalized = normalizeOverlayKeybind(rawKeybind);
    const updatedSettings = await updateDesktopSettings({ overlayKeybind: normalized });
    const status = desktopOverlayService.setOverlayKeybind(normalized);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updatedSettings);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updatedSettings);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return status;
  });

  ipcMain.handle('overlay:setHudConfig', async (_event, rawHudConfig: unknown) => {
    const currentSettings = isDesktopSettingsLoaded()
      ? getCachedDesktopSettings()
      : await loadDesktopSettings();
    const normalized = normalizeHudPinConfig(rawHudConfig, currentSettings.hudConfig);
    const updatedSettings = await updateDesktopSettings({ hudConfig: normalized });
    const status = desktopOverlayService.setHudConfig(normalized);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updatedSettings);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updatedSettings);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return status;
  });

  ipcMain.handle('companion:getStatus', async () => {
    await instanceConfig.load();
    const active = instanceConfig.getActiveInstance();
    const status = await getCompanionModStatus(active ?? null);
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    return {
      ...status,
      appVersion: APP_VERSION,
      onboardingDismissed: settings.companionOnboardingDismissedVersion === APP_VERSION,
    };
  });

  ipcMain.handle('companion:install', async (_event, targetId?: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active?.modsDir) {
        return { success: false, error: mainTr('No active Minecraft instance selected.', 'Instance Minecraft aktif belum dipilih.') };
      }
      const status = await getCompanionModStatus(active ?? null);
      const artifact = targetId
        ? status.availableTargets.find((a) => a.id === targetId) ?? status.recommendedTarget
        : status.recommendedTarget;
      if (!artifact) {
        return {
          success: false,
          error: mainTr(
          `Companion Mod is not yet available for ${active.loader || 'fabric'} MC ${active.gameVersion || '?'}.`,
          `Belum tersedia Companion Mod untuk ${active.loader || 'fabric'} MC ${active.gameVersion || '?'}.`
        ),
        };
      }
      const res = await installCompanionModToInstance(active.modsDir, artifact);
      await profileSnapshotManager.syncActiveProfile().catch(() => {});
      safeSend(getMainWindow?.(), 'mods:changed');
      desktopOverlayService.notifyRenderer('mods:changed');
      return { success: true, fileName: res.fileName, installedPath: res.installedPath };
    } catch (err: any) {
      return { success: false, error: err?.message || mainTr('Failed to install Companion Mod.', 'Gagal memasang Companion Mod.') };
    }
  });

  ipcMain.handle('companion:exportZip', async (event, targetId?: string) => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      const { artifacts } = await listHybridCompanionArtifacts();
      const status = await getCompanionModStatus(active ?? null);
      const artifact = targetId
        ? artifacts.find((a) => a.id === targetId) ?? status.recommendedTarget ?? artifacts[0]
        : status.recommendedTarget ?? artifacts[0];
      if (!artifact) {
        return { success: false, error: mainTr('Companion Mod package is not available to export yet.', 'Paket Companion Mod belum tersedia untuk diekspor.') };
      }
      const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow?.();
      const defaultName = `LoadModer-Companion-${artifact.loader}-mc${artifact.mcVersion}.zip`;
      const saveRes = await showSaveDialogSafe(win, {
        title: 'Simpan Paket ZIP LoadModer Companion Mod',
        defaultPath: path.join(os.homedir(), 'Downloads', defaultName),
        filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
      });
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.focus();
      }
      if (saveRes.canceled || !saveRes.filePath) {
        return { success: false, canceled: true };
      }
      const exported = await exportCompanionModZip(artifact, saveRes.filePath);
      shell.showItemInFolder(exported.zipPath);
      return { success: true, zipPath: exported.zipPath, fileName: exported.fileName };
    } catch (err: any) {
      return { success: false, error: err?.message || mainTr('Failed to create ZIP package.', 'Gagal membuat paket ZIP.') };
    }
  });

  ipcMain.handle('companion:dismissOnboarding', async () => {
    const updated = await updateDesktopSettings({ companionOnboardingDismissedVersion: APP_VERSION });
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    return { success: true };
  });

  ipcMain.handle('app:getDesktopSettings', async () => {
    if (!isDesktopSettingsLoaded()) {
      return await loadDesktopSettings();
    }
    return getCachedDesktopSettings();
  });

  ipcMain.handle('app:setMinimizeToTray', async (_event, enabled: boolean) => {
    const updated = await updateDesktopSettings({ minimizeToTray: Boolean(enabled) });
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return updated;
  });

  ipcMain.handle('app:setLanguage', async (_event, rawLang: unknown) => {
    const updated = await updateDesktopSettings({ language: rawLang === 'id' ? 'id' : 'en' });
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return updated;
  });

  ipcMain.handle('app:getHardwareProfile', async () => {
    return getCachedHardwareProfile();
  });

  ipcMain.handle('app:setPowerProfile', async (_event, rawProfile: unknown) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const profile = normalizePowerProfileId(rawProfile, current.powerProfile);
    const nextSettings = applyPowerProfilePreset(current, profile, 'manual');
    const updated = await updateDesktopSettings(nextSettings);
    desktopOverlayService.setPerformanceMode(updated.performanceMode);
    desktopOverlayService.setOverlayIdleUnloadSec(updated.overlayIdleUnloadSec);
    desktopOverlayService.setWorld3dLyricsEnabled(updated.world3dLyricsEnabled);
    desktopOverlayService.setSmtcSyncMode(updated.smtcSyncMode);
    desktopOverlayService.setPowerProfile(
      updated.powerProfile,
      updated.preferNativeOverlay,
      updated.overlayRenderMode,
      updated.blurMode
    );
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'app:settingsChanged', updated);
    }
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return { settings: updated, status: desktopOverlayService.getStatus() };
  });

  ipcMain.handle('app:updatePowerCompatSettings', async (_event, rawPatch: Record<string, unknown>) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const patch = rawPatch && typeof rawPatch === 'object' ? rawPatch : {};
    const nextOverlayEnabled =
      typeof patch.overlayEnabled === 'boolean' ? patch.overlayEnabled : current.overlayEnabled;
    const nextHibernateOnPlay =
      typeof patch.hibernateOnPlay === 'boolean' ? patch.hibernateOnPlay : current.hibernateOnPlay;
    const nextIdleUnloadSec =
      patch.overlayIdleUnloadSec !== undefined
        ? normalizeOverlayIdleUnloadSec(patch.overlayIdleUnloadSec, current.overlayIdleUnloadSec)
        : current.overlayIdleUnloadSec;
    const nextRenderMode =
      patch.overlayRenderMode !== undefined
        ? normalizeOverlayRenderModePreference(patch.overlayRenderMode, current.preferNativeOverlay)
        : current.overlayRenderMode;
    const nextBlurMode =
      patch.blurMode !== undefined
        ? normalizeOverlayBlurMode(patch.blurMode, current.blurMode)
        : current.blurMode;
    const nextLitematicaDefault =
      patch.litematicaDefaultMode !== undefined
        ? normalizeLitematicaDefaultMode(patch.litematicaDefaultMode, current.litematicaDefaultMode)
        : current.litematicaDefaultMode;
    const nextWorld3dLyrics =
      typeof patch.world3dLyricsEnabled === 'boolean'
        ? patch.world3dLyricsEnabled
        : current.world3dLyricsEnabled;
    const nextSmtcSyncMode =
      patch.smtcSyncMode !== undefined
        ? normalizeSmtcSyncMode(patch.smtcSyncMode, current.smtcSyncMode)
        : current.smtcSyncMode;
    const nextScreenshotWatcher =
      typeof patch.screenshotWatcherEnabled === 'boolean'
        ? patch.screenshotWatcherEnabled
        : current.screenshotWatcherEnabled;
    const nextPerf =
      patch.performanceMode !== undefined
        ? normalizePerformanceModeConfig(
            { ...current.performanceMode, ...(patch.performanceMode as Record<string, unknown>) },
            current.performanceMode
          )
        : {
            ...current.performanceMode,
            ...(patch.blurMode !== undefined ? { reduceBlur: nextBlurMode === 'reduced' } : {}),
          };
    const nextCompat =
      patch.compat !== undefined
        ? normalizeCompatSettings(
            {
              ...current.compat,
              ...(patch.compat as Record<string, unknown>),
              moduleOverrides: {
                ...current.compat.moduleOverrides,
                ...(((patch.compat as Record<string, unknown>)?.moduleOverrides as Record<string, unknown>) || {}),
              },
            },
            current.compat
          )
        : current.compat;

    // Flip profile to 'custom' when individual performance/power knobs are edited manually
    const isPowerKnobChanged =
      patch.hibernateOnPlay !== undefined ||
      patch.overlayIdleUnloadSec !== undefined ||
      patch.overlayRenderMode !== undefined ||
      patch.blurMode !== undefined ||
      patch.performanceMode !== undefined ||
      patch.litematicaDefaultMode !== undefined ||
      patch.world3dLyricsEnabled !== undefined ||
      patch.smtcSyncMode !== undefined;

    const updated = await updateDesktopSettings({
      overlayEnabled: nextOverlayEnabled,
      hibernateOnPlay: nextHibernateOnPlay,
      overlayIdleUnloadSec: nextIdleUnloadSec,
      overlayRenderMode: nextRenderMode,
      preferNativeOverlay: nextRenderMode !== 'osr',
      blurMode: nextBlurMode,
      performanceMode: nextPerf,
      litematicaDefaultMode: nextLitematicaDefault,
      world3dLyricsEnabled: nextWorld3dLyrics,
      smtcSyncMode: nextSmtcSyncMode,
      screenshotWatcherEnabled: nextScreenshotWatcher,
      compat: nextCompat,
      ...(isPowerKnobChanged
        ? { powerProfile: 'custom' as const, powerProfileSource: 'manual' as const }
        : {}),
    });

    desktopOverlayService.setPerformanceMode(updated.performanceMode);
    desktopOverlayService.setOverlayIdleUnloadSec(updated.overlayIdleUnloadSec);
    desktopOverlayService.setWorld3dLyricsEnabled(updated.world3dLyricsEnabled);
    desktopOverlayService.setSmtcSyncMode(updated.smtcSyncMode);
    desktopOverlayService.setPowerProfile(
      updated.powerProfile,
      updated.preferNativeOverlay,
      updated.overlayRenderMode,
      updated.blurMode
    );

    if (typeof patch.overlayEnabled === 'boolean' && patch.overlayEnabled !== current.overlayEnabled) {
      await desktopOverlayService.setEnabled(updated.overlayEnabled);
    } else if (typeof patch.screenshotWatcherEnabled === 'boolean') {
      if (updated.overlayEnabled && updated.screenshotWatcherEnabled) {
        void syncScreenshotWatcherToActive();
      } else {
        screenshotWatcherService.stop();
      }
    }

    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'app:settingsChanged', updated);
    }
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return { settings: updated, status: desktopOverlayService.getStatus() };
  });

  ipcMain.handle('app:setHibernateOnPlay', async (_event, enabled: boolean) => {
    const updated = await updateDesktopSettings({
      hibernateOnPlay: Boolean(enabled),
      powerProfile: 'custom',
      powerProfileSource: 'manual',
    });
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'app:settingsChanged', updated);
    }
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return updated;
  });

  ipcMain.handle('app:setPreferNativeOverlay', async (_event, enabled: boolean) => {
    const nextMode = Boolean(enabled) ? 'auto' : 'osr';
    const updated = await updateDesktopSettings({
      preferNativeOverlay: Boolean(enabled),
      overlayRenderMode: nextMode,
      powerProfile: 'custom',
      powerProfileSource: 'manual',
    });
    const status = desktopOverlayService.setOverlayRenderModePreference(updated.overlayRenderMode);
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'app:settingsChanged', updated);
    }
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    lifecycleHooks?.onDesktopSettingsChanged?.();
    return { settings: updated, status };
  });

  ipcMain.handle('app:showMainWindow', async () => {
    lifecycleHooks?.onHideTrayMenu?.();
    lifecycleHooks?.onShowMainWindow?.();
    return { success: true };
  });

  ipcMain.handle('app:hideTrayMenu', async () => {
    lifecycleHooks?.onHideTrayMenu?.();
    return { success: true };
  });

  ipcMain.handle('app:quit', async () => {
    lifecycleHooks?.onQuitApp?.();
    return { success: true };
  });

  ipcMain.handle('overlay:close', async () => {
    desktopOverlayService.closeOverlay();
    return { success: true };
  });

  ipcMain.handle('overlay:relaunchMinecraft', async () => {
    return { success: desktopOverlayService.relaunchMinecraft() };
  });

  ipcMain.handle('overlay:cancelPendingOp', async (_event, idOrFileName: string) => {
    const cancelled = desktopOverlayService.cancelPendingLockedOp(String(idOrFileName || ''));
    return { success: cancelled, status: desktopOverlayService.getStatus() };
  });

  ipcMain.handle('overlay:getJbrStatus', async (_event, mcVersion?: string) => {
    const active = instanceConfig.getActiveInstance();
    const resolvedVer = mcVersion || desktopOverlayService.getStatus().context.mcVersion || active?.gameVersion;
    return {
      ...getJbrRuntimeStatus(resolvedVer),
      enhancedHotSwapEnabled: getCachedDesktopSettings().enhancedHotSwapRuntime,
      activeInMinecraft: Boolean(desktopOverlayService.getStatus().context.enhancedHotSwap),
    };
  });

  ipcMain.handle('overlay:setEnhancedHotSwap', async (_event, enabled: boolean) => {
    const updated = await updateDesktopSettings({ enhancedHotSwapRuntime: Boolean(enabled) });
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyStatusUpdated();
    return { success: true, settings: updated, status: desktopOverlayService.getStatus() };
  });

  ipcMain.handle('overlay:installJbr', async (_event, options?: { mcVersion?: string; switchNow?: boolean }) => {
    const active = instanceConfig.getActiveInstance();
    const resolvedVer =
      options?.mcVersion || desktopOverlayService.getStatus().context.mcVersion || active?.gameVersion;
    const major = resolveJbrMajorForMcVersion(resolvedVer);

    const emitProgress = () => {
      const snap = desktopOverlayService.getStatus();
      desktopOverlayService.notifyStatusUpdated();
      safeSend(getMainWindow?.(), 'overlay:statusChanged', snap);
    };

    const res = await installJbrRuntime(major, () => {
      emitProgress();
    });
    if (!res.success) {
      emitProgress();
      return { success: false, error: res.error };
    }

    const updated = await updateDesktopSettings({ enhancedHotSwapRuntime: true });
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    emitProgress();

    let relaunched = false;
    if (options?.switchNow && desktopOverlayService.getStatus().connectedClients > 0) {
      relaunched = desktopOverlayService.relaunchMinecraft();
    }
    return {
      success: true,
      major,
      javaExePath: res.javaExePath,
      relaunched,
      status: desktopOverlayService.getStatus(),
    };
  });

  ipcMain.handle('overlay:triggerAssetReload', async (_event, assetType: 'shader' | 'resourcepack' | 'all') => {
    const validType = assetType === 'shader' || assetType === 'resourcepack' ? assetType : 'all';
    return { success: desktopOverlayService.triggerAssetReload(validType) };
  });

  ipcMain.handle(
    'overlay:dispatchModAction',
    async (
      _event,
      action: {
        action: 'install' | 'update' | 'toggle' | 'remove';
        target: string;
        targetPaths?: string[];
        enable?: boolean;
        reason: string;
      }
    ) => {
      return desktopOverlayService.dispatchModAction(action);
    }
  );

  const resolveActiveScreenshotsDir = async (): Promise<string> => {
    await instanceConfig.load();
    const active = instanceConfig.getActiveInstance();
    if (!active) return '';
    const baseDir =
      active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir;
    return baseDir ? path.join(baseDir, 'screenshots') : '';
  };

  const syncScreenshotWatcherToActive = async (): Promise<void> => {
    try {
      const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      if (!settings.overlayEnabled || !settings.screenshotWatcherEnabled) {
        screenshotWatcherService.stop();
        return;
      }
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      const baseDir =
        active?.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active?.rootDir;
      await screenshotWatcherService.watchInstanceDir(baseDir);
    } catch {}
  };

  desktopOverlayService.setKillSwitchLifecycleHook((enabled) => {
    if (!enabled) {
      screenshotWatcherService.stop();
      streamChatService.stopAll();
      obsWebSocketClient.disconnect();
    } else {
      void syncScreenshotWatcherToActive();
    }
  });

  screenshotWatcherService.removeAllListeners('added');
  screenshotWatcherService.on('added', (item) => {
    safeSend(getMainWindow?.(), 'media:screenshotAdded', item);
    desktopOverlayService.notifyRenderer('media:screenshotAdded', item);
  });

  obsWebSocketClient.removeAllListeners('status');
  obsWebSocketClient.on('status', (obsStatus) => {
    safeSend(getMainWindow?.(), 'obs:statusChanged', obsStatus);
    desktopOverlayService.notifyRenderer('obs:statusChanged', obsStatus);
  });

  const toHudStreamChatPayload = (msg: {
    id: string;
    platform: 'twitch' | 'youtube';
    author: string;
    color: string;
    text: string;
  }) => ({
    id: msg.id,
    platform: msg.platform,
    author: msg.author,
    color: msg.color,
    text: msg.text,
  });

  const buildStreamChatSyncSnapshot = () => {
    const st = streamChatService.getStatus();
    return {
      messages: streamChatService.getMessages().map(toHudStreamChatPayload),
      connected: Boolean(st.twitchConnected || st.youtubeConnected),
    };
  };

  desktopOverlayService.setStreamChatSyncProvider(buildStreamChatSyncSnapshot);

  streamChatService.removeAllListeners('message');
  streamChatService.on('message', (msg) => {
    desktopOverlayService.notifyRenderer('streamChat:message', msg);
    const cur = getCachedDesktopSettings();
    if (cur.privacyGuard.streamerMode && cur.streamChat.pinned) {
      desktopOverlayService.pushStreamChatMessage(toHudStreamChatPayload(msg));
    }
  });
  streamChatService.removeAllListeners('status');
  streamChatService.on('status', (chatStatus) => {
    desktopOverlayService.notifyRenderer('streamChat:statusChanged', chatStatus);
    const cur = getCachedDesktopSettings();
    if (cur.privacyGuard.streamerMode && cur.streamChat.pinned) {
      const snap = buildStreamChatSyncSnapshot();
      desktopOverlayService.syncStreamChatMessages(snap.messages, snap.connected);
    }
  });

  void syncScreenshotWatcherToActive();

  ipcMain.handle('overlay:setPrivacyGuard', async (_event, rawConfig: unknown) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const normalized = normalizePrivacyGuardConfig(rawConfig, current.privacyGuard);
    const updated = await updateDesktopSettings({ privacyGuard: normalized });
    if (!normalized.streamerMode) {
      streamChatService.stopAll();
      desktopOverlayService.setStreamChatHudConfig({
        pinned: false,
        position: updated.streamChat.position,
        compact: updated.streamChat.compact,
        maxMessages: updated.streamChat.maxMessages,
      });
      desktopOverlayService.clearStreamChatHud();
    } else if (updated.streamChat.pinned) {
      desktopOverlayService.setStreamChatHudConfig({
        pinned: true,
        position: updated.streamChat.position,
        compact: updated.streamChat.compact,
        maxMessages: updated.streamChat.maxMessages,
      });
      const snap = buildStreamChatSyncSnapshot();
      desktopOverlayService.syncStreamChatMessages(snap.messages, snap.connected);
    }
    const status = desktopOverlayService.setPrivacyGuard(normalized);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return status;
  });

  ipcMain.handle('overlay:setPerformanceMode', async (_event, rawConfig: unknown) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const normalized = normalizePerformanceModeConfig(rawConfig, current.performanceMode);
    const updated = await updateDesktopSettings({ performanceMode: normalized });
    const status = desktopOverlayService.setPerformanceMode(normalized);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return status;
  });

  ipcMain.handle('overlay:setRadialConfig', async (_event, rawConfig: unknown) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const normalized = normalizeRadialWheelConfig(rawConfig, current.radialWheel);
    const updated = await updateDesktopSettings({ radialWheel: normalized });
    const status = desktopOverlayService.setRadialWheelConfig(normalized);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return status;
  });

  ipcMain.handle('overlay:beginCleanCapture', async (_event, options?: { enableCleanCapture?: boolean }) => {
    return await desktopOverlayService.beginCleanCapture(options);
  });

  ipcMain.handle('overlay:endCleanCapture', async (_event, options?: { restoreFullscreenAfterRecord?: boolean }) => {
    return desktopOverlayService.endCleanCapture(options);
  });

  ipcMain.handle('media:getSettings', async () => {
    const s = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    return {
      recorder: s.recorder,
      defaultOutputDir: getDefaultRecordingsDir(),
    };
  });

  ipcMain.handle('media:updateSettings', async (_event, rawRecorder: unknown) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const normalized = normalizeRecorderSettings(rawRecorder, current.recorder);
    const updated = await updateDesktopSettings({ recorder: normalized });
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return { recorder: updated.recorder, defaultOutputDir: getDefaultRecordingsDir() };
  });

  ipcMain.handle('media:getRecorderState', async () => {
    return getRecorderRuntimeState();
  });

  ipcMain.handle('media:dispatchRecorderCommand', async (_event, command: RecorderCommandPayload) => {
    const dispatched = await desktopOverlayService.dispatchRecorderCommand(command);
    return { success: dispatched, state: getRecorderRuntimeState() };
  });

  ipcMain.handle('media:reportRecorderState', async (_event, state: Partial<RecorderRuntimeSnapshot>) => {
    const next = setRecorderRuntimeState(state);
    desktopOverlayService.notifyRecorderModeChanged(next.mode);
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && win.isVisible()) {
      safeSend(win, 'media:recorderStateChanged', next);
    }
    desktopOverlayService.notifyRenderer('media:recorderStateChanged', next);
    return next;
  });

  ipcMain.handle('media:reportRecorderResult', async (_event, result: RecorderResultPayload) => {
    safeSend(getMainWindow?.(), 'media:recorderResult', result);
    desktopOverlayService.notifyRenderer('media:recorderResult', result);
    return { success: true };
  });

  ipcMain.handle('media:getCaptureSources', async (_event, options?: { forceRefresh?: boolean }) => {
    try {
      return { success: true, sources: await listCaptureSources(options) };
    } catch (err: any) {
      return { success: false, sources: [], error: err?.message || 'Failed to enumerate capture sources' };
    }
  });

  ipcMain.handle(
    'media:startStream',
    async (_event, payload: { kind: 'recording' | 'replay' | 'clip'; format: 'webm' | 'mp4'; outputDir?: string }) => {
      try {
        const s = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
        const started = await startMediaFileStream({
          kind: payload.kind,
          format: payload.format,
          outputDir: payload.outputDir || s.recorder.outputDir,
        });
        return { success: true, ...started };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to start media stream' };
      }
    }
  );

  ipcMain.handle(
    'media:appendStreamChunk',
    async (_event, payload: { streamId: string; bytes: Uint8Array }) => {
      try {
        const res = await appendMediaFileChunk(payload.streamId, payload.bytes);
        return { success: true, ...res };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to write media chunk' };
      }
    }
  );

  ipcMain.handle('media:finishStream', async (_event, streamId: string) => {
    try {
      const saved = await finishMediaFileStream(streamId);
      return { success: true, ...saved };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to finalize media stream' };
    }
  });

  ipcMain.handle('media:abortStream', async (_event, streamId: string) => {
    await abortMediaFileStream(streamId).catch(() => {});
    return { success: true };
  });

  ipcMain.handle(
    'media:saveRecording',
    async (
      _event,
      payload: { bytes: Uint8Array; kind: 'recording' | 'replay' | 'clip'; format: 'webm' | 'mp4'; outputDir?: string }
    ) => {
      try {
        const s = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
        const saved = await saveMediaBufferToDisk({
          bytes: payload.bytes,
          kind: payload.kind,
          format: payload.format,
          outputDir: payload.outputDir || s.recorder.outputDir,
        });
        return { success: true, ...saved };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to save recording' };
      }
    }
  );

  ipcMain.handle('media:openRecordingsFolder', async (_event, customDir?: string) => {
    try {
      const s = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      const dir = path.resolve((customDir || s.recorder.outputDir || '').trim() || getDefaultRecordingsDir());
      const existing = await stat(dir).catch(() => null);
      if (existing && !existing.isDirectory()) {
        return { success: false, error: 'Target bukan direktori rekaman yang valid' };
      }
      await mkdir(dir, { recursive: true });
      const info = await stat(dir).catch(() => null);
      if (!info || !info.isDirectory()) {
        return { success: false, error: 'Target bukan direktori rekaman yang valid' };
      }
      await shell.openPath(dir);
      return { success: true, dir };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to open recordings folder' };
    }
  });

  ipcMain.handle('obs:getSettings', async () => {
    const s = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    return { settings: s.obs, status: obsWebSocketClient.getStatus() };
  });

  ipcMain.handle('obs:connect', async (_event, rawCfg?: { host?: string; port?: number; password?: string; autoConnect?: boolean }) => {
    try {
      const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      if (!current.overlayEnabled) {
        return { success: false, status: obsWebSocketClient.getStatus(), error: 'In-Game Overlay is disabled' };
      }
      const normalized = normalizeObsSettings(rawCfg ?? current.obs, current.obs);
      await updateDesktopSettings({ obs: normalized });
      const status = await obsWebSocketClient.connect(normalized.host, normalized.port, normalized.password);
      return { success: true, status };
    } catch (err: any) {
      return { success: false, status: obsWebSocketClient.getStatus(), error: err?.message || 'OBS connection failed' };
    }
  });

  ipcMain.handle('obs:disconnect', async () => {
    obsWebSocketClient.disconnect();
    return { success: true, status: obsWebSocketClient.getStatus() };
  });

  ipcMain.handle('obs:action', async (_event, action: 'startRecord' | 'stopRecord' | 'togglePause' | 'saveReplay' | 'refresh') => {
    try {
      let status = obsWebSocketClient.getStatus();
      if (action === 'startRecord') status = await obsWebSocketClient.startRecord();
      else if (action === 'stopRecord') status = await obsWebSocketClient.stopRecord();
      else if (action === 'togglePause') status = await obsWebSocketClient.toggleRecordPause();
      else if (action === 'saveReplay') status = await obsWebSocketClient.saveReplayBuffer();
      else status = await obsWebSocketClient.refreshObsState();
      return { success: true, status };
    } catch (err: any) {
      return { success: false, status: obsWebSocketClient.getStatus(), error: err?.message || 'OBS action failed' };
    }
  });

  ipcMain.handle('obs:setScene', async (_event, sceneName: string) => {
    try {
      const status = await obsWebSocketClient.setCurrentScene(String(sceneName || ''));
      return { success: true, status };
    } catch (err: any) {
      return { success: false, status: obsWebSocketClient.getStatus(), error: err?.message || 'Failed to switch OBS scene' };
    }
  });

  ipcMain.handle(
    'screenshots:list',
    async (_event, options?: { query?: string; dateFilter?: 'all' | 'today' | '7d' | '30d' }) => {
      await syncScreenshotWatcherToActive();
      const dir = await resolveActiveScreenshotsDir();
      const items = await listScreenshotsInDir(dir, options);
      return { dir, items };
    }
  );

  ipcMain.handle('screenshots:readDataUrl', async (_event, fileName: string) => {
    try {
      const dir = await resolveActiveScreenshotsDir();
      const dataUrl = await readScreenshotDataUrl(dir, fileName);
      return { success: true, dataUrl };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to read screenshot' };
    }
  });

  ipcMain.handle('screenshots:copyToClipboard', async (_event, fileName: string) => {
    try {
      const dir = await resolveActiveScreenshotsDir();
      const fullPath = resolveScreenshotPathSafe(dir, fileName);
      const img = nativeImage.createFromPath(fullPath);
      if (img.isEmpty()) {
        return { success: false, error: 'Image could not be decoded' };
      }
      clipboard.writeImage(img);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to copy screenshot' };
    }
  });

  ipcMain.handle('screenshots:delete', async (_event, fileName: string) => {
    try {
      const dir = await resolveActiveScreenshotsDir();
      await deleteScreenshotSafe(dir, fileName);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to delete screenshot' };
    }
  });

  ipcMain.handle('screenshots:openFolder', async () => {
    const dir = await resolveActiveScreenshotsDir();
    if (!dir) return { success: false, error: 'Active instance not selected' };
    await mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return { success: true, dir };
  });

  ipcMain.handle('streamChat:getState', async () => {
    const s = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    return {
      settings: s.streamChat,
      status: streamChatService.getStatus(),
      messages: streamChatService.getMessages(),
    };
  });

  ipcMain.handle('streamChat:updateSettings', async (_event, rawCfg: unknown) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const normalized = normalizeStreamChatSettings(rawCfg, current.streamChat);
    const updated = await updateDesktopSettings({ streamChat: normalized });
    const effectivePinned = Boolean(updated.privacyGuard.streamerMode && updated.streamChat.pinned);
    desktopOverlayService.setStreamChatHudConfig({
      pinned: effectivePinned,
      position: updated.streamChat.position,
      compact: updated.streamChat.compact,
      maxMessages: updated.streamChat.maxMessages,
    });
    if (effectivePinned) {
      const snap = buildStreamChatSyncSnapshot();
      desktopOverlayService.syncStreamChatMessages(snap.messages, snap.connected);
    }
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return { settings: updated.streamChat };
  });

  ipcMain.handle('streamChat:clearMessages', async () => {
    streamChatService.clearMessages();
    desktopOverlayService.clearStreamChatHud();
    return { success: true };
  });

  ipcMain.handle('streamChat:connectTwitch', async (_event, channel: string) => {
    try {
      const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      if (!current.overlayEnabled) {
        return { success: false, status: streamChatService.getStatus(), error: 'In-Game Overlay is disabled' };
      }
      const normalized = normalizeStreamChatSettings({ ...current.streamChat, twitchChannel: channel }, current.streamChat);
      await updateDesktopSettings({ streamChat: normalized });
      const status = await streamChatService.connectTwitch(normalized.twitchChannel);
      return { success: true, status };
    } catch (err: any) {
      return { success: false, status: streamChatService.getStatus(), error: err?.message || 'Failed to connect Twitch chat' };
    }
  });

  ipcMain.handle('streamChat:disconnectTwitch', async () => {
    streamChatService.disconnectTwitch();
    return { success: true, status: streamChatService.getStatus() };
  });

  ipcMain.handle('streamChat:connectYouTube', async (_event, urlOrId: string) => {
    try {
      const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      if (!current.overlayEnabled) {
        return { success: false, status: streamChatService.getStatus(), error: 'In-Game Overlay is disabled' };
      }
      const normalized = normalizeStreamChatSettings({ ...current.streamChat, youtubeVideoId: urlOrId }, current.streamChat);
      await updateDesktopSettings({ streamChat: normalized });
      const status = await streamChatService.connectYouTube(urlOrId);
      return { success: true, status };
    } catch (err: any) {
      return { success: false, status: streamChatService.getStatus(), error: err?.message || 'Failed to connect YouTube Live chat' };
    }
  });

  ipcMain.handle('streamChat:disconnectYouTube', async () => {
    streamChatService.disconnectYouTube();
    return { success: true, status: streamChatService.getStatus() };
  });

  ipcMain.handle('streamChat:stopAll', async () => {
    streamChatService.stopAll();
    return { success: true, status: streamChatService.getStatus() };
  });

  const resolveActiveGameRoot = async (): Promise<string> => {
    await instanceConfig.load();
    const active = instanceConfig.getActiveInstance();
    if (!active) return '';
    return active.mode === 'modpack' && active.modsDir ? path.dirname(active.modsDir) : active.rootDir || '';
  };

  ipcMain.handle('gameHub:listRuntimeMods', async () => {
    const bridgeConnected = desktopOverlayService.getStatus().connectedClients > 0;
    try {
      const live = await desktopOverlayService.requestRuntimeMods();
      return { success: true, connected: true, ...live };
    } catch (err: any) {
      return {
        success: true,
        connected: bridgeConnected,
        modMenuInstalled: false,
        mods: [],
        error: bridgeConnected ? (err?.message || 'Companion Mod did not respond to mod list request') : undefined,
      };
    }
  });

  ipcMain.handle('gameHub:openModConfigScreen', async (_event, modId: string) => {
    return await desktopOverlayService.openModConfigScreen(String(modId || ''));
  });

  ipcMain.handle('gameHub:getModIcons', async () => {
    try {
      const root = await resolveActiveGameRoot();
      const icons = await getInstalledModIcons(root);
      return { success: true, icons };
    } catch {
      return { success: true, icons: {} };
    }
  });

  ipcMain.handle('gameHub:listConfigFiles', async (_event, modId?: string) => {
    try {
      const root = await resolveActiveGameRoot();
      const files = await listModConfigFiles(root, modId);
      return { success: true, files };
    } catch (err: any) {
      return { success: false, files: [], error: err?.message || 'Failed to list config files' };
    }
  });

  ipcMain.handle('gameHub:readConfigFile', async (_event, relPath: string) => {
    try {
      const root = await resolveActiveGameRoot();
      const data = await readModConfigFile(root, relPath);
      return { success: true, ...data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to read config file' };
    }
  });

  ipcMain.handle('gameHub:saveConfigFile', async (_event, relPath: string, content: string) => {
    try {
      const root = await resolveActiveGameRoot();
      return await saveModConfigFileAtomic(root, relPath, String(content ?? ''));
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save config file' };
    }
  });

  ipcMain.handle('gameHub:restoreConfigBackup', async (_event, relPath: string) => {
    try {
      const root = await resolveActiveGameRoot();
      return await restoreModConfigBackup(root, relPath);
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to restore config backup' };
    }
  });

  ipcMain.handle('gameHub:getShaderState', async () => {
    try {
      const root = await resolveActiveGameRoot();
      const gfx = await desktopOverlayService.requestGraphicsStatus().catch(() => null);
      const preferredStack: ShaderStackType | undefined = gfx?.iris
        ? 'iris'
        : gfx?.oculus
        ? 'oculus'
        : gfx?.optifine
        ? 'optifine'
        : undefined;
      const state = await readActiveShaderState(root, preferredStack);
      if (gfx?.shaderStateKnown) {
        const livePack = String(gfx.activeShaderPack || '').trim();
        state.activePack = livePack;
        state.enabled = Boolean(gfx.shadersEnabled) && Boolean(livePack);
      }
      return {
        success: true,
        ...state,
        graphicsSummary: gfx?.summaryLabel || '',
        live: Boolean(gfx),
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to read shader state' };
    }
  });

  ipcMain.handle('gameHub:getShaderPackOptions', async (_event, packName: string) => {
    try {
      const root = await resolveActiveGameRoot();
      const parsed = await parseShaderPackOptions(root, packName);
      return { success: true, ...parsed };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to parse shaderpack options' };
    }
  });

  ipcMain.handle(
    'gameHub:applyShaderSettings',
    async (
      _event,
      payload: {
        stack: ShaderStackType;
        activePack: string;
        enabled: boolean;
        packName?: string;
        overrides?: Record<string, string>;
        replaceOverrides?: boolean;
        reloadLive?: boolean;
      }
    ) => {
      try {
        const root = await resolveActiveGameRoot();
        const saved = await saveShaderSettingsAtomic(root, payload);
        const reloaded =
          payload.reloadLive !== false ? desktopOverlayService.triggerAssetReload('shader') : false;
        return { success: saved.success, reloaded };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to save shader settings' };
      }
    }
  );

  ipcMain.handle('gameHub:listResourcePacks', async () => {
    try {
      const livePacks = await desktopOverlayService.requestResourcePacks();
      return { success: true, live: true, packs: livePacks };
    } catch {
      const root = await resolveActiveGameRoot();
      const offlinePacks = await listResourcePacksOffline(root);
      return { success: true, live: false, packs: offlinePacks };
    }
  });

  ipcMain.handle('gameHub:applyResourcePacks', async (_event, selectedIds: string[]) => {
    try {
      const safeIds = Array.isArray(selectedIds) ? selectedIds.map(String) : ['vanilla'];
      if (desktopOverlayService.getStatus().connectedClients > 0) {
        const res = await desktopOverlayService.applyResourcePacks(safeIds);
        return { ...res, live: true };
      }
      const root = await resolveActiveGameRoot();
      await saveResourcePacksOfflineAtomic(root, safeIds);
      return { success: true, live: false };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to apply resource packs' };
    }
  });

  ipcMain.handle('gameHub:listSchematics', async () => {
    try {
      const root = await resolveActiveGameRoot();
      const [files, gfx] = await Promise.all([
        listSchematicsInInstance(root),
        desktopOverlayService.requestGraphicsStatus().catch(() => null),
      ]);
      return { success: true, files, litematicaInstalled: Boolean(gfx?.litematica) };
    } catch (err: any) {
      return { success: false, files: [], error: err?.message || 'Failed to list schematics' };
    }
  });

  ipcMain.handle('gameHub:loadSchematic', async (_event, relPath: string) => {
    try {
      const root = await resolveActiveGameRoot();
      const schematic = await loadParsedSchematic(root, relPath);
      const checklist = await loadSchematicChecklist(schematic.relPath);
      return { success: true, schematic, checklist };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to parse schematic' };
    }
  });

  ipcMain.handle(
    'gameHub:saveSchematicChecklist',
    async (_event, schematicKey: string, checklist: Record<string, boolean>) => {
      try {
        const saved = await saveSchematicChecklistAtomic(schematicKey, checklist || {});
        return { success: true, checklist: saved };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to save checklist' };
      }
    }
  );

  ipcMain.handle('gameHub:openSchematicsFolder', async () => {
    const root = await resolveActiveGameRoot();
    if (!root) return { success: false };
    const dir = path.join(root, 'schematics');
    await mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return { success: true, dir };
  });

  ipcMain.handle('gameHub:listKeybinds', async () => {
    try {
      const live = await desktopOverlayService.requestKeybinds();
      const report = analyzeKeybindConflicts(live.keybinds);
      return {
        success: true,
        live: true,
        controllingInstalled: live.controllingInstalled,
        searchablesInstalled: live.searchablesInstalled,
        report,
      };
    } catch {
      const root = await resolveActiveGameRoot();
      const offlineEntries = await readKeybindsOffline(root);
      const report = analyzeKeybindConflicts(offlineEntries);
      return {
        success: true,
        live: false,
        controllingInstalled: false,
        searchablesInstalled: false,
        report,
      };
    }
  });

  ipcMain.handle(
    'gameHub:rebindKey',
    async (
      _event,
      payload: {
        name: string;
        keyCode?: number;
        keyName?: string;
        shift?: boolean;
        ctrl?: boolean;
        alt?: boolean;
        unbound?: boolean;
        resetDefault?: boolean;
      }
    ) => {
      return await desktopOverlayService.rebindKey(payload);
    }
  );

  ipcMain.handle('gameHub:openControlsScreen', async () => {
    return { success: desktopOverlayService.openControlsScreen() };
  });

  ipcMain.handle('socialHub:getSvcState', async () => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const connected = desktopOverlayService.getStatus().connectedClients > 0;
    let state = desktopOverlayService.getSvcState();
    if (connected) {
      try {
        state = await desktopOverlayService.requestSvcState();
      } catch {}
    }
    return { success: true, connected, state, voiceHud: settings.voiceHud };
  });

  ipcMain.handle('socialHub:svcAction', async (_event, payload: SvcActionPayload) => {
    try {
      const res = await desktopOverlayService.dispatchSvcAction(payload);
      let state = desktopOverlayService.getSvcState();
      try {
        state = await desktopOverlayService.requestSvcState();
      } catch {}
      return { ...res, state };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to dispatch Simple Voice Chat action' };
    }
  });

  ipcMain.handle('socialHub:setVoiceHudConfig', async (_event, patch: Record<string, unknown>) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const pos = patch?.position;
    const validPos: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' =
      pos === 'top-left' || pos === 'top-right' || pos === 'bottom-left' || pos === 'bottom-right'
        ? pos
        : current.voiceHud.position;
    const nextVoiceHud = {
      ...current.voiceHud,
      ...(typeof patch?.pinned === 'boolean' ? { pinned: patch.pinned } : {}),
      position: validPos,
      ...(typeof patch?.compact === 'boolean' ? { compact: patch.compact } : {}),
      ...(typeof patch?.showGroup === 'boolean' ? { showGroup: patch.showGroup } : {}),
      ...(typeof patch?.showSpeakers === 'boolean' ? { showSpeakers: patch.showSpeakers } : {}),
    };
    const updated = await updateDesktopSettings({ voiceHud: nextVoiceHud });
    desktopOverlayService.setVoiceHudConfig(updated.voiceHud);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return { success: true, voiceHud: updated.voiceHud };
  });

  ipcMain.handle('socialHub:getMusicState', async (_event, forceRefresh = false) => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const tracks = await scanMusicFolders(settings.music.folders, Boolean(forceRefresh));
    return {
      success: true,
      settings: settings.music,
      musicHud: settings.musicHud,
      tracks,
    };
  });

  ipcMain.handle('socialHub:setMusicHudConfig', async (_event, patch: Record<string, unknown>) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const nextMusicHud = normalizeMusicHudConfig(
      {
        ...current.musicHud,
        ...(patch || {}),
      },
      current.musicHud,
    );
    const updated = await updateDesktopSettings({ musicHud: nextMusicHud });
    desktopOverlayService.setMusicHudConfig(updated.musicHud);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return { success: true, musicHud: updated.musicHud };
  });

  ipcMain.handle('socialHub:pushLocalMusicHud', async (_event, state: MusicHudSyncPayload) => {
    desktopOverlayService.pushMusicHudSync(state);
    return { success: true };
  });

  ipcMain.handle(
    'socialHub:getTrackLyrics',
    async (_event, title: string, artist: string, durationSec?: number, forceRefresh = false) => {
      const lyrics = await fetchTrackLyrics(
        String(title || ''),
        String(artist || ''),
        typeof durationSec === 'number' ? durationSec : undefined,
        Boolean(forceRefresh),
      );
      return { success: true, lyrics };
    },
  );

  ipcMain.handle('socialHub:updateMusicSettings', async (_event, patch: Record<string, unknown>) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const foldersChanged = Array.isArray(patch?.folders);
    const updated = await updateDesktopSettings({
      music: {
        ...current.music,
        ...(patch as any),
      },
    });
    if (foldersChanged) {
      clearMusicLibraryCache();
    }
    desktopOverlayService.syncMusicAutoMuteConfig(updated.music.autoMuteGameMusic);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return {
      success: true,
      settings: updated.music,
    };
  });

  ipcMain.handle('socialHub:pickMusicFolder', async () => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      defaultPath: current.music.folders[0] || os.homedir(),
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false, canceled: true, settings: current.music };
    }
    const picked = result.filePaths[0];
    const nextFolders = Array.from(new Set([...current.music.folders, picked]));
    const updated = await updateDesktopSettings({
      music: {
        ...current.music,
        folders: nextFolders,
      },
    });
    clearMusicLibraryCache();
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    const tracks = await scanMusicFolders(updated.music.folders, true);
    return {
      success: true,
      canceled: false,
      settings: updated.music,
      tracks,
    };
  });

  ipcMain.handle(
    'socialHub:setMusicPlaybackState',
    async (_event, playing: boolean, autoMuteGameMusic?: boolean) => {
      const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      desktopOverlayService.setMusicPlaybackState(
        Boolean(playing),
        typeof autoMuteGameMusic === 'boolean' ? autoMuteGameMusic : settings.music.autoMuteGameMusic,
      );
      return { success: true };
    },
  );

  ipcMain.handle('socialHub:setMusicTabOpen', async (_event, open: boolean) => {
    desktopOverlayService.setMusicTabOpen(Boolean(open));
    return { success: true };
  });

  ipcMain.handle('socialHub:getSmtcNowPlaying', async () => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    if (settings.smtcSyncMode === 'off') {
      return {
        success: true,
        disabled: true,
        nowPlaying: {
          available: process.platform === 'win32',
          hasSession: false,
          title: '',
          artist: '',
          album: '',
          appId: '',
          playbackStatus: 'stopped',
          canNext: false,
          canPrevious: false,
          canPlayPause: false,
          positionMs: 0,
          durationMs: 0,
          lastUpdatedMs: Date.now(),
          updatedAt: new Date().toISOString(),
        },
      };
    }
    const nowPlaying = persistentSmtcWatcher.isRunning()
      ? await persistentSmtcWatcher.queryNow()
      : await getWindowsSmtcNowPlaying();
    desktopOverlayService.reportSmtcNowPlaying(nowPlaying);
    return { success: true, nowPlaying };
  });

  ipcMain.handle('socialHub:smtcCommand', async (_event, action: SmtcCommandAction) => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    if (settings.smtcSyncMode === 'off') {
      return { success: false, error: 'Windows SMTC sync is disabled in Settings' };
    }
    return persistentSmtcWatcher.isRunning()
      ? await persistentSmtcWatcher.sendCommand(action)
      : await sendWindowsSmtcCommand(action);
  });

  ipcMain.handle('socialHub:getSmtcVolume', async (_event, appId: string) => {
    const res = await getWindowsSmtcAppVolume(String(appId || ''));
    return { success: true, ...res };
  });

  ipcMain.handle(
    'socialHub:setSmtcVolume',
    async (_event, appId: string, volume0to1?: number, muted?: boolean) => {
      return await setWindowsSmtcAppVolume(
        String(appId || ''),
        typeof volume0to1 === 'number' ? volume0to1 : undefined,
        typeof muted === 'boolean' ? muted : undefined,
      );
    },
  );

  const resolveActiveWaypointInstanceDir = async (): Promise<string | null> => {
    try {
      await instanceConfig.load();
      const active = instanceConfig.getActiveInstance();
      if (!active) return null;
      return active.mode === 'modpack' && active.modsDir
        ? path.dirname(active.modsDir)
        : active.rootDir ?? null;
    } catch {
      return null;
    }
  };

  const resolveCurrentWorldScope = () => {
    const ctx = desktopOverlayService.getStatus().context;
    const inWorld = ctx.mode === 'in_world';
    const worldKey = inWorld && ctx.worldKey ? ctx.worldKey.trim() : '';
    const worldLabel = inWorld ? (ctx.worldLabel || ctx.worldName || worldKey) : '';
    const scopeKind = inWorld ? (ctx.scopeKind || 'singleplayer') : 'none';
    const xaeroDirHint = inWorld && ctx.xaeroDirHint ? ctx.xaeroDirHint.trim() : '';
    return { inWorld, worldKey, worldLabel, scopeKind, xaeroDirHint };
  };

  const buildAvailableWaypointScopes = (
    allWaypoints: WaypointEntry[],
    xaeroGroups: Awaited<ReturnType<typeof discoverXaeroWaypointFiles>>['worldGroups'],
    activeScope: ReturnType<typeof resolveCurrentWorldScope>,
  ): Array<{ worldKey: string; label: string; kind: string; count: number; xaeroWorldDir?: string }> => {
    const map = new Map<string, { worldKey: string; label: string; kind: string; count: number; xaeroWorldDir?: string }>();
    if (activeScope.worldKey) {
      map.set(activeScope.worldKey, {
        worldKey: activeScope.worldKey,
        label: activeScope.worldLabel || activeScope.worldKey,
        kind: activeScope.scopeKind,
        count: 0,
        xaeroWorldDir: activeScope.xaeroDirHint || undefined,
      });
    }
    for (const grp of xaeroGroups) {
      const existing = map.get(grp.canonicalWorldKey);
      if (existing) {
        if (!existing.xaeroWorldDir) existing.xaeroWorldDir = grp.worldDirName;
      } else {
        map.set(grp.canonicalWorldKey, {
          worldKey: grp.canonicalWorldKey,
          label: grp.displayLabel,
          kind: grp.isMultiplayer ? 'server' : 'singleplayer',
          count: 0,
          xaeroWorldDir: grp.worldDirName,
        });
      }
    }
    for (const wp of allWaypoints) {
      const wk = (wp.worldKey || '').trim();
      if (!wk) continue;
      const existing = map.get(wk);
      if (existing) {
        existing.count += 1;
      } else {
        const cleanLabel = wk.replace(/^(sp|mp):/, '');
        map.set(wk, {
          worldKey: wk,
          label: cleanLabel || wk,
          kind: wk.startsWith('mp:') ? (wk.includes('/') ? 'server-world' : 'server') : 'singleplayer',
          count: 1,
        });
      }
    }
    return Array.from(map.values());
  };

  const syncActiveWaypointToCompanion = async (
    waypoints: WaypointEntry[],
    activeWaypointId: string,
    activeWorldKey?: string,
  ): Promise<void> => {
    const currentKey = (activeWorldKey ?? resolveCurrentWorldScope().worldKey).trim();
    const rawTarget = activeWaypointId
      ? waypoints.find((w) => w.id === activeWaypointId) ?? null
      : null;
    // Strict cross-world isolation: never show a pinned waypoint belonging to a different world/server
    const target =
      rawTarget && (!currentKey || !rawTarget.worldKey || rawTarget.worldKey === currentKey || (currentKey.startsWith('mp:') && currentKey.startsWith(`${rawTarget.worldKey}/`)))
        ? rawTarget
        : null;
    if (target) {
      desktopOverlayService.pushActiveWaypointTarget({
        active: true,
        id: target.id,
        name: target.name,
        x: target.x,
        y: target.y,
        z: target.z,
        dimension: target.dimension,
        color: target.color,
      });
    } else {
      desktopOverlayService.pushActiveWaypointTarget({
        active: false,
        id: '',
        name: '',
        x: 0,
        y: 64,
        z: 0,
        dimension: 'overworld',
        color: '#34D399',
      });
    }
  };

  desktopOverlayService.setWorldContextChangeHandler(async (ctx) => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const instanceDir = await resolveActiveWaypointInstanceDir();
    const allWaypoints = await loadWaypoints(instanceDir);
    const activeKey = ctx.mode === 'in_world' ? (ctx.worldKey || '') : '';
    await syncActiveWaypointToCompanion(allWaypoints, settings.waypointHud.activeWaypointId, activeKey);
  });

  desktopOverlayService.setPlayerDeathHandler(async (death) => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    if (!settings.waypointHud.autoDeathPin) return;
    const instanceDir = await resolveActiveWaypointInstanceDir();
    const activeScope = resolveCurrentWorldScope();
    const effectiveWorldKey =
      (death.worldKey && death.worldKey.trim()) ||
      activeScope.worldKey ||
      (death.worldName ? `sp:${death.worldName.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_')}` : undefined);
    const existing = await loadWaypoints(instanceDir);
    const scopedExisting = effectiveWorldKey ? filterWaypointsByScope(existing, effectiveWorldKey) : existing;
    const deathNum = scopedExisting.filter((w) => w.isDeath).length + 1;
    const { waypoints, saved } = await upsertWaypointAtomic(
      {
        name: `Death #${deathNum}`,
        x: death.x,
        y: death.y,
        z: death.z,
        dimension: normalizeWaypointDimension(death.dimension),
        color: '#EF4444',
        isDeath: true,
        worldKey: effectiveWorldKey,
      },
      instanceDir,
    );
    const nextHud = normalizeWaypointHudConfig(
      { ...settings.waypointHud, activeWaypointId: saved.id },
      settings.waypointHud,
    );
    const updated = await updateDesktopSettings({ waypointHud: nextHud });
    desktopOverlayService.setWaypointHudConfig(updated.waypointHud);
    await syncActiveWaypointToCompanion(waypoints, saved.id, effectiveWorldKey);
    const scopedWaypoints = effectiveWorldKey ? filterWaypointsByScope(waypoints, effectiveWorldKey) : [];
    desktopOverlayService.notifyRenderer('worldHub:waypointsChanged', {
      waypoints: scopedWaypoints,
      worldKey: effectiveWorldKey || '',
      waypointHud: updated.waypointHud,
      autoDeathSaved: saved,
    });
  });

  ipcMain.handle('worldHub:getServerInfo', async () => {
    const connected = desktopOverlayService.getStatus().connectedClients > 0;
    if (!connected) {
      return { success: false, connected: false, error: 'Minecraft Companion Mod is not connected' };
    }
    try {
      const info = await desktopOverlayService.requestServerInfo();
      return { success: true, connected: true, info };
    } catch (err: any) {
      return { success: false, connected, error: err?.message || 'Failed to read server info' };
    }
  });

  ipcMain.handle('worldHub:getChatHistory', async (_event, worldKey?: string) => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const connected = desktopOverlayService.getStatus().connectedClients > 0;
    const activeScope = resolveCurrentWorldScope();
    try {
      const snapshot = connected
        ? await desktopOverlayService.requestChatHistory(typeof worldKey === 'string' ? worldKey : undefined)
        : {
            activeWorldKey: activeScope.worldKey,
            activeWorldLabel: activeScope.worldLabel,
            selectedWorldKey: (typeof worldKey === 'string' && worldKey.trim()) || activeScope.worldKey,
            availableWorlds: [],
            entries: [],
          };
      return {
        success: true,
        connected,
        entries: snapshot.entries,
        activeWorldKey: snapshot.activeWorldKey || activeScope.worldKey,
        activeWorldLabel: snapshot.activeWorldLabel || activeScope.worldLabel,
        selectedWorldKey: snapshot.selectedWorldKey || snapshot.activeWorldKey || activeScope.worldKey,
        availableWorlds: snapshot.availableWorlds || [],
        config: settings.chatHistory,
      };
    } catch (err: any) {
      return {
        success: false,
        connected,
        entries: [],
        activeWorldKey: activeScope.worldKey,
        activeWorldLabel: activeScope.worldLabel,
        selectedWorldKey: activeScope.worldKey,
        availableWorlds: [],
        config: settings.chatHistory,
        error: err?.message || 'Failed to load chat history',
      };
    }
  });

  ipcMain.handle('worldHub:clearChatHistory', async (_event, worldKey?: string) => {
    const targetKey =
      (typeof worldKey === 'string' && worldKey.trim()) || resolveCurrentWorldScope().worldKey || undefined;
    desktopOverlayService.clearChatHistory(targetKey);
    return { success: true };
  });

  ipcMain.handle('worldHub:updateChatConfig', async (_event, patch: Record<string, unknown>) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const nextChat = normalizeChatHistoryConfig(
      { ...current.chatHistory, ...(patch || {}) },
      current.chatHistory,
    );
    const updated = await updateDesktopSettings({ chatHistory: nextChat });
    desktopOverlayService.setChatHistoryConfig(updated.chatHistory);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return { success: true, config: updated.chatHistory };
  });

  ipcMain.handle(
    'worldHub:getWaypoints',
    async (_event, options?: { worldKey?: string; subWorldId?: string }) => {
      const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      const instanceDir = await resolveActiveWaypointInstanceDir();
      const allWaypoints = await loadWaypoints(instanceDir);
      const compatCaps = desktopOverlayService.getStatus().compatCapabilities;
      const xaeroOverride = settings.compat.moduleOverrides['xaero-sync'] ?? 'auto';
      const allowXaeroScan =
        xaeroOverride === 'enabled'
          ? true
          : xaeroOverride === 'disabled'
          ? false
          : !settings.compat.autoDisableMissingCompat ||
            !compatCaps ||
            Boolean(compatCaps.xaeroMinimap || compatCaps.xaeroWorldMap);
      const xaero =
        instanceDir && allowXaeroScan
          ? await discoverXaeroWaypointFiles(instanceDir)
          : { detected: false, xaeroRootDir: null, files: [], worldGroups: [] };
      const activeScope = resolveCurrentWorldScope();
      const availableScopes = buildAvailableWaypointScopes(allWaypoints, xaero.worldGroups, activeScope);

      // When in-world, strictly isolate to the active world/server so no other world's waypoints leak
      const requestedKey = typeof options?.worldKey === 'string' ? options.worldKey.trim() : '';
      const selectedWorldKey = activeScope.worldKey
        ? activeScope.worldKey
        : requestedKey || availableScopes[0]?.worldKey || '';
      const selectedSubWorldId =
        typeof options?.subWorldId === 'string' && options.subWorldId.trim() ? options.subWorldId.trim() : 'all';

      const selectedScopeMeta = availableScopes.find((s) => s.worldKey === selectedWorldKey);
      const matchedXaeroGroup = matchXaeroGroupForScope(
        xaero.worldGroups,
        selectedWorldKey,
        activeScope.worldKey === selectedWorldKey ? activeScope.xaeroDirHint : selectedScopeMeta?.xaeroWorldDir,
      );

      const scopedWaypoints = selectedWorldKey
        ? filterWaypointsByScope(allWaypoints, selectedWorldKey, selectedSubWorldId)
        : [];
      await syncActiveWaypointToCompanion(allWaypoints, settings.waypointHud.activeWaypointId, activeScope.worldKey);
      return {
        success: true,
        activeScope,
        selectedWorldKey,
        selectedSubWorldId,
        availableScopes,
        waypoints: scopedWaypoints,
        waypointHud: settings.waypointHud,
        xaeroDetected: xaero.detected,
        xaeroFileCount: matchedXaeroGroup ? matchedXaeroGroup.fileCount : 0,
        xaeroWorldGroups: xaero.worldGroups,
        matchedXaeroGroup,
      };
    },
  );

  ipcMain.handle('worldHub:upsertWaypoint', async (_event, entry: Record<string, unknown>) => {
    const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const instanceDir = await resolveActiveWaypointInstanceDir();
    const activeScope = resolveCurrentWorldScope();
    const targetWorldKey =
      (typeof entry?.worldKey === 'string' && entry.worldKey.trim()) || activeScope.worldKey || undefined;
    const targetSubWorldId =
      typeof entry?.subWorldId === 'string' && entry.subWorldId.trim() && entry.subWorldId !== 'all'
        ? entry.subWorldId.trim()
        : undefined;
    const { waypoints: allWaypoints, saved } = await upsertWaypointAtomic(
      {
        id: typeof entry?.id === 'string' ? entry.id : undefined,
        name: typeof entry?.name === 'string' ? entry.name : 'Waypoint',
        x: Number(entry?.x) || 0,
        y: Number(entry?.y) || 64,
        z: Number(entry?.z) || 0,
        dimension: normalizeWaypointDimension(typeof entry?.dimension === 'string' ? entry.dimension : 'overworld'),
        color: typeof entry?.color === 'string' ? entry.color : '#34D399',
        isDeath: Boolean(entry?.isDeath),
        worldKey: targetWorldKey,
        subWorldId: targetSubWorldId,
      },
      instanceDir,
    );
    if (settings.waypointHud.activeWaypointId === saved.id) {
      await syncActiveWaypointToCompanion(allWaypoints, saved.id, activeScope.worldKey);
    }
    const scopedWaypoints = targetWorldKey ? filterWaypointsByScope(allWaypoints, targetWorldKey) : [];
    desktopOverlayService.notifyRenderer('worldHub:waypointsChanged', {
      waypoints: scopedWaypoints,
      worldKey: targetWorldKey || '',
      waypointHud: settings.waypointHud,
    });
    return { success: true, waypoints: scopedWaypoints, saved };
  });

  ipcMain.handle(
    'worldHub:deleteWaypoint',
    async (_event, id: string, worldKey?: string) => {
      const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      const instanceDir = await resolveActiveWaypointInstanceDir();
      const activeScope = resolveCurrentWorldScope();
      const allWaypoints = await deleteWaypointAtomic(String(id || ''), instanceDir);
      let waypointHud = settings.waypointHud;
      if (waypointHud.activeWaypointId === id) {
        const updated = await updateDesktopSettings({
          waypointHud: { ...waypointHud, activeWaypointId: '' },
        });
        waypointHud = updated.waypointHud;
        desktopOverlayService.setWaypointHudConfig(waypointHud);
        await syncActiveWaypointToCompanion(allWaypoints, '', activeScope.worldKey);
      }
      const targetKey = (typeof worldKey === 'string' && worldKey.trim()) || activeScope.worldKey;
      const scopedWaypoints = targetKey ? filterWaypointsByScope(allWaypoints, targetKey) : [];
      desktopOverlayService.notifyRenderer('worldHub:waypointsChanged', {
        waypoints: scopedWaypoints,
        worldKey: targetKey || '',
        waypointHud,
      });
      return { success: true, waypoints: scopedWaypoints, waypointHud };
    },
  );

  ipcMain.handle('worldHub:setWaypointHudConfig', async (_event, patch: Record<string, unknown>) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    const nextHud = normalizeWaypointHudConfig(
      { ...current.waypointHud, ...(patch || {}) },
      current.waypointHud,
    );
    const updated = await updateDesktopSettings({ waypointHud: nextHud });
    desktopOverlayService.setWaypointHudConfig(updated.waypointHud);
    const instanceDir = await resolveActiveWaypointInstanceDir();
    const waypoints = await loadWaypoints(instanceDir);
    await syncActiveWaypointToCompanion(waypoints, updated.waypointHud.activeWaypointId, resolveCurrentWorldScope().worldKey);
    safeSend(getMainWindow?.(), 'app:settingsChanged', updated);
    desktopOverlayService.notifyRenderer('app:settingsChanged', updated);
    return { success: true, waypointHud: updated.waypointHud };
  });

  ipcMain.handle(
    'worldHub:importXaeroWaypoints',
    async (_event, options?: { worldKey?: string; xaeroWorldDir?: string; xaeroSubWorldFile?: string }) => {
      const instanceDir = await resolveActiveWaypointInstanceDir();
      if (!instanceDir) {
        return {
          success: false,
          importedCount: 0,
          totalCount: 0,
          waypoints: [],
          xaeroDetected: false,
          error: 'No active Minecraft instance',
        };
      }
      const activeScope = resolveCurrentWorldScope();
      const targetWorldKey = (options?.worldKey && options.worldKey.trim()) || activeScope.worldKey;
      const targetXaeroDir = (options?.xaeroWorldDir && options.xaeroWorldDir.trim()) || activeScope.xaeroDirHint || undefined;
      if (!targetWorldKey && !targetXaeroDir) {
        return {
          success: false,
          importedCount: 0,
          totalCount: 0,
          waypoints: [],
          xaeroDetected: false,
          error: 'Enter a world/server or select a Xaero world first',
        };
      }
      const res = await importXaeroWaypoints(instanceDir, {
        worldKey: targetWorldKey || undefined,
        xaeroWorldDir: targetXaeroDir,
        xaeroSubWorldFile: options?.xaeroSubWorldFile,
      });
      const settings = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
      const scopedWaypoints = targetWorldKey ? filterWaypointsByScope(res.waypoints, targetWorldKey) : [];
      desktopOverlayService.notifyRenderer('worldHub:waypointsChanged', {
        waypoints: scopedWaypoints,
        worldKey: targetWorldKey || '',
        waypointHud: settings.waypointHud,
      });
      return {
        success: true,
        importedCount: res.importedCount,
        totalCount: scopedWaypoints.length,
        waypoints: scopedWaypoints,
        xaeroDetected: res.xaeroDetected,
        matchedWorldDir: res.matchedWorldDir,
      };
    },
  );

  ipcMain.handle(
    'worldHub:exportXaeroWaypoints',
    async (_event, options?: { worldKey?: string; xaeroWorldDir?: string; xaeroSubWorldFile?: string }) => {
      const instanceDir = await resolveActiveWaypointInstanceDir();
      if (!instanceDir) {
        return { success: false, exportedCount: 0, error: 'No active Minecraft instance' };
      }
      const activeScope = resolveCurrentWorldScope();
      const targetWorldKey = (options?.worldKey && options.worldKey.trim()) || activeScope.worldKey;
      if (!targetWorldKey) {
        return { success: false, exportedCount: 0, error: 'Enter a world/server or select a world scope first' };
      }
      const allWaypoints = await loadWaypoints(instanceDir);
      const scoped = filterWaypointsByScope(allWaypoints, targetWorldKey);
      const xaero = await discoverXaeroWaypointFiles(instanceDir);
      const matched = matchXaeroGroupForScope(xaero.worldGroups, targetWorldKey, options?.xaeroWorldDir || activeScope.xaeroDirHint);
      const targetFolder =
        (options?.xaeroWorldDir && options.xaeroWorldDir.trim()) ||
        matched?.worldDirName ||
        activeScope.xaeroDirHint ||
        activeScope.worldLabel ||
        targetWorldKey.replace(/^(sp|mp):/, '');
      const subFile =
        options?.xaeroSubWorldFile && options.xaeroSubWorldFile !== 'all'
          ? options.xaeroSubWorldFile
          : 'mw$default_1.txt';
      const res = await exportWaypointsToXaeroAtomic(instanceDir, scoped, targetFolder, subFile);
      return { success: true, ...res };
    },
  );

  ipcMain.handle('perfHub:runLagScan', async () => {
    const connected = desktopOverlayService.getStatus().connectedClients > 0;
    if (!connected) {
      return { success: false, connected: false, error: 'Minecraft Companion Mod is not connected' };
    }
    try {
      const scan = await desktopOverlayService.requestLagDiagnostics();
      return { success: true, connected: true, scan };
    } catch (err: any) {
      return { success: false, connected, error: err?.message || 'Failed to run lag scan' };
    }
  });

  ipcMain.handle('perfHub:runSparkCommand', async (_event, command: string) => {
    return await desktopOverlayService.runSparkCommand(String(command || ''));
  });

  const resolveActiveFlashbackReplaysDir = async (): Promise<string | null> => {
    const root = await resolveActiveGameRoot();
    const state = desktopOverlayService.getFlashbackState();
    return resolveFlashbackReplaysDir(root, state.replayFolder);
  };

  ipcMain.handle('flashback:getState', async () => {
    const connected = desktopOverlayService.getStatus().connectedClients > 0;
    let state = desktopOverlayService.getFlashbackState();
    if (connected) {
      try {
        state = await desktopOverlayService.requestFlashbackState();
      } catch {}
    }
    return { success: true, connected, state };
  });

  ipcMain.handle('flashback:action', async (_event, payload: FlashbackActionPayload) => {
    const current = isDesktopSettingsLoaded() ? getCachedDesktopSettings() : await loadDesktopSettings();
    if (!current.overlayEnabled) {
      return {
        success: false,
        error: 'In-Game Overlay is disabled',
        state: desktopOverlayService.getFlashbackState(),
      };
    }
    try {
      const res = await desktopOverlayService.dispatchFlashbackAction(payload);
      let state = desktopOverlayService.getFlashbackState();
      try {
        state = await desktopOverlayService.requestFlashbackState();
      } catch {}
      return { ...res, state };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Failed to dispatch Flashback action',
        state: desktopOverlayService.getFlashbackState(),
      };
    }
  });

  ipcMain.handle('flashback:listReplays', async () => {
    const replaysDir = await resolveActiveFlashbackReplaysDir();
    if (!replaysDir) {
      return { success: true, replaysDir: '', replays: [] };
    }
    const replays = await listFlashbackReplays(replaysDir);
    return { success: true, replaysDir, replays };
  });

  ipcMain.handle('flashback:openReplaysFolder', async () => {
    const replaysDir = await resolveActiveFlashbackReplaysDir();
    if (!replaysDir) {
      return { success: false, error: 'No active Minecraft instance' };
    }
    try {
      await mkdir(replaysDir, { recursive: true });
      const info = await stat(replaysDir);
      if (!info.isDirectory()) {
        return { success: false, error: 'Flashback replays path is not a directory' };
      }
      const err = await shell.openPath(replaysDir);
      if (err) {
        return { success: false, dir: replaysDir, error: err };
      }
      return { success: true, dir: replaysDir };
    } catch (err: any) {
      return { success: false, dir: replaysDir, error: err?.message || 'Failed to open replays folder' };
    }
  });

  ipcMain.handle('flashback:revealReplay', async (_event, fileName: string) => {
    const replaysDir = await resolveActiveFlashbackReplaysDir();
    if (!replaysDir) {
      return { success: false, error: 'No active Minecraft instance' };
    }
    const safePath = resolveSafeReplayPath(replaysDir, String(fileName || ''));
    if (!safePath) {
      return { success: false, error: 'Invalid replay file name' };
    }
    try {
      const info = await lstat(safePath);
      if (!info.isFile()) {
        return { success: false, error: 'Replay file not found' };
      }
      shell.showItemInFolder(safePath);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Replay file not found' };
    }
  });

  ipcMain.handle('flashback:deleteReplay', async (_event, fileName: string) => {
    const replaysDir = await resolveActiveFlashbackReplaysDir();
    if (!replaysDir) {
      return { success: false, error: 'No active Minecraft instance' };
    }
    return await deleteFlashbackReplay(replaysDir, String(fileName || ''));
  });
}
