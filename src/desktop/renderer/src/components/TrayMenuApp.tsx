import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Pause, Pin, Power, MonitorDown, Wifi, WifiOff } from 'lucide-react';
import { useTheme } from '../theme/ThemeContext.js';
import { useLanguage } from '../i18n/LanguageContext.js';

interface TrayOverlayState {
  connectedClients: number;
  running: boolean;
  pauseOnOpen: boolean;
  hudPinned: boolean;
  mcVersion?: string;
  loader?: string;
}

const SwitchPill: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
      checked
        ? 'bg-emerald-primary border-emerald-primary'
        : 'bg-obsidian-bg border-obsidian-border'
    }`}
  >
    <span
      className={`inline-block h-2.5 w-2.5 rounded-full transition-transform ${
        checked ? 'translate-x-3.5 bg-obsidian-bg' : 'translate-x-0.5 bg-nordic-muted'
      }`}
    />
  </span>
);

export const TrayMenuApp: React.FC = () => {
  const { theme } = useTheme();
  const { t } = useLanguage();
  const [overlay, setOverlay] = useState<TrayOverlayState>({
    connectedClients: 0,
    running: false,
    pauseOnOpen: true,
    hudPinned: false,
  });
  const [minimizeToTray, setMinimizeToTray] = useState(true);

  const syncAll = useCallback(async () => {
    try {
      const [ov, settings] = await Promise.all([
        window.api.overlay.getStatus(),
        window.api.app.getDesktopSettings(),
      ]);
      if (ov) {
        setOverlay({
          connectedClients: ov.connectedClients ?? 0,
          running: Boolean(ov.running),
          pauseOnOpen: Boolean(ov.pauseOnOpen),
          hudPinned: Boolean(ov.hudConfig?.pinned),
          mcVersion: ov.context?.mcVersion,
          loader: ov.context?.loader,
        });
      }
      if (settings) {
        setMinimizeToTray(Boolean(settings.minimizeToTray));
      }
    } catch {}
  }, []);

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';

    void syncAll();

    const unsubOverlay = window.api.overlay.onStatusChanged((ov: any) => {
      if (!ov) return;
      setOverlay({
        connectedClients: ov.connectedClients ?? 0,
        running: Boolean(ov.running),
        pauseOnOpen: Boolean(ov.pauseOnOpen),
        hudPinned: Boolean(ov.hudConfig?.pinned),
        mcVersion: ov.context?.mcVersion,
        loader: ov.context?.loader,
      });
    });

    const unsubSettings = window.api.app.onSettingsChanged((settings: any) => {
      if (!settings) return;
      if (typeof settings.minimizeToTray === 'boolean') {
        setMinimizeToTray(settings.minimizeToTray);
      }
    });

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        void window.api.app.hideTrayMenu();
      }
    };
    const handleFocus = () => {
      void syncAll();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('focus', handleFocus);
    return () => {
      unsubOverlay();
      unsubSettings();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('focus', handleFocus);
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, [syncAll]);

  const connected = overlay.connectedClients > 0;

  const handleOpenApp = () => {
    void window.api.app.showMainWindow();
  };

  const handleTogglePause = async () => {
    const next = !overlay.pauseOnOpen;
    setOverlay((prev) => ({ ...prev, pauseOnOpen: next }));
    try {
      await window.api.overlay.setPauseOnOpen(next);
    } catch {}
  };

  const handleTogglePinHud = async () => {
    const next = !overlay.hudPinned;
    setOverlay((prev) => ({ ...prev, hudPinned: next }));
    try {
      await window.api.overlay.setHudConfig({ pinned: next });
    } catch {}
  };

  const handleToggleTray = async () => {
    const next = !minimizeToTray;
    setMinimizeToTray(next);
    try {
      await window.api.app.setMinimizeToTray(next);
    } catch {}
  };

  const handleQuit = () => {
    void window.api.app.quit();
  };

  return (
    <div
      data-theme={theme}
      className="w-screen h-screen p-1.5 bg-transparent text-nordic-text select-none overflow-hidden"
    >
      <div className="w-full h-full rounded-xl bg-obsidian-surface/95 border border-emerald-primary/35 shadow-[0_14px_34px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden">
        {/* Brand Header */}
        <div className="px-3.5 py-3 bg-obsidian-bg/90 border-b border-obsidian-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-primary/15 border border-emerald-primary/35 flex items-center justify-center shrink-0">
              <img
                src="./favicon-32x32.png"
                alt="LoadModer"
                className="w-4 h-4 object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-nordic-text tracking-tight leading-tight">
                LoadModer
              </div>
              <div className="text-[10px] font-mono text-nordic-muted truncate leading-tight mt-0.5">
                {connected && overlay.mcVersion
                  ? `MC ${overlay.mcVersion} • ${(overlay.loader || 'fabric').toUpperCase()}`
                  : overlay.running
                  ? t.tray.overlayReady
                  : t.tray.standbyMode}
              </div>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${
              connected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {connected ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
            <span>{connected ? t.tray.connected : t.tray.standby}</span>
          </span>
        </div>

        {/* Primary Action */}
        <div className="px-3 pt-2.5 pb-2">
          <button
            type="button"
            onClick={handleOpenApp}
            className="w-full py-2 px-3 rounded-lg bg-emerald-primary hover:bg-emerald-active text-obsidian-bg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{t.tray.openApp}</span>
          </button>
        </div>

        {/* Quick Toggles */}
        <div className="px-2 pb-2 flex-1 flex flex-col justify-center gap-0.5">
          <button
            type="button"
            onClick={handleTogglePause}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Pause className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.autoPause}</span>
            </span>
            <SwitchPill checked={overlay.pauseOnOpen} />
          </button>

          <button
            type="button"
            onClick={handleTogglePinHud}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Pin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.pinHud}</span>
            </span>
            <SwitchPill checked={overlay.hudPinned} />
          </button>

          <button
            type="button"
            onClick={handleToggleTray}
            className="w-full px-2.5 py-2 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <MonitorDown className="w-3.5 h-3.5 text-nordic-muted shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.runInBackground}</span>
            </span>
            <SwitchPill checked={minimizeToTray} />
          </button>
        </div>

        {/* Footer Quit */}
        <div className="px-2 py-2 border-t border-obsidian-border bg-obsidian-bg/50">
          <button
            type="button"
            onClick={handleQuit}
            className="w-full px-2.5 py-1.5 rounded-lg hover:bg-red-500/15 text-nordic-muted hover:text-red-300 flex items-center justify-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" />
            <span>{t.tray.quitCompletely}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
