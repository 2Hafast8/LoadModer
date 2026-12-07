import { app, BrowserWindow, Tray, nativeImage, screen, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { registerIpcHandlers } from './ipcHandlers.js';
import {
  computeTrayPopupPosition,
  getCachedDesktopSettings,
  loadDesktopSettings,
} from './desktopSettings.js';
import { desktopOverlayService } from '../overlay/service.js';

app.setName('LoadModer');
if (process.platform === 'win32') {
  app.setAppUserModelId('LoadModer');
}

app.setPath('userData', path.join(app.getPath('appData'), 'loadmoder-desktop'));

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
let hasShownTrayBalloon = false;
let lastTrayHideAt = 0;

const TRAY_POPUP_WIDTH = 288;
const TRAY_POPUP_HEIGHT = 316;

function safeSendToTray(channel: string, payload?: unknown): void {
  if (trayWindow && !trayWindow.isDestroyed() && !trayWindow.webContents.isDestroyed()) {
    try {
      trayWindow.webContents.send(channel, payload);
    } catch {}
  }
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
  const cjsPath = path.resolve(__dirname, 'preload.cjs');
  const preloadPath = existsSync(cjsPath) ? cjsPath : path.resolve(__dirname, 'preload.js');
  const appIcon = resolveAppIconPath();

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 780,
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
      mainWindow.show();
      if (!mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.focus();
      }
    }
  });

  mainWindow.on('focus', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.focus();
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
        mainWindow.hide();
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
  }
}

function ensureTrayWindow(): BrowserWindow {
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
  popup.on('blur', () => {
    hideTrayWindow();
  });
  popup.on('closed', () => {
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
  const popup = ensureTrayWindow();
  if (popup.isVisible()) {
    hideTrayWindow();
    return;
  }
  // Ignore immediate re-open when blur fired from clicking the tray icon itself
  if (Date.now() - lastTrayHideAt < 180) {
    return;
  }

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
  safeSendToTray('overlay:statusChanged', desktopOverlayService.getStatus());
  safeSendToTray('app:settingsChanged', getCachedDesktopSettings());
  popup.show();
  popup.focus();
}

function showMainWindow(): void {
  hideTrayWindow();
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
  safeSendToTray('overlay:statusChanged', desktopOverlayService.getStatus());
  safeSendToTray('app:settingsChanged', getCachedDesktopSettings());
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
  ensureTrayWindow();
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    const initialSettings = await loadDesktopSettings();
    desktopOverlayService.setOverlayKeybind(initialSettings.overlayKeybind);
    desktopOverlayService.setHudConfig(initialSettings.hudConfig);

    registerIpcHandlers(() => mainWindow, {
      onQuitApp: () => {
        void quitApplicationCompletely();
      },
      onDesktopSettingsChanged: () => {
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
    desktopOverlayService.onStatusChange(() => {
      syncTrayState();
    });

    createWindow();

    desktopOverlayService.start(__dirname, path.resolve(__dirname, 'renderer')).catch((err) => {
      console.warn('Overlay bridge initialization warning:', err);
    });

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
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
    if (!isQuitting && getCachedDesktopSettings().minimizeToTray) {
      return;
    }
    if (process.platform !== 'darwin') {
      void quitApplicationCompletely();
    }
  });
}
