import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cpu,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  MonitorDown,
  Pause,
  Pin,
  Power,
  Shield,
  Sparkles,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useTheme } from '../theme/ThemeContext.js';
import { useLanguage } from '../i18n/LanguageContext.js';

type PowerProfile = 'eco' | 'balanced' | 'high-end' | 'custom';
type RenderModePref = 'auto' | 'native' | 'osr';

interface TrayOverlayState {
  enabled: boolean;
  connectedClients: number;
  running: boolean;
  pauseOnOpen: boolean;
  hudPinned: boolean;
  privacyEnabled: boolean;
  renderMode: 'native' | 'osr';
  renderModePref: RenderModePref;
  powerProfile: PowerProfile;
  mcVersion?: string;
  loader?: string;
}

const SwitchPill: React.FC<{ checked: boolean; dangerOff?: boolean }> = ({ checked, dangerOff }) => (
  <span
    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
      checked
        ? 'bg-emerald-primary border-emerald-primary'
        : dangerOff
        ? 'bg-red-500/35 border-red-400/60'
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
    enabled: true,
    connectedClients: 0,
    running: false,
    pauseOnOpen: true,
    hudPinned: false,
    privacyEnabled: false,
    renderMode: 'native',
    renderModePref: 'auto',
    powerProfile: 'balanced',
  });
  const [minimizeToTray, setMinimizeToTray] = useState(true);
  const [hibernateOnPlay, setHibernateOnPlay] = useState(true);
  const [reloadingAsset, setReloadingAsset] = useState<'shader' | 'resourcepack' | null>(null);
  const reloadTimerRef = useRef<number | null>(null);

  const applyOverlaySnapshot = useCallback((ov: any) => {
    if (!ov) return;
    setOverlay((prev) => ({
      enabled: ov.enabled !== false,
      connectedClients: ov.connectedClients ?? 0,
      running: Boolean(ov.running),
      pauseOnOpen: Boolean(ov.pauseOnOpen),
      hudPinned: Boolean(ov.hudConfig?.pinned),
      privacyEnabled: Boolean(ov.privacyGuard?.enabled),
      renderMode: ov.renderMode === 'osr' ? 'osr' : 'native',
      renderModePref:
        ov.overlayRenderModePreference === 'native' ||
        ov.overlayRenderModePreference === 'osr' ||
        ov.overlayRenderModePreference === 'auto'
          ? ov.overlayRenderModePreference
          : prev.renderModePref,
      powerProfile:
        ov.powerProfile === 'eco' || ov.powerProfile === 'high-end' || ov.powerProfile === 'custom'
          ? ov.powerProfile
          : 'balanced',
      mcVersion: ov.context?.mcVersion,
      loader: ov.context?.loader,
    }));
  }, []);

  const applySettingsSnapshot = useCallback((settings: any) => {
    if (!settings) return;
    if (typeof settings.minimizeToTray === 'boolean') {
      setMinimizeToTray(settings.minimizeToTray);
    }
    if (typeof settings.hibernateOnPlay === 'boolean') {
      setHibernateOnPlay(settings.hibernateOnPlay);
    }
    setOverlay((prev) => ({
      ...prev,
      enabled: typeof settings.overlayEnabled === 'boolean' ? settings.overlayEnabled : prev.enabled,
      powerProfile:
        settings.powerProfile === 'eco' ||
        settings.powerProfile === 'balanced' ||
        settings.powerProfile === 'high-end' ||
        settings.powerProfile === 'custom'
          ? settings.powerProfile
          : prev.powerProfile,
      renderModePref:
        settings.overlayRenderMode === 'auto' ||
        settings.overlayRenderMode === 'native' ||
        settings.overlayRenderMode === 'osr'
          ? settings.overlayRenderMode
          : prev.renderModePref,
    }));
  }, []);

  const syncAll = useCallback(async () => {
    try {
      const [ov, settings] = await Promise.all([
        window.api.overlay.getStatus(),
        window.api.app.getDesktopSettings(),
      ]);
      applyOverlaySnapshot(ov);
      applySettingsSnapshot(settings);
    } catch {}
  }, [applyOverlaySnapshot, applySettingsSnapshot]);

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';

    void syncAll();

    const unsubOverlay = window.api.overlay.onStatusChanged((ov: any) => {
      applyOverlaySnapshot(ov);
    });

    const unsubSettings = window.api.app.onSettingsChanged((settings: any) => {
      applySettingsSnapshot(settings);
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
      if (reloadTimerRef.current !== null) {
        window.clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = null;
      }
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('focus', handleFocus);
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, [applyOverlaySnapshot, applySettingsSnapshot, syncAll]);

  const connected = overlay.connectedClients > 0;
  const overlayDisabledClass = overlay.enabled ? '' : 'opacity-45 pointer-events-none';

  const handleOpenApp = () => {
    void window.api.app.showMainWindow();
  };

  const handleSelectPowerProfile = async (profile: PowerProfile) => {
    setOverlay((prev) => ({ ...prev, powerProfile: profile }));
    try {
      const res = await window.api.app.setPowerProfile(profile);
      if (res?.settings) applySettingsSnapshot(res.settings);
      if (res?.status) applyOverlaySnapshot(res.status);
    } catch {}
  };

  const handleSelectRenderMode = async (mode: RenderModePref) => {
    setOverlay((prev) => ({ ...prev, renderModePref: mode, powerProfile: 'custom' }));
    try {
      const res = await window.api.app.updatePowerCompatSettings({ overlayRenderMode: mode });
      if (res?.settings) applySettingsSnapshot(res.settings);
      if (res?.status) applyOverlaySnapshot(res.status);
    } catch {}
  };

  const handleToggleMasterOverlay = async () => {
    const next = !overlay.enabled;
    setOverlay((prev) => ({ ...prev, enabled: next }));
    try {
      const status = await window.api.overlay.setEnabled(next);
      if (status) applyOverlaySnapshot(status);
    } catch {}
  };

  const handleToggleHibernate = async () => {
    const next = !hibernateOnPlay;
    setHibernateOnPlay(next);
    try {
      const res = await window.api.app.updatePowerCompatSettings({ hibernateOnPlay: next });
      if (res?.settings) applySettingsSnapshot(res.settings);
    } catch {}
  };

  const handleTogglePinHud = async () => {
    const next = !overlay.hudPinned;
    setOverlay((prev) => ({ ...prev, hudPinned: next }));
    try {
      await window.api.overlay.setHudConfig({ pinned: next });
    } catch {}
  };

  const handleTogglePrivacyGuard = async () => {
    const next = !overlay.privacyEnabled;
    setOverlay((prev) => ({ ...prev, privacyEnabled: next }));
    try {
      await window.api.overlay.setPrivacyGuard({ enabled: next });
    } catch {}
  };

  const handleTogglePause = async () => {
    const next = !overlay.pauseOnOpen;
    setOverlay((prev) => ({ ...prev, pauseOnOpen: next }));
    try {
      await window.api.overlay.setPauseOnOpen(next);
    } catch {}
  };

  const handleToggleTray = async () => {
    const next = !minimizeToTray;
    setMinimizeToTray(next);
    try {
      await window.api.app.setMinimizeToTray(next);
    } catch {}
  };

  const handleQuickReload = async (kind: 'shader' | 'resourcepack') => {
    if (!connected || !overlay.enabled || reloadingAsset) return;
    setReloadingAsset(kind);
    try {
      await window.api.overlay.triggerAssetReload(kind);
    } catch {
    } finally {
      if (reloadTimerRef.current !== null) {
        window.clearTimeout(reloadTimerRef.current);
      }
      reloadTimerRef.current = window.setTimeout(() => {
        reloadTimerRef.current = null;
        setReloadingAsset(null);
      }, 400);
    }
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
        <div className="px-3 py-2 bg-obsidian-bg/90 border-b border-obsidian-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-primary/15 border border-emerald-primary/35 flex items-center justify-center shrink-0">
              <img
                src="./favicon-32x32.png"
                alt="LoadModer"
                className="w-4 h-4 object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-nordic-text tracking-tight leading-tight">
                  LoadModer
                </span>
                {overlay.enabled ? (
                  <span className="px-1.5 py-0.5 rounded bg-obsidian-card border border-obsidian-border text-[9px] font-mono text-nordic-muted uppercase leading-none">
                    {overlay.renderMode === 'native' ? t.tray.modeNative : t.tray.modeOsr}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/40 text-[9px] font-mono text-red-300 uppercase leading-none">
                    OFF
                  </span>
                )}
              </div>
              <div className="text-[10px] font-mono text-nordic-muted truncate leading-tight mt-0.5">
                {!overlay.enabled
                  ? t.tray.overlayOff
                  : connected && overlay.mcVersion
                  ? `MC ${overlay.mcVersion} • ${(overlay.loader || 'fabric').toUpperCase()}`
                  : overlay.running
                  ? t.tray.overlayReady
                  : t.tray.standbyMode}
              </div>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${
              !overlay.enabled
                ? 'bg-red-500/10 border-red-500/35 text-red-300'
                : connected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {connected && overlay.enabled ? (
              <Wifi className="w-2.5 h-2.5" />
            ) : (
              <WifiOff className="w-2.5 h-2.5" />
            )}
            <span>
              {!overlay.enabled ? 'OFF' : connected ? t.tray.connected : t.tray.standby}
            </span>
          </span>
        </div>

        <div className="px-3 pt-2 pb-1 space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={handleOpenApp}
            className="w-full py-1.5 px-3 rounded-lg bg-emerald-primary hover:bg-emerald-active text-obsidian-bg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{t.tray.openApp}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleMasterOverlay()}
            className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
              overlay.enabled
                ? 'bg-obsidian-card/85 hover:bg-obsidian-hover border-obsidian-border'
                : 'bg-red-500/10 hover:bg-red-500/15 border-red-500/40'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Power
                className={`w-3.5 h-3.5 shrink-0 ${
                  overlay.enabled ? 'text-emerald-400' : 'text-red-400'
                }`}
              />
              <span className="text-[11px] font-semibold text-nordic-text truncate">
                {t.ultraLight.trayKillSwitchLabel}
              </span>
            </span>
            <SwitchPill checked={overlay.enabled} dangerOff />
          </button>
        </div>

        <div className={`px-3 py-1 space-y-1.5 shrink-0 ${overlayDisabledClass}`}>
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-nordic-muted flex items-center gap-1">
                <Zap className="w-3 h-3 text-emerald-400" />
                {t.tray.powerProfile}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-lg bg-obsidian-bg border border-obsidian-border">
              {(
                [
                  ['eco', t.tray.profileUltraLight],
                  ['balanced', t.tray.profileBalanced],
                  ['high-end', t.tray.profileFull],
                  ['custom', t.tray.profileCustom],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  disabled={!overlay.enabled}
                  tabIndex={overlay.enabled ? 0 : -1}
                  onClick={() => void handleSelectPowerProfile(id)}
                  className={`py-1 px-0.5 rounded-md text-[9px] font-semibold transition-colors cursor-pointer truncate ${
                    overlay.powerProfile === id
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-nordic-muted hover:text-nordic-text border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-nordic-muted flex items-center gap-1">
                <Layers className="w-3 h-3 text-emerald-400" />
                {t.tray.renderMode}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-obsidian-bg border border-obsidian-border">
              {(
                [
                  ['auto', t.tray.modeAuto],
                  ['native', t.tray.modeNative],
                  ['osr', t.tray.modeOsr],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  disabled={!overlay.enabled}
                  tabIndex={overlay.enabled ? 0 : -1}
                  onClick={() => void handleSelectRenderMode(id)}
                  className={`py-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                    overlay.renderModePref === id
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-nordic-muted hover:text-nordic-text border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-2 py-1 flex-1 flex flex-col justify-center gap-0.5 min-h-0">
          <button
            type="button"
            onClick={() => void handleToggleHibernate()}
            className="w-full px-2.5 py-1 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Cpu className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.hibernateOnPlay}</span>
            </span>
            <SwitchPill checked={hibernateOnPlay} />
          </button>

          <button
            type="button"
            disabled={!overlay.enabled}
            tabIndex={overlay.enabled ? 0 : -1}
            onClick={() => void handleTogglePinHud()}
            className={`w-full px-2.5 py-1 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${overlayDisabledClass}`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Pin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.pinHud}</span>
            </span>
            <SwitchPill checked={overlay.hudPinned} />
          </button>

          <button
            type="button"
            disabled={!overlay.enabled}
            tabIndex={overlay.enabled ? 0 : -1}
            onClick={() => void handleTogglePrivacyGuard()}
            className={`w-full px-2.5 py-1 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${overlayDisabledClass}`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Shield className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.privacyGuard}</span>
            </span>
            <SwitchPill checked={overlay.privacyEnabled} />
          </button>

          <button
            type="button"
            disabled={!overlay.enabled}
            tabIndex={overlay.enabled ? 0 : -1}
            onClick={() => void handleTogglePause()}
            className={`w-full px-2.5 py-1 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${overlayDisabledClass}`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Pause className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.autoPause}</span>
            </span>
            <SwitchPill checked={overlay.pauseOnOpen} />
          </button>

          <button
            type="button"
            onClick={() => void handleToggleTray()}
            className="w-full px-2.5 py-1 rounded-lg hover:bg-obsidian-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <MonitorDown className="w-3.5 h-3.5 text-nordic-muted shrink-0" />
              <span className="text-[11px] text-nordic-text truncate">{t.tray.runInBackground}</span>
            </span>
            <SwitchPill checked={minimizeToTray} />
          </button>

          {connected && overlay.enabled && (
            <div className="grid grid-cols-2 gap-1.5 px-1 pt-1">
              <button
                type="button"
                disabled={reloadingAsset !== null}
                onClick={() => void handleQuickReload('shader')}
                className="px-2 py-1 rounded-lg bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-50 border border-obsidian-border text-[10px] font-medium text-nordic-text flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <Sparkles className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="truncate">{t.tray.reloadShaders}</span>
              </button>
              <button
                type="button"
                disabled={reloadingAsset !== null}
                onClick={() => void handleQuickReload('resourcepack')}
                className="px-2 py-1 rounded-lg bg-obsidian-card hover:bg-obsidian-hover disabled:opacity-50 border border-obsidian-border text-[10px] font-medium text-nordic-text flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <ImageIcon className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="truncate">{t.tray.reloadPacks}</span>
              </button>
            </div>
          )}
        </div>

        <div className="px-2 py-1.5 border-t border-obsidian-border bg-obsidian-bg/50 shrink-0">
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
