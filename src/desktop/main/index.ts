import { app, BrowserWindow, Tray, nativeImage, protocol, screen, shell } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { cleanupAllIpcBackgroundServices, registerIpcHandlers } from './ipcHandlers.js';
import { isSafeMusicPath, resolveAudioMimeType } from '../overlay/musicLibraryService.js';
import {
  DESKTOP_SETTINGS_PATH,
  applyAutoHardwarePowerProfileIfUnset,
  computeTrayPopupPosition,
  getCachedDesktopSettings,
  loadDesktopSettings,
} from './desktopSettings.js';
import {
  detectHardwareProfile,
  getPowerProfilePreset,
  readStartupPowerProfileHint,
  type GpuInfoLike,
} from './hardwareProfile.js';
import { desktopOverlayService } from '../overlay/service.js';
import { pruneStaleRelaunchArgFiles } from '../overlay/relaunchManager.js';

app.setName('LoadModer');
if (process.platform === 'win32') {
  app.setAppUserModelId('LoadModer');
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'loadmoder-media',
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
    },
  },
]);

app.setPath('userData', path.join(app.getPath('appData'), 'loadmoder-desktop'));

// Chromium startup memory/cache hygiene (must run before app.whenReady()).
// Carefully avoids disabling GPU/MediaRecorder or transparent window composition.
(() => {
  const hintProfile = readStartupPowerProfileHint(DESKTOP_SETTINGS_PATH);
  const preset = getPowerProfilePreset(hintProfile);
  app.commandLine.appendSwitch('disk-cache-size', String(preset.chromium.diskCacheSizeBytes));
  app.commandLine.appendSwitch('media-cache-size', String(preset.chromium.mediaCacheSizeBytes));
  app.commandLine.appendSwitch(
    'disable-features',
    'TranslateUI,AutofillServerCommunication,BackForwardCache,OptimizationHints'
  );
  app.commandLine.appendSwitch('js-flags', `--max-old-space-size=${preset.chromium.maxOldSpaceSizeMb}`);
})();

process.on('uncaughtException', (err) => {
  console.error('[LoadModer Main] Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[LoadModer Main] Unhandled rejection:', reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let trayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let isHibernatingMainWindow = false;
let hasShownTrayBalloon = false;
let lastTrayHideAt = 0;
let hibernateTimer: ReturnType<typeof setTimeout> | null = null;
let trayIdleDestroyTimer: ReturnType<typeof setTimeout> | null = null;
let savedMainBounds: Electron.Rectangle | null = null;
let savedMainMaximized = false;

const TRAY_POPUP_WIDTH = 316;
const TRAY_POPUP_HEIGHT = 488;
const MAIN_HIBERNATE_GRACE_MS = 15_000;
const TRAY_IDLE_DESTROY_MS = 45_000;

function safeSendToTray(channel: string, payload?: unknown): void {
  if (
    trayWindow &&
    !trayWindow.isDestroyed() &&
    trayWindow.isVisible() &&
    !trayWindow.webContents.isDestroyed()
  ) {
    try {
      trayWindow.webContents.send(channel, payload);
    } catch {}
  }
}

function setMainWindowThrottled(throttled: boolean): void {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    try {
      mainWindow.webContents.setBackgroundThrottling(throttled);
    } catch {}
  }
}

function cancelMainWindowHibernate(): void {
  if (hibernateTimer !== null) {
    clearTimeout(hibernateTimer);
    hibernateTimer = null;
  }
}

function scheduleMainWindowHibernate(): void {
  if (isQuitting) return;
  if (!getCachedDesktopSettings().hibernateOnPlay) {
    cancelMainWindowHibernate();
    return;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (hibernateTimer !== null) return;

  hibernateTimer = setTimeout(() => {
    hibernateTimer = null;
    if (isQuitting || !getCachedDesktopSettings().hibernateOnPlay) return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const mcConnected = desktopOverlayService.getStatus().connectedClients > 0;
    const hiddenOrMinimized = !mainWindow.isVisible() || mainWindow.isMinimized();
    const unfocusedWhilePlaying = mcConnected && !mainWindow.isFocused();
    if (!hiddenOrMinimized && !unfocusedWhilePlaying) {
      return;
    }
    try {
      savedMainMaximized = mainWindow.isMaximized();
      if (!savedMainMaximized) {
        savedMainBounds = mainWindow.getBounds();
      }
      isHibernatingMainWindow = true;
      mainWindow.destroy();
    } catch {
      isHibernatingMainWindow = false;
    }
  }, MAIN_HIBERNATE_GRACE_MS);
}

function cancelTrayIdleDestroy(): void {
  if (trayIdleDestroyTimer !== null) {
    clearTimeout(trayIdleDestroyTimer);
    trayIdleDestroyTimer = null;
  }
}

function scheduleTrayIdleDestroy(): void {
  cancelTrayIdleDestroy();
  if (!trayWindow || trayWindow.isDestroyed()) return;
  trayIdleDestroyTimer = setTimeout(() => {
    trayIdleDestroyTimer = null;
    if (trayWindow && !trayWindow.isDestroyed() && !trayWindow.isVisible()) {
      try {
        trayWindow.destroy();
      } catch {}
      trayWindow = null;
    }
  }, TRAY_IDLE_DESTROY_MS);
}

function resolveAppIconPath(): string | undefined {
  const iconCandidates = [
    path.resolve(__dirname, 'renderer/favicon.ico'),
    path.resolve(__dirname, 'renderer/favicon-32x32.png'),
    path.resolve(app.getAppPath(), 'assets/icon.ico'),
    path.resolve(process.cwd(), 'assets/icon.ico'),
  ];
  return iconCandidates.find((p) => existsSync(p));
}

function createWindow(): void {
  cancelMainWindowHibernate();
  const cjsPath = path.resolve(__dirname, 'preload.cjs');
  const preloadPath = existsSync(cjsPath) ? cjsPath : path.resolve(__dirname, 'preload.js');
  const appIcon = resolveAppIconPath();

  const initialBounds = savedMainBounds ?? { width: 1200, height: 780 };
  mainWindow = new BrowserWindow({
    ...(savedMainBounds ? { x: savedMainBounds.x, y: savedMainBounds.y } : {}),
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 980,
    minHeight: 720,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#090D0B',
    icon: appIcon,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    show: false,
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (savedMainMaximized) {
        mainWindow.maximize();
      }
      mainWindow.show();
      if (!mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.focus();
      }
    }
  });

  mainWindow.on('focus', () => {
    cancelMainWindowHibernate();
    setMainWindowThrottled(false);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.focus();
    }
  });

  mainWindow.on('show', () => {
    cancelMainWindowHibernate();
    setMainWindowThrottled(false);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      try {
        mainWindow.webContents.send('overlay:statusChanged', desktopOverlayService.getStatus());
      } catch {}
    }
  });

  mainWindow.on('restore', () => {
    cancelMainWindowHibernate();
    setMainWindowThrottled(false);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      try {
        mainWindow.webContents.send('overlay:statusChanged', desktopOverlayService.getStatus());
      } catch {}
    }
  });

  mainWindow.on('minimize', () => {
    setMainWindowThrottled(true);
    scheduleMainWindowHibernate();
  });

  mainWindow.on('blur', () => {
    if (desktopOverlayService.getStatus().connectedClients > 0) {
      setMainWindowThrottled(true);
      scheduleMainWindowHibernate();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) {
      event.preventDefault();
      if (url.startsWith('https:') || url.startsWith('http:')) {
        shell.openExternal(url);
      }
    }
  });

  mainWindow.webContents.on('will-attach-webview', (e) => {
    e.preventDefault();
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    const indexPath = path.resolve(__dirname, 'renderer', 'index.html');
    mainWindow.loadFile(indexPath).catch(() => {
      mainWindow?.loadFile(path.resolve(__dirname, '../dist-desktop/renderer/index.html'));
    });
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting && getCachedDesktopSettings().minimizeToTray) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          savedMainMaximized = mainWindow.isMaximized();
          if (!savedMainMaximized) savedMainBounds = mainWindow.getBounds();
        } catch {}
        mainWindow.hide();
        setMainWindowThrottled(true);
        scheduleMainWindowHibernate();
      }
      if (!hasShownTrayBalloon && tray && !tray.isDestroyed() && process.platform === 'win32') {
        hasShownTrayBalloon = true;
        try {
          tray.displayBalloon({
            title: 'LoadModer',
            content:
              'In-Game Overlay tetap berjalan di latar belakang. Klik ikon LoadModer di System Tray untuk membuka kembali.',
            noSound: true,
          });
        } catch {}
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (isHibernatingMainWindow) {
      isHibernatingMainWindow = false;
      return;
    }
    if (isQuitting || !getCachedDesktopSettings().minimizeToTray) {
      if (process.platform !== 'darwin') {
        void quitApplicationCompletely();
      }
    }
  });
}

function hideTrayWindow(): void {
  if (trayWindow && !trayWindow.isDestroyed() && trayWindow.isVisible()) {
    lastTrayHideAt = Date.now();
    trayWindow.hide();
    scheduleTrayIdleDestroy();
  }
}

function ensureTrayWindow(): BrowserWindow {
  cancelTrayIdleDestroy();
  if (trayWindow && !trayWindow.isDestroyed()) {
    return trayWindow;
  }
  const cjsPath = path.resolve(__dirname, 'preload.cjs');
  const preloadPath = existsSync(cjsPath) ? cjsPath : path.resolve(__dirname, 'preload.js');

  const popup = new BrowserWindow({
    width: TRAY_POPUP_WIDTH,
    height: TRAY_POPUP_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  popup.setAlwaysOnTop(true, 'pop-up-menu');
  popup.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  popup.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  popup.on('blur', () => {
    hideTrayWindow();
  });
  popup.on('closed', () => {
    cancelTrayIdleDestroy();
    if (trayWindow === popup) {
      trayWindow = null;
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    const targetUrl = devServerUrl.endsWith('/')
      ? `${devServerUrl}#/tray`
      : `${devServerUrl}/#/tray`;
    popup.loadURL(targetUrl).catch(() => {});
  } else {
    const indexPath = path.resolve(__dirname, 'renderer', 'index.html');
    popup.loadFile(indexPath, { hash: '/tray' }).catch(() => {
      popup
        .loadFile(path.resolve(__dirname, '../dist-desktop/renderer/index.html'), { hash: '/tray' })
        .catch(() => {});
    });
  }

  trayWindow = popup;
  return popup;
}

function toggleTrayWindow(): void {
  if (!tray || tray.isDestroyed()) return;
  if (trayWindow && !trayWindow.isDestroyed() && trayWindow.isVisible()) {
    hideTrayWindow();
    return;
  }
  // Ignore immediate re-open when blur fired from clicking the tray icon itself
  if (Date.now() - lastTrayHideAt < 180) {
    return;
  }

  const popup = ensureTrayWindow();
  const cursor = screen.getCursorScreenPoint();
  const trayBounds = tray.getBounds();
  const useTrayBounds = trayBounds && trayBounds.width > 0 && trayBounds.height > 0;
  const anchor = useTrayBounds ? trayBounds : { x: cursor.x, y: cursor.y, width: 0, height: 0 };
  const display = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y });
  const pos = computeTrayPopupPosition(
    anchor,
    display.workArea,
    TRAY_POPUP_WIDTH,
    TRAY_POPUP_HEIGHT
  );

  popup.setBounds({
    x: pos.x,
    y: pos.y,
    width: TRAY_POPUP_WIDTH,
    height: TRAY_POPUP_HEIGHT,
  });
  popup.show();
  popup.focus();
  safeSendToTray('overlay:statusChanged', desktopOverlayService.getStatus());
  safeSendToTray('app:settingsChanged', getCachedDesktopSettings());
}

function showMainWindow(): void {
  hideTrayWindow();
  cancelMainWindowHibernate();
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (!mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.focus();
    }
  } else if (app.isReady()) {
    createWindow();
  }
}

async function quitApplicationCompletely(): Promise<void> {
  if (isQuitting) return;
  isQuitting = true;
  cancelMainWindowHibernate();
  cancelTrayIdleDestroy();
  try {
    await cleanupAllIpcBackgroundServices();
  } catch {}
  try {
    await desktopOverlayService.stop();
  } catch {}
  if (trayWindow && !trayWindow.isDestroyed()) {
    trayWindow.destroy();
  }
  trayWindow = null;
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
  }
  tray = null;
  app.quit();
}

function syncTrayState(): void {
  if (!tray || tray.isDestroyed()) return;
  tray.setToolTip('LoadModer');
  if (trayWindow && !trayWindow.isDestroyed() && trayWindow.isVisible()) {
    safeSendToTray('overlay:statusChanged', desktopOverlayService.getStatus());
    safeSendToTray('app:settingsChanged', getCachedDesktopSettings());
  }
}

function setupSystemTray(): void {
  if (tray && !tray.isDestroyed()) return;
  const iconPath = resolveAppIconPath();
  const icon = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('LoadModer');
  tray.on('click', () => {
    if (trayWindow && !trayWindow.isDestroyed() && trayWindow.isVisible()) {
      hideTrayWindow();
    } else {
      showMainWindow();
    }
  });
  tray.on('double-click', () => showMainWindow());
  tray.on('right-click', () => toggleTrayWindow());
  // Lazy trayWindow: do NOT allocate a hidden Tray BrowserWindow at startup.
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    protocol.handle('loadmoder-media', (request) => {
      try {
        const parsed = new URL(request.url);
        const rawPath = parsed.searchParams.get('path') || '';
        const allowedFolders = getCachedDesktopSettings().music.folders;
        if (!isSafeMusicPath(rawPath, allowedFolders) || !existsSync(rawPath)) {
          return new Response('Forbidden', { status: 403 });
        }
        const mime = resolveAudioMimeType(rawPath) || 'application/octet-stream';
        const st = statSync(rawPath);
        if (!st.isFile()) {
          return new Response('Forbidden', { status: 403 });
        }
        const fileSize = st.size;
        const rangeHeader = request.headers.get('range');
        if (rangeHeader) {
          const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
          if (match) {
            const start = Math.max(0, Number(match[1]));
            const end = match[2] ? Math.min(fileSize - 1, Number(match[2])) : fileSize - 1;
            if (start >= fileSize || start > end) {
              return new Response(null, {
                status: 416,
                headers: { 'Content-Range': `bytes */${fileSize}` },
              });
            }
            const chunkLen = end - start + 1;
            const nodeStream = createReadStream(rawPath, { start, end });
            return new Response(Readable.toWeb(nodeStream) as ReadableStream, {
              status: 206,
              headers: {
                'Content-Type': mime,
                'Content-Length': String(chunkLen),
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
              },
            });
          }
        }
        const fullStream = createReadStream(rawPath);
        return new Response(Readable.toWeb(fullStream) as ReadableStream, {
          status: 200,
          headers: {
            'Content-Type': mime,
            'Content-Length': String(fileSize),
            'Accept-Ranges': 'bytes',
          },
        });
      } catch {
        return new Response('Audio stream error', { status: 500 });
      }
    });

    let initialSettings = await loadDesktopSettings();
    try {
      const gpuInfo = (await app.getGPUInfo('basic')) as GpuInfoLike;
      const hwReport = detectHardwareProfile(os.totalmem(), gpuInfo);
      initialSettings = await applyAutoHardwarePowerProfileIfUnset(hwReport);
    } catch {
      const hwReport = detectHardwareProfile(os.totalmem(), null);
      initialSettings = await applyAutoHardwarePowerProfileIfUnset(hwReport);
    }

    desktopOverlayService.setInitialEnabledState(initialSettings.overlayEnabled);
    desktopOverlayService.setOverlayKeybind(initialSettings.overlayKeybind);
    desktopOverlayService.setHudConfig(initialSettings.hudConfig);
    desktopOverlayService.setVoiceHudConfig(initialSettings.voiceHud);
    desktopOverlayService.setMusicHudConfig(initialSettings.musicHud);
    desktopOverlayService.setWaypointHudConfig(initialSettings.waypointHud);
    desktopOverlayService.setChatHistoryConfig(initialSettings.chatHistory);
    desktopOverlayService.setMusicPlaybackState(false, initialSettings.music.autoMuteGameMusic);
    desktopOverlayService.setWorld3dLyricsEnabled(initialSettings.world3dLyricsEnabled);
    desktopOverlayService.setOverlayIdleUnloadSec(initialSettings.overlayIdleUnloadSec);
    desktopOverlayService.setSmtcSyncMode(initialSettings.smtcSyncMode);
    desktopOverlayService.setStreamChatHudConfig({
      pinned: Boolean(initialSettings.privacyGuard.streamerMode && initialSettings.streamChat.pinned),
      position: initialSettings.streamChat.position,
      compact: initialSettings.streamChat.compact,
      maxMessages: initialSettings.streamChat.maxMessages,
    });
    desktopOverlayService.setPerformanceMode(initialSettings.performanceMode);
    desktopOverlayService.setPowerProfile(
      initialSettings.powerProfile,
      initialSettings.preferNativeOverlay,
      initialSettings.overlayRenderMode,
      initialSettings.blurMode
    );

    registerIpcHandlers(() => mainWindow, {
      onQuitApp: () => {
        void quitApplicationCompletely();
      },
      onDesktopSettingsChanged: () => {
        if (!getCachedDesktopSettings().hibernateOnPlay) {
          cancelMainWindowHibernate();
        }
        syncTrayState();
      },
      onShowMainWindow: () => {
        showMainWindow();
      },
      onHideTrayMenu: () => {
        hideTrayWindow();
      },
    });

    setupSystemTray();
    void pruneStaleRelaunchArgFiles();
    desktopOverlayService.onStatusChange((status) => {
      syncTrayState();
      if (status.connectedClients > 0 && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
        setMainWindowThrottled(true);
        scheduleMainWindowHibernate();
      }
    });

    createWindow();

    const rendererDir = path.resolve(__dirname, 'renderer');
    desktopOverlayService.configurePaths(__dirname, rendererDir);
    if (initialSettings.overlayEnabled) {
      desktopOverlayService.start(__dirname, rendererDir).catch((err) => {
        console.warn('Overlay bridge initialization warning:', err);
      });
    }

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    cancelMainWindowHibernate();
    cancelTrayIdleDestroy();
    void cleanupAllIpcBackgroundServices();
    void desktopOverlayService.stop();
    if (trayWindow && !trayWindow.isDestroyed()) {
      trayWindow.destroy();
    }
    trayWindow = null;
    if (tray && !tray.isDestroyed()) {
      tray.destroy();
    }
    tray = null;
  });

  app.on('window-all-closed', () => {
    if (!isQuitting && (getCachedDesktopSettings().minimizeToTray || getCachedDesktopSettings().hibernateOnPlay)) {
      return;
    }
    if (process.platform !== 'darwin') {
      void quitApplicationCompletely();
    }
  });
}
