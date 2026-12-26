import React, { useState, useEffect, useRef } from 'react';
import {
  Settings,
  Sparkles,
  Download,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Languages,
  Info,
  Bug,
  Palette,
  FolderGit2,
  ChevronDown,
  Monitor,
  Power,
  Keyboard,
  RotateCcw,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';
import {
  PowerCompatSettingsSection,
  type PowerCompatSettingsValue,
} from '../components/PowerCompatSettingsSection.js';
import type { CompatCapabilities, PowerProfileId } from '../../../overlay/protocol.js';
import { translations } from '../i18n/translations.js';
import { useTheme } from '../theme/ThemeContext.js';
import { MarkdownViewer } from '../components/MarkdownViewer.js';
import type { AppUpdateInfo } from '../components/UpdateModal.js';

interface SettingsViewProps {
  updateInfo?: AppUpdateInfo | null;
  onCheckUpdate?: () => void;
  isCheckingUpdate?: boolean;
  onStartTour?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  updateInfo,
  onCheckUpdate,
  isCheckingUpdate = false,
  onStartTour,
}) => {
  const { language, setLanguage, t } = useLanguage();
  const { setTheme } = useTheme();
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [localUpdateInfo, setLocalUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [localCheckingUpdate, setLocalCheckingUpdate] = useState(false);
  const effectiveUpdateInfo = updateInfo ?? localUpdateInfo;
  const effectiveIsCheckingUpdate = onCheckUpdate ? isCheckingUpdate : localCheckingUpdate;
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    percent: number;
    speed: string;
    downloadedBytes: number;
    totalBytes: number;
  } | null>(null);
  const [downloadedFilePath, setDownloadedFilePath] = useState<string | null>(null);
  const [isInstalling, setIsInstalling] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [minimizeToTray, setMinimizeToTray] = useState(true);
  const [compatCapabilities, setCompatCapabilities] = useState<CompatCapabilities | null>(null);
  const [powerCompat, setPowerCompat] = useState<PowerCompatSettingsValue>({
    overlayEnabled: true,
    powerProfile: 'balanced',
    hibernateOnPlay: true,
    overlayIdleUnloadSec: 60,
    overlayRenderMode: 'auto',
    blurMode: 'auto',
    performanceMode: {
      mode: 'off',
      autoFpsThreshold: 45,
      reduceBlur: true,
      osrScaleFactor: 0.75,
      maxOsrDpr: 1.0,
    },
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
  const [hardwareProfile, setHardwareProfile] = useState<{
    totalRamGb: number;
    gpuNames: string[];
    hasDiscreteGpu: boolean;
    recommendedProfile: PowerProfileId;
    reason: string;
  } | null>(null);
  const [overlayKeybind, setOverlayKeybind] = useState<{
    key: string;
    shift: boolean;
    ctrl: boolean;
    alt: boolean;
  }>({ key: 'Tab', shift: true, ctrl: false, alt: false });
  const [recordingKeybind, setRecordingKeybind] = useState(false);
  const keybindBtnRef = useRef<HTMLButtonElement | null>(null);
  const [keybindWarning, setKeybindWarning] = useState<string | null>(null);
  const [jbrStatus, setJbrStatus] = useState<{
    major: 21 | 25;
    label: string;
    installed: boolean;
    approxSizeMb: number;
    downloading: boolean;
    progressPercent: number;
    stage?: string;
    enhancedHotSwapEnabled: boolean;
    activeInMinecraft: boolean;
  } | null>(null);
  const [installingJbr, setInstallingJbr] = useState(false);

  useEffect(() => {
    let active = true;
    const hydrateFromSettings = (s: any) => {
      if (!s) return;
      if (typeof s.minimizeToTray === 'boolean') setMinimizeToTray(s.minimizeToTray);
      if (s.overlayKeybind) setOverlayKeybind(s.overlayKeybind);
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
      if (active) hydrateFromSettings(s);
    }).catch(() => {});

    window.api.app?.getHardwareProfile?.().then((hw: any) => {
      if (active && hw) setHardwareProfile(hw);
    }).catch(() => {});

    window.api.overlay?.getStatus?.().then((ov: any) => {
      if (active && ov) setCompatCapabilities(ov.compatCapabilities ?? null);
    }).catch(() => {});

    const unsubSettings = window.api.app?.onSettingsChanged?.((s: any) => {
      hydrateFromSettings(s);
    });

    const refreshJbr = () => {
      window.api.overlay?.getJbrStatus?.().then((st: any) => {
        if (active && st) setJbrStatus(st);
      }).catch(() => {});
    };
    refreshJbr();
    const unsubOverlay = window.api.overlay?.onStatusChanged?.((ov: any) => {
      if (!ov) return;
      setCompatCapabilities(ov.compatCapabilities ?? null);
      if (ov.jbrRuntime) {
        setJbrStatus({
          major: ov.jbrRuntime.major,
          label: ov.jbrRuntime.label,
          installed: Boolean(ov.jbrRuntime.installed),
          approxSizeMb: Number(ov.jbrRuntime.approxSizeMb ?? 96),
          downloading: Boolean(ov.jbrRuntime.downloading),
          progressPercent: Number(ov.jbrRuntime.progressPercent ?? 0),
          stage: ov.jbrRuntime.stage,
          enhancedHotSwapEnabled: Boolean(ov.enhancedHotSwapEnabled ?? true),
          activeInMinecraft: Boolean(ov.context?.enhancedHotSwap),
        });
      }
    });

    return () => {
      active = false;
      unsubSettings?.();
      unsubOverlay?.();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!recordingKeybind) return;
    const mapDomCodeToCanonical = (ev: KeyboardEvent): string | null => {
      const code = ev.code;
      if (code === 'Tab') return 'Tab';
      if (code === 'Insert') return 'Insert';
      if (code === 'Home') return 'Home';
      if (code === 'End') return 'End';
      if (code === 'PageUp') return 'PageUp';
      if (code === 'PageDown') return 'PageDown';
      if (code === 'ShiftRight') return 'RightShift';
      if (code === 'ShiftLeft') return 'LeftShift';
      if (code === 'ControlRight') return 'RightCtrl';
      if (code === 'ControlLeft') return 'LeftCtrl';
      if (code === 'AltRight') return 'RightAlt';
      if (code === 'AltLeft') return 'LeftAlt';
      if (code === 'Backquote') return 'Grave';
      if (code === 'Minus') return 'Minus';
      if (code === 'Equal') return 'Equal';
      if (code === 'BracketLeft') return 'BracketLeft';
      if (code === 'BracketRight') return 'BracketRight';
      if (code === 'Backslash') return 'Backslash';
      if (code === 'Semicolon') return 'Semicolon';
      if (code === 'Comma') return 'Comma';
      if (code === 'Period') return 'Period';
      if (code === 'Slash') return 'Slash';
      if (/^F([1-9]|1[0-2])$/.test(code)) return code;
      if (/^Key[A-Z]$/.test(code)) return code.slice(3);
      if (/^Digit[0-9]$/.test(code)) return code.slice(5);
      return null;
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      const targetEl = ev.target as HTMLElement | null;
      if (targetEl?.closest('input, textarea, [contenteditable="true"]')) {
        setRecordingKeybind(false);
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();

      if (ev.code === 'Escape') {
        setRecordingKeybind(false);
        setKeybindWarning(null);
        return;
      }

      const canonical = mapDomCodeToCanonical(ev);
      if (!canonical) {
        setKeybindWarning(t.settingsOverlay.keybindUnsupported);
        return;
      }

      const isBareModifier = [
        'LeftShift',
        'RightShift',
        'LeftCtrl',
        'RightCtrl',
        'LeftAlt',
        'RightAlt',
      ].includes(canonical);

      // Wait if user presses LeftShift/LeftCtrl/LeftAlt as modifier prefix unless RightShift/RightCtrl/RightAlt
      if (canonical === 'LeftShift' || canonical === 'LeftCtrl' || canonical === 'LeftAlt') {
        return;
      }

      const nextBind = isBareModifier
        ? { key: canonical, shift: false, ctrl: false, alt: false }
        : { key: canonical, shift: ev.shiftKey, ctrl: ev.ctrlKey, alt: ev.altKey };

      if (!nextBind.shift && !nextBind.ctrl && !nextBind.alt && ['W', 'A', 'S', 'D'].includes(nextBind.key)) {
        setKeybindWarning(t.settingsOverlay.keybindWasdWarning);
      } else {
        setKeybindWarning(null);
      }

      setOverlayKeybind(nextBind);
      setRecordingKeybind(false);
      void window.api.overlay.setKeybind(nextBind).then(() => {
        const label = [
          nextBind.ctrl ? 'Ctrl' : null,
          nextBind.alt ? 'Alt' : null,
          nextBind.shift ? 'Shift' : null,
          nextBind.key,
        ]
          .filter(Boolean)
          .join('+');
        showNotice(t.settingsOverlay.keybindUpdatedNotice.replace('{label}', label));
      });
    };

    const handlePointerDownOutside = (ev: MouseEvent) => {
      if (keybindBtnRef.current && !keybindBtnRef.current.contains(ev.target as Node)) {
        setRecordingKeybind(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('mousedown', handlePointerDownOutside, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('mousedown', handlePointerDownOutside, true);
    };
  }, [recordingKeybind, t.settingsOverlay]);

  useEffect(() => {
    const unsubscribe = window.api.updater?.onProgress?.((progress: any) => {
      setDownloadProgress(progress);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setDownloadedFilePath(null);
    if (!effectiveUpdateInfo?.updateAvailable) return;

    const assetsToCheck = [effectiveUpdateInfo.setupAsset, effectiveUpdateInfo.portableAsset].filter(
      (a): a is NonNullable<typeof a> => Boolean(a?.name)
    );
    if (assetsToCheck.length === 0) return;

    (async () => {
      for (const asset of assetsToCheck) {
        try {
          const cached = await window.api.updater?.checkCached?.(
            asset.name,
            asset.sha256,
            asset.size,
            asset.sha512
          );
          if (!cancelled && cached?.exists && cached.filePath) {
            setDownloadedFilePath(cached.filePath);
            return;
          }
        } catch {}
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    effectiveUpdateInfo?.updateAvailable,
    effectiveUpdateInfo?.latestVersion,
    effectiveUpdateInfo?.setupAsset?.name,
    effectiveUpdateInfo?.portableAsset?.name,
  ]);

  const showNotice = (msg: string) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setActionNotice(msg);
    noticeTimerRef.current = setTimeout(() => {
      setActionNotice(null);
      noticeTimerRef.current = null;
    }, 3000);
  };

  const handleCheckUpdateClick = async () => {
    if (onCheckUpdate) {
      onCheckUpdate();
      return;
    }
    if (localCheckingUpdate) return;
    setLocalCheckingUpdate(true);
    setErrorMessage(null);
    try {
      const info = await window.api.updater?.check?.();
      if (info) {
        setLocalUpdateInfo(info);
        if (!info.updateAvailable) {
          showNotice(t.updater.upToDateDesc.replace('{version}', info.currentVersion));
        }
      }
    } catch (err: any) {
      setErrorMessage(err?.message || t.updater.checkFailed);
    } finally {
      setLocalCheckingUpdate(false);
    }
  };

  const handleDownload = async (target: 'setup' | 'portable') => {
    if (downloading || isInstalling) return;
    const targetAsset = target === 'portable' ? effectiveUpdateInfo?.portableAsset : effectiveUpdateInfo?.setupAsset;
    if (!targetAsset) {
      setErrorMessage('Asset binary not found for target release.');
      return;
    }

    setDownloading(true);
    setErrorMessage(null);
    setDownloadedFilePath(null);
    setDownloadProgress({
      percent: 0,
      speed: '0 B/s',
      downloadedBytes: 0,
      totalBytes: targetAsset.size,
    });

    try {
      const res = await window.api.updater.download(
        targetAsset.downloadUrl,
        targetAsset.name,
        targetAsset.sha256,
        targetAsset.size,
        targetAsset.sha512
      );

      if (res.success && res.filePath) {
        setDownloadedFilePath(res.filePath);
      } else {
        setErrorMessage(res.error || t.updater?.downloadFailed || 'Failed to download update.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Network error occurred.');
    } finally {
      setDownloading(false);
    }
  };

  const handleApplyUpdate = async () => {
    if (!downloadedFilePath || isInstalling) return;
    setIsInstalling(true);
    setErrorMessage(null);

    try {
      const res = await window.api.updater.install(downloadedFilePath);
      if (!res.success) {
        setIsInstalling(false);
        setErrorMessage(res.error || 'Failed to apply update.');
      }
    } catch (err: any) {
      setIsInstalling(false);
      setErrorMessage(err?.message || 'System error occurred.');
    }
  };

  const handleOpenFolder = (filePath: string) => {
    const folder = filePath.substring(0, Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/')));
    window.api.instances.openFolder(folder || filePath);
  };

  const handleOpenGitHubIssues = () => {
    window.open('https://github.com/2Hafast8/LoadModer/issues/new', '_blank');
  };

  const handleOpenGitHubRepo = () => {
    window.open('https://github.com/2Hafast8/LoadModer', '_blank');
  };

  const handleToggleMinimizeToTray = async () => {
    const next = !minimizeToTray;
    setMinimizeToTray(next);
    try {
      const updated = await window.api.app.setMinimizeToTray(next);
      setMinimizeToTray(updated.minimizeToTray);
      showNotice(
        updated.minimizeToTray
          ? t.settingsOverlay.trayEnabledNotice
          : t.settingsOverlay.trayDisabledNotice
      );
    } catch {}
  };

  const handleSelectPowerProfile = async (nextProfile: PowerProfileId) => {
    setPowerCompat((prev) => ({ ...prev, powerProfile: nextProfile }));
    try {
      const res = await window.api.app.setPowerProfile(nextProfile);
      const label =
        nextProfile === 'eco'
          ? t.ultraLight.profileUltraLight
          : nextProfile === 'balanced'
          ? t.ultraLight.profileBalanced
          : nextProfile === 'high-end'
          ? t.ultraLight.profileFull
          : t.ultraLight.profileCustom;
      if (res?.settings) {
        showNotice(t.settingsOverlay.powerProfileChangedNotice.replace('{profile}', label));
      }
    } catch {}
  };

  const handleUpdatePowerCompatPatch = async (patch: Record<string, unknown>) => {
    try {
      await window.api.app.updatePowerCompatSettings(patch);
    } catch {}
  };

  const handleQuitApp = () => {
    void window.api.app?.quit?.();
  };

  const handleResetKeybind = async () => {
    const def = { key: 'Tab', shift: true, ctrl: false, alt: false };
    setRecordingKeybind(false);
    setKeybindWarning(null);
    setOverlayKeybind(def);
    try {
      await window.api.overlay.setKeybind(def);
      showNotice(t.settingsOverlay.keybindResetNotice);
    } catch {}
  };

  const handleInstallOrToggleJbr = async () => {
    if (installingJbr || jbrStatus?.downloading) return;
    if (!jbrStatus?.installed) {
      setInstallingJbr(true);
      try {
        const res = await window.api.overlay.installJbr({ switchNow: false });
        if (res.success) {
          showNotice(t.settingsOverlay.jbrInstalledNotice.replace('{major}', String(res.major ?? 25)));
        } else {
          showNotice(res.error || t.settingsOverlay.jbrInstallFailNotice);
        }
      } catch (err: any) {
        showNotice(err?.message || t.settingsOverlay.jbrInstallFailNotice);
      } finally {
        setInstallingJbr(false);
        window.api.overlay?.getJbrStatus?.().then((st: any) => st && setJbrStatus(st)).catch(() => {});
      }
      return;
    }
    const nextEnabled = !jbrStatus.enhancedHotSwapEnabled;
    try {
      await window.api.overlay.setEnhancedHotSwap(nextEnabled);
      window.api.overlay?.getJbrStatus?.().then((st: any) => st && setJbrStatus(st)).catch(() => {});
      showNotice(
        nextEnabled
          ? t.settingsOverlay.jbrEnabledNotice
          : t.settingsOverlay.jbrDisabledNotice
      );
    } catch (err: any) {
      showNotice(err?.message || t.settingsOverlay.jbrInstallFailNotice);
    }
  };

  const formattedKeybind = [
    overlayKeybind.ctrl ? 'Ctrl' : null,
    overlayKeybind.alt ? 'Alt' : null,
    overlayKeybind.shift ? 'Shift' : null,
    overlayKeybind.key || 'Tab',
  ]
    .filter(Boolean)
    .join('+');

  const currentVer = effectiveUpdateInfo?.currentVersion || '2.14.0';
  const hasUpdate = Boolean(effectiveUpdateInfo?.updateAvailable);

  return (
    <div className="flex flex-col h-full bg-obsidian-bg">
      <div className="p-4 border-b border-obsidian-border bg-obsidian-surface flex items-center justify-between">
        <div className="w-full max-w-5xl mx-auto flex items-center justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <Settings className="w-4 h-4 text-emerald-primary" />
              <h2 className="text-xs font-semibold text-nordic-text uppercase tracking-wider">
                {t.settings?.title || 'Application Settings'}
              </h2>
            </div>
            <p className="text-[11px] text-nordic-muted">
              {t.settings?.subtitle || 'Update hub, language, appearance, and developer information'}
            </p>
          </div>
        </div>
      </div>

      {actionNotice && (
        <div className="px-4 py-2 text-xs flex items-center justify-center space-x-2 bg-emerald-dark/30 border-b border-emerald-primary text-emerald-active animate-fade-in">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 cq-pad-compact">
        <div className="w-full max-w-5xl mx-auto space-y-5">
          <section data-tour="settings-update-hub" className="border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-obsidian-border pb-3">
              <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs font-bold text-nordic-text truncate">
                    {t.settings?.updateHubTitle || 'Update Hub'}
                  </h3>
                  <p className="text-[11px] text-nordic-muted truncate">
                    {t.settings?.updateHubDesc || 'Check for the latest releases and update LoadModer safely'}
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-2 shrink-0">
                <button
                  onClick={handleCheckUpdateClick}
                  disabled={effectiveIsCheckingUpdate || downloading || isInstalling}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-obsidian-surface border border-obsidian-border hover:border-emerald-primary/40 text-xs font-semibold text-nordic-text hover:text-emerald-primary transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${effectiveIsCheckingUpdate ? 'animate-spin text-emerald-primary' : ''}`} />
                  <span>{effectiveIsCheckingUpdate ? (t.settings?.checkingBtn || 'Checking...') : (t.settings?.checkUpdatesBtn || 'Check for Updates')}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-3 text-xs">
              <div className="p-3 rounded bg-obsidian-surface border border-obsidian-border flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-nordic-muted block">
                    {t.settings?.installedVersion || 'Installed Version:'}
                  </span>
                  <span className="font-mono font-bold text-nordic-text text-sm">v{currentVer}</span>
                </div>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-obsidian-bg border border-obsidian-border text-nordic-muted">
                  {t.settings?.statusCurrent || 'Current'}
                </span>
              </div>

              <div className={`p-3 rounded border flex items-center justify-between ${
                hasUpdate
                  ? 'bg-emerald-950/20 border-emerald-500/40'
                  : 'bg-obsidian-surface border-obsidian-border'
              }`}>
                <div>
                  <span className="text-[11px] text-nordic-muted block">
                    {t.settings?.latestVersion || 'Latest Version:'}
                  </span>
                  <span className={`font-mono font-bold text-sm ${hasUpdate ? 'text-emerald-primary' : 'text-nordic-text'}`}>
                    v{effectiveUpdateInfo?.latestVersion || currentVer}
                  </span>
                </div>
                {hasUpdate ? (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-primary text-obsidian-bg animate-pulse">
                    {t.settings?.statusAvailable || 'Available ✨'}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                    {t.settings?.statusLatest || 'Latest ✓'}
                  </span>
                )}
              </div>
            </div>

            {hasUpdate && (
              <div className="p-3.5 rounded bg-emerald-950/25 border border-emerald-500/30 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-emerald-primary">
                      {(t.settings?.updateReadyTitle || 'Update v{version} Ready to Download!').replace('{version}', effectiveUpdateInfo?.latestVersion || '')}
                    </h4>
                    <p className="text-[11px] text-nordic-muted">
                      {(t.settings?.releasedOn || 'Released on {date}').replace('{date}', effectiveUpdateInfo?.publishedAt ? new Date(effectiveUpdateInfo.publishedAt).toLocaleDateString() : '')}
                    </p>
                  </div>
                  <button
                    onClick={() => setShowNotes(!showNotes)}
                    className="flex items-center space-x-1 text-[11px] text-emerald-primary hover:underline cursor-pointer"
                  >
                    <span>{showNotes ? (t.settings?.hideNotes || 'Hide Notes') : (t.settings?.showNotes || 'View Release Notes')}</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showNotes ? 'rotate-180' : ''}`} />
                  </button>
                </div>

                {showNotes && effectiveUpdateInfo?.releaseNotes && (
                  <div className="p-3 rounded bg-obsidian-bg border border-obsidian-border max-h-48 overflow-y-auto text-xs">
                    <MarkdownViewer content={effectiveUpdateInfo.releaseNotes} />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    onClick={() => handleDownload('setup')}
                    disabled={downloading || isInstalling || Boolean(downloadedFilePath)}
                    className="flex items-center space-x-1.5 px-3.5 py-2 rounded bg-emerald-primary text-obsidian-bg hover:bg-emerald-active text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.settings?.downloadSetup || 'Download & Install Setup (.exe)'}</span>
                  </button>

                  <button
                    onClick={() => handleDownload('portable')}
                    disabled={downloading || isInstalling || Boolean(downloadedFilePath)}
                    className="flex items-center space-x-1.5 px-3 py-2 rounded bg-obsidian-surface border border-obsidian-border text-nordic-text hover:border-emerald-primary/40 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.settings?.downloadPortable || 'Download Portable (.exe)'}</span>
                  </button>
                </div>

                {downloading && downloadProgress && (
                  <div className="space-y-1.5 pt-2 border-t border-obsidian-border">
                    <div className="flex items-center justify-between text-[11px] font-mono text-nordic-muted">
                      <span>{(t.settings?.downloadingProgress || 'Downloading: {percent}%').replace('{percent}', downloadProgress.percent.toFixed(1))}</span>
                      <span>{downloadProgress.speed}</span>
                    </div>
                    <div className="w-full bg-obsidian-surface h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-emerald-primary h-full transition-all duration-150"
                        style={{ width: `${downloadProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {downloadedFilePath && (
                  <div className="p-3 rounded bg-emerald-950/40 border border-emerald-500/50 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2 text-xs text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 text-emerald-primary shrink-0" />
                      <span>{t.settings?.updateVerifiedReady || 'Verified update package is ready to apply!'}</span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => handleOpenFolder(downloadedFilePath)}
                        className="px-2.5 py-1 text-xs text-nordic-muted hover:text-nordic-text transition-colors cursor-pointer"
                      >
                        {t.settings?.openFolderBtn || 'Open Folder'}
                      </button>
                      <button
                        onClick={handleApplyUpdate}
                        disabled={isInstalling}
                        className="px-3.5 py-1.5 rounded bg-emerald-primary text-obsidian-bg hover:bg-emerald-active text-xs font-bold transition-colors cursor-pointer"
                      >
                        {isInstalling ? (t.settings?.applyingBtn || 'Applying...') : (t.settings?.applyAndRestartBtn || 'Install & Restart')}
                      </button>
                    </div>
                  </div>
                )}

                {errorMessage && (
                  <div className="p-3 rounded bg-red-950/30 border border-red-500/40 text-xs text-red-300 flex items-center space-x-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
                    <span>{errorMessage}</span>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-4 shadow-sm">
            <div className="flex items-center space-x-2.5 border-b border-obsidian-border pb-3">
              <div className="w-8 h-8 rounded bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Monitor className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-xs font-bold text-nordic-text">
                  {t.settingsOverlay.sectionTitle}
                </h3>
                <p className="text-[11px] text-nordic-muted">
                  {t.settingsOverlay.sectionDesc}
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <PowerCompatSettingsSection
                value={powerCompat}
                hardwareReason={hardwareProfile?.reason ?? null}
                compatCapabilities={compatCapabilities}
                onSelectPowerProfile={(p) => void handleSelectPowerProfile(p)}
                onUpdatePatch={(patch) => void handleUpdatePowerCompatPatch(patch)}
              />

              <div className="flex flex-wrap items-center justify-between p-3 rounded bg-obsidian-surface border border-obsidian-border gap-3">
                <div className="min-w-[180px] flex-1">
                  <div className="font-semibold text-nordic-text">
                    {t.settingsOverlay.minimizeLabel}
                  </div>
                  <div className="text-[11px] text-nordic-muted leading-relaxed">
                    {t.settingsOverlay.minimizeDesc}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={minimizeToTray}
                  onClick={handleToggleMinimizeToTray}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    minimizeToTray ? 'bg-emerald-primary' : 'bg-obsidian-hover border border-obsidian-border'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-obsidian-bg transition-transform ${
                      minimizeToTray ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="p-3 rounded bg-obsidian-surface border border-obsidian-border space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-[180px] flex-1">
                    <div className="font-semibold text-nordic-text flex items-center gap-1.5">
                      <Keyboard className="w-3.5 h-3.5 text-emerald-primary shrink-0" />
                      <span>{t.settingsOverlay.keybindTitle}</span>
                    </div>
                    <div className="text-[11px] text-nordic-muted leading-relaxed">
                      {t.settingsOverlay.keybindDesc}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      ref={keybindBtnRef}
                      type="button"
                      onClick={() => {
                        setKeybindWarning(null);
                        setRecordingKeybind((prev) => !prev);
                      }}
                      className={`px-3 py-1.5 rounded border text-xs font-mono font-bold transition-colors cursor-pointer ${
                        recordingKeybind
                          ? 'bg-emerald-primary text-black border-emerald-primary animate-pulse'
                          : 'bg-obsidian-card border-emerald-primary/45 text-emerald-300 hover:bg-obsidian-hover'
                      }`}
                    >
                      {recordingKeybind ? t.settingsOverlay.keybindRecording : formattedKeybind}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetKeybind}
                      title={t.settingsOverlay.keybindResetTooltip}
                      className="px-2.5 py-1.5 rounded bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-nordic-muted hover:text-nordic-text text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t.settingsOverlay.keybindResetBtn}</span>
                    </button>
                  </div>
                </div>
                {keybindWarning && (
                  <div className="px-2.5 py-1.5 rounded bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-300">
                    {keybindWarning}
                  </div>
                )}
              </div>

              <div className="p-3 rounded bg-obsidian-surface border border-obsidian-border space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-[180px] flex-1">
                    <div className="font-semibold text-nordic-text flex flex-wrap items-center gap-2">
                      <span>{t.settingsOverlay.jbrTitle}</span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                          jbrStatus?.activeInMinecraft
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : jbrStatus?.installed && jbrStatus?.enhancedHotSwapEnabled
                            ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                            : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
                        }`}
                      >
                        {jbrStatus?.activeInMinecraft
                          ? t.settingsOverlay.jbrBadgeActive
                          : jbrStatus?.installed
                          ? jbrStatus.enhancedHotSwapEnabled
                            ? t.settingsOverlay.jbrBadgeReady.replace('{major}', String(jbrStatus.major))
                            : t.settingsOverlay.jbrBadgeDisabled.replace('{major}', String(jbrStatus.major))
                          : t.settingsOverlay.jbrBadgeNotInstalled}
                      </span>
                    </div>
                    <div className="text-[11px] text-nordic-muted leading-relaxed">
                      {t.settingsOverlay.jbrDescPrefix}
                      <code className="text-emerald-300 break-all">-XX:+AllowEnhancedClassRedefinition</code>
                      {t.settingsOverlay.jbrDescSuffix}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={installingJbr || Boolean(jbrStatus?.downloading)}
                    onClick={handleInstallOrToggleJbr}
                    className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                      !jbrStatus?.installed
                        ? 'bg-emerald-primary hover:bg-emerald-active text-black font-bold'
                        : jbrStatus.enhancedHotSwapEnabled
                        ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                        : 'bg-obsidian-card border border-obsidian-border text-nordic-text hover:bg-obsidian-hover'
                    }`}
                  >
                    {installingJbr || jbrStatus?.downloading
                      ? t.settingsOverlay.jbrDownloadingBtn.replace('{percent}', String(jbrStatus?.progressPercent ?? 0))
                      : !jbrStatus?.installed
                      ? t.settingsOverlay.jbrInstallBtn
                          .replace('{major}', String(jbrStatus?.major ?? 25))
                          .replace('{size}', String(jbrStatus?.approxSizeMb ?? 96))
                      : jbrStatus.enhancedHotSwapEnabled
                      ? t.settingsOverlay.jbrActiveToggleBtn
                      : t.settingsOverlay.jbrEnableBtn}
                  </button>
                </div>
                {jbrStatus?.downloading && (
                  <div className="space-y-1">
                    <div className="h-1.5 rounded-full bg-obsidian-bg overflow-hidden">
                      <div
                        className="h-full bg-emerald-primary transition-all duration-200"
                        style={{ width: `${jbrStatus.progressPercent}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-emerald-300">
                      {jbrStatus.stage || t.settingsOverlay.jbrStageFallback}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between p-3 rounded bg-obsidian-surface border border-obsidian-border gap-2.5">
                <div className="min-w-[180px] flex-1">
                  <div className="font-semibold text-nordic-text">{t.settingsOverlay.quitTitle}</div>
                  <div className="text-[11px] text-nordic-muted">
                    {t.settingsOverlay.quitDesc}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleQuitApp}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-red-500/15 border border-red-500/35 text-red-300 hover:bg-red-500/25 text-xs font-semibold transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  <Power className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.settingsOverlay.quitBtn}</span>
                </button>
              </div>
            </div>
          </section>

          <section data-tour="settings-language-card" className="border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-3 shadow-sm">
            <div className="flex items-center space-x-2.5 border-b border-obsidian-border pb-3">
              <div className="w-8 h-8 rounded bg-obsidian-surface border border-obsidian-border flex items-center justify-center text-nordic-text">
                <Languages className="w-4 h-4 text-emerald-primary" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-nordic-text">
                  {t.settings?.languageTitle || 'Application Language'}
                </h3>
                <p className="text-[11px] text-nordic-muted">
                  {t.settings?.languageDesc || 'Choose the interface language for LoadModer'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-3 pt-1">
              <button
                onClick={() => {
                  setLanguage('id');
                  showNotice(translations.id.settingsOverlay.langChangedNotice);
                }}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between ${
                  language === 'id'
                    ? 'border-emerald-primary/70 bg-emerald-dark/20 text-emerald-active'
                    : 'border-obsidian-border bg-obsidian-surface text-nordic-muted hover:text-nordic-text'
                }`}
              >
                <div>
                  <div className="text-xs font-bold">{t.settings?.langIndonesian || 'Bahasa Indonesia'}</div>
                  <div className="text-[10px] font-mono opacity-70">{t.settings?.langIndonesianSub || 'Bahasa Baku Nasional'}</div>
                </div>
                {language === 'id' && <CheckCircle2 className="w-4 h-4 text-emerald-primary shrink-0 ml-2" />}
              </button>

              <button
                onClick={() => {
                  setLanguage('en');
                  showNotice(translations.en.settingsOverlay.langChangedNotice);
                }}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between ${
                  language === 'en'
                    ? 'border-emerald-primary/70 bg-emerald-dark/20 text-emerald-active'
                    : 'border-obsidian-border bg-obsidian-surface text-nordic-muted hover:text-nordic-text'
                }`}
              >
                <div>
                  <div className="text-xs font-bold">{t.settings?.langEnglish || 'English'}</div>
                  <div className="text-[10px] font-mono opacity-70">{t.settings?.langEnglishSub || 'International English'}</div>
                </div>
                {language === 'en' && <CheckCircle2 className="w-4 h-4 text-emerald-primary shrink-0 ml-2" />}
              </button>
            </div>
          </section>

          <section data-tour="settings-appearance-card" className="border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-3 shadow-sm">
            <div className="flex items-center space-x-2.5 border-b border-obsidian-border pb-3">
              <div className="w-8 h-8 rounded bg-obsidian-surface border border-obsidian-border flex items-center justify-center text-nordic-text shrink-0">
                <Palette className="w-4 h-4 text-emerald-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-xs font-bold text-nordic-text">
                  {t.settings?.appearanceTitle || 'Appearance & Tour'}
                </h3>
                <p className="text-[11px] text-nordic-muted">
                  {t.settings?.appearanceDesc || 'Nordic Obsidian theme and interactive spotlight tour reset'}
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs pt-1">
              <div>
                <div className="text-xs font-semibold text-nordic-text mb-2">
                  {t.settings?.visualThemeLabel || 'Visual Theme'}
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-3">
                  <button
                    onClick={() => {
                      setTheme('nordic');
                      showNotice(
                        (t.settings?.themeChangedNotice || 'Visual theme changed to {theme}.').replace(
                          '{theme}',
                          'Nordic Clean'
                        )
                      );
                    }}
                    className="p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between border-emerald-primary/70 bg-emerald-dark/20 text-emerald-active"
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="flex items-center space-x-2">
                        <span className="w-3 h-3 rounded-full bg-[#090D0B] border border-emerald-500/50 inline-block shrink-0" />
                        <span className="text-xs font-bold text-nordic-text truncate">
                          {t.settings?.themeNordicLabel || 'Nordic Clean (Default)'}
                        </span>
                      </div>
                      <div className="text-[10px] text-nordic-muted mt-1 leading-snug">
                        {t.settings?.themeNordicDesc ||
                          'Deep obsidian dark palette (#090D0B) with vibrant emerald accents'}
                      </div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-primary shrink-0 ml-2" />
                  </button>
                </div>
              </div>

              {onStartTour && (
                <div className="flex flex-wrap items-center justify-between p-3 rounded bg-obsidian-surface border border-obsidian-border gap-2.5">
                  <div className="min-w-[180px] flex-1 pr-2">
                    <div className="font-semibold text-nordic-text">{t.settings?.tourLabel || 'Interactive Spotlight Tour'}</div>
                    <div className="text-[11px] text-nordic-muted leading-relaxed break-words">{t.settings?.tourDesc || 'Re-run the guided tour to learn how to use LoadModer features'}</div>
                  </div>
                  <button
                    onClick={() => {
                      onStartTour();
                      showNotice(t.settings?.tourStartedNotice || 'Interactive tour started.');
                    }}
                    className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25 text-xs font-semibold transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.settings?.startTourBtn || 'Start Tour'}</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-3 shadow-sm">
            <div className="flex items-center space-x-2.5 border-b border-obsidian-border pb-3">
              <div className="w-8 h-8 rounded bg-obsidian-surface border border-obsidian-border flex items-center justify-center text-nordic-text shrink-0">
                <Bug className="w-4 h-4 text-amber-400" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-xs font-bold text-nordic-text">
                  {t.settings?.bugReportTitle || 'Bug Report & Issues'}
                </h3>
                <p className="text-[11px] text-nordic-muted">
                  {t.settings?.bugReportDesc || 'Encountered a bug or unexpected behavior? Open an issue on GitHub'}
                </p>
              </div>
            </div>

            <div className="p-3 rounded bg-obsidian-surface border border-obsidian-border flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-[180px] flex-1 pr-2 text-xs">
                <span className="font-semibold text-nordic-text block">{t.settings?.issueTrackerTitle || 'GitHub Issue Tracker'}</span>
                <span className="text-[11px] text-nordic-muted leading-relaxed break-words">{t.settings?.issueTrackerDesc || 'Please include crash logs or screenshots if available'}</span>
              </div>
              <button
                onClick={handleOpenGitHubIssues}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded bg-obsidian-card border border-obsidian-border hover:border-amber-500/40 text-xs font-semibold text-nordic-text hover:text-amber-400 transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <span>{t.settings?.openIssuesBtn || 'Open GitHub Issues'}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </section>

          <section data-tour="settings-author-card" className="border border-obsidian-border bg-obsidian-card rounded-lg p-4 space-y-3 shadow-sm">
            <div className="flex items-center space-x-2.5 border-b border-obsidian-border pb-3">
              <div className="w-8 h-8 rounded bg-obsidian-surface border border-obsidian-border flex items-center justify-center text-nordic-text shrink-0">
                <Info className="w-4 h-4 text-emerald-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-xs font-bold text-nordic-text">
                  {t.settings?.aboutTitle || 'About LoadModer & Team'}
                </h3>
                <p className="text-[11px] text-nordic-muted">
                  {t.settings?.aboutDesc || 'Architecture, version, and open-source license information'}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1 border-b border-obsidian-border/50">
                <span className="text-nordic-muted shrink-0">{t.settings?.appLabel || 'Application:'}</span>
                <span className="font-semibold text-nordic-text">LoadModer Desktop</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1 border-b border-obsidian-border/50">
                <span className="text-nordic-muted shrink-0">{t.settings?.versionLabel || 'Release Version:'}</span>
                <span className="font-mono text-emerald-primary font-bold">v{currentVer}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1 border-b border-obsidian-border/50">
                <span className="text-nordic-muted shrink-0">{t.settings?.developerLabel || 'Lead Developer:'}</span>
                <span className="font-semibold text-nordic-text">Hafiz Noval Rianto (Hafast2008)</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1.5 border-b border-obsidian-border/50">
                <span className="text-nordic-muted shrink-0">{t.settings?.teamLabel || 'Team & Contributors:'}</span>
                <span className="font-semibold text-nordic-text min-w-0 break-words">Hafast2008 & LoadModer Community Contributors</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1 border-b border-obsidian-border/50">
                <span className="text-nordic-muted shrink-0">{t.settings?.licenseLabel || 'License:'}</span>
                <span className="font-mono text-nordic-text">GNU GPL v3.0+ (Open Source Copyleft)</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pt-1">
                <span className="text-nordic-muted shrink-0">{t.settings?.repoLabel || 'GitHub Repository:'}</span>
                <button
                  onClick={handleOpenGitHubRepo}
                  className="flex items-center space-x-1 text-emerald-primary hover:underline cursor-pointer shrink-0"
                >
                  <FolderGit2 className="w-3.5 h-3.5 shrink-0" />
                  <span>2Hafast8/LoadModer</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
