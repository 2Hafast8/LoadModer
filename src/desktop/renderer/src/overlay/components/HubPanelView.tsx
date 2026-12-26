import React, { Suspense } from 'react';
import { ArrowUpRight, Lock } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { HubPanelId, PopoutPanelId } from '../layoutEngine.js';
import {
  OVERLAY_HUBS,
  OVERLAY_SUB_MODULES,
  type OverlaySubModuleId,
} from '../moduleRegistry.js';
import {
  getVisibleHubSubModules,
  isFlashbackModeActive,
  resolveSubModuleAvailability,
} from '../compatResolver.js';
import { InactiveModuleCard } from './InactiveModuleCard.js';
import { PanelErrorBoundary } from './PanelErrorBoundary.js';
import type { PowerCompatSettingsValue } from '../../components/PowerCompatSettingsSection.js';
import type {
  CompatCapabilities,
  CompatSettingsConfig,
  LitematicaDefaultMode,
  OverlayRenderMode,
  PerformanceModeConfig,
  PowerProfileId,
  PrivacyGuardConfig,
  RadialWheelConfig,
  SmtcSyncMode,
} from '../../../../overlay/protocol.js';

const RecorderPanel = React.lazy(() =>
  import('./RecorderPanel.js').then((m) => ({ default: m.RecorderPanel }))
);
const FlashbackPanel = React.lazy(() =>
  import('./FlashbackPanel.js').then((m) => ({ default: m.FlashbackPanel }))
);
const ScreenshotGalleryPanel = React.lazy(() =>
  import('./ScreenshotGalleryPanel.js').then((m) => ({ default: m.ScreenshotGalleryPanel }))
);
const PerfAndStreamPanel = React.lazy(() =>
  import('./PerfAndStreamPanel.js').then((m) => ({ default: m.PerfAndStreamPanel }))
);
const StreamChatPanel = React.lazy(() =>
  import('./StreamChatPanel.js').then((m) => ({ default: m.StreamChatPanel }))
);
const ModMenuPanel = React.lazy(() =>
  import('./ModMenuPanel.js').then((m) => ({ default: m.ModMenuPanel }))
);
const ShaderSettingsPanel = React.lazy(() =>
  import('./ShaderSettingsPanel.js').then((m) => ({ default: m.ShaderSettingsPanel }))
);
const ResourcePackPanel = React.lazy(() =>
  import('./ResourcePackPanel.js').then((m) => ({ default: m.ResourcePackPanel }))
);
const LitematicaViewerPanel = React.lazy(() =>
  import('./LitematicaViewerPanel.js').then((m) => ({ default: m.LitematicaViewerPanel }))
);
const KeybindConflictsPanel = React.lazy(() =>
  import('./KeybindConflictsPanel.js').then((m) => ({ default: m.KeybindConflictsPanel }))
);
const SimpleVoiceChatPanel = React.lazy(() =>
  import('./SimpleVoiceChatPanel.js').then((m) => ({ default: m.SimpleVoiceChatPanel }))
);
const MusicPlayerPanel = React.lazy(() =>
  import('./MusicPlayerPanel.js').then((m) => ({ default: m.MusicPlayerPanel }))
);
const ServerInfoPanel = React.lazy(() =>
  import('./ServerInfoPanel.js').then((m) => ({ default: m.ServerInfoPanel }))
);
const ChatHistoryPanel = React.lazy(() =>
  import('./ChatHistoryPanel.js').then((m) => ({ default: m.ChatHistoryPanel }))
);
const WaypointsPanel = React.lazy(() =>
  import('./WaypointsPanel.js').then((m) => ({ default: m.WaypointsPanel }))
);
const LagFinderPanel = React.lazy(() =>
  import('./LagFinderPanel.js').then((m) => ({ default: m.LagFinderPanel }))
);

interface HubPanelViewProps {
  hubId: HubPanelId;
  activeSubTab: OverlaySubModuleId;
  onSelectSubTab: (subId: OverlaySubModuleId) => void;
  onPopout: (popoutId: PopoutPanelId) => void;
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
  osrFpsState: 'stopped' | 'idle' | 'active';
  renderMode?: OverlayRenderMode;
  powerProfile?: PowerProfileId;
  performanceMode: PerformanceModeConfig;
  performanceModeActive: boolean;
  privacyGuard: PrivacyGuardConfig;
  radialWheel: RadialWheelConfig;
  compatCapabilities?: CompatCapabilities | null;
  compatSettings?: CompatSettingsConfig;
  litematicaDefaultMode?: LitematicaDefaultMode;
  world3dLyricsEnabled?: boolean;
  smtcSyncMode?: SmtcSyncMode;
  powerCompatValue?: PowerCompatSettingsValue;
  hardwareReason?: string | null;
  initialPreviewScreenshot?: string | null;
  onClearInitialPreviewScreenshot?: () => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onSelectPowerProfile?: (profile: PowerProfileId) => void;
  onUpdatePowerCompatPatch?: (patch: Record<string, unknown>) => void;
  onUpdatePerformanceMode: (patch: Partial<PerformanceModeConfig>) => void;
  onUpdatePrivacyGuard: (patch: Partial<PrivacyGuardConfig>) => void;
  onUpdateRadialWheel: (next: RadialWheelConfig) => void;
  onOpenExplore?: (suggestedQuery?: string) => void;
  onOpenCompatSettings?: () => void;
}

export const HubPanelView: React.FC<HubPanelViewProps> = ({
  hubId,
  activeSubTab,
  onSelectSubTab,
  onPopout,
  onToast,
  osrFpsState,
  renderMode,
  powerProfile,
  performanceMode,
  performanceModeActive,
  privacyGuard,
  radialWheel,
  compatCapabilities,
  compatSettings,
  litematicaDefaultMode,
  world3dLyricsEnabled = false,
  smtcSyncMode = 'persistent',
  powerCompatValue,
  hardwareReason,
  initialPreviewScreenshot,
  onClearInitialPreviewScreenshot,
  onRecordingStateChange,
  onSelectPowerProfile,
  onUpdatePowerCompatPatch,
  onUpdatePerformanceMode,
  onUpdatePrivacyGuard,
  onUpdateRadialWheel,
  onOpenExplore,
  onOpenCompatSettings,
}) => {
  const { t } = useLanguage();
  const oh = t.overlayHubs;
  const hubDef = OVERLAY_HUBS[hubId];
  const visibleSubModules = getVisibleHubSubModules(hubId, compatCapabilities, compatSettings);
  const effectiveSubList = visibleSubModules.length > 0 ? visibleSubModules : hubDef.subModules;
  const currentSubId = effectiveSubList.includes(activeSubTab)
    ? activeSubTab
    : effectiveSubList[0] ?? hubDef.defaultSubModule;
  const currentSubDef = OVERLAY_SUB_MODULES[currentSubId];
  const currentAvailability = resolveSubModuleAvailability(
    currentSubId,
    compatCapabilities,
    compatSettings
  );
  const flashbackActive = isFlashbackModeActive(compatCapabilities, compatSettings);

  const getSubLabel = (id: OverlaySubModuleId): string => {
    switch (id) {
      case 'recorder': return flashbackActive ? oh.subFlashback : oh.subRecorder;
      case 'screenshots': return oh.subScreenshots;
      case 'mod-menu': return oh.subModMenu;
      case 'shader-settings': return oh.subShaders;
      case 'resource-packs': return oh.subResourcePacks;
      case 'litematica': return oh.subLitematica;
      case 'keybind-conflicts': return oh.subKeybinds;
      case 'music-player': return oh.subMusic;
      case 'simple-voice-chat': return oh.subSimpleVoice;
      case 'server-info': return oh.subServerInfo;
      case 'chat-history': return oh.subChatHistory;
      case 'waypoints': return oh.subWaypoints;
      case 'perf-mode': return oh.subPerfMode;
      case 'stream-chat': return oh.subStreamChat;
      case 'lag-finder': return oh.subLagFinder;
    }
  };

  const renderSubContent = () => {
    if (!currentAvailability.active) {
      return (
        <InactiveModuleCard
          moduleLabel={getSubLabel(currentSubId)}
          availability={currentAvailability}
          onOpenExplore={onOpenExplore}
          onOpenCompatSettings={onOpenCompatSettings}
        />
      );
    }

    switch (currentSubId) {
      case 'recorder':
        return flashbackActive ? (
          <FlashbackPanel onToast={onToast} />
        ) : (
          <RecorderPanel
            onToast={onToast}
            onRecordingStateChange={onRecordingStateChange}
          />
        );
      case 'screenshots':
        return (
          <ScreenshotGalleryPanel
            onToast={onToast}
            initialPreviewFile={initialPreviewScreenshot}
            onClearInitialPreview={onClearInitialPreviewScreenshot}
          />
        );
      case 'mod-menu':
        return <ModMenuPanel onToast={onToast} />;
      case 'shader-settings':
        return <ShaderSettingsPanel onToast={onToast} />;
      case 'resource-packs':
        return <ResourcePackPanel onToast={onToast} />;
      case 'litematica':
        return (
          <LitematicaViewerPanel
            powerProfile={powerProfile}
            defaultMode={litematicaDefaultMode}
            onToast={onToast}
          />
        );
      case 'keybind-conflicts':
        return <KeybindConflictsPanel onToast={onToast} />;
      case 'simple-voice-chat':
        return <SimpleVoiceChatPanel privacyGuard={privacyGuard} onToast={onToast} />;
      case 'music-player':
        return (
          <MusicPlayerPanel
            world3dLyricsEnabled={world3dLyricsEnabled}
            smtcSyncMode={smtcSyncMode}
            onToast={onToast}
          />
        );
      case 'server-info':
        return <ServerInfoPanel privacyGuard={privacyGuard} onToast={onToast} />;
      case 'chat-history':
        return <ChatHistoryPanel privacyGuard={privacyGuard} onToast={onToast} />;
      case 'waypoints':
        return <WaypointsPanel privacyGuard={privacyGuard} onToast={onToast} />;
      case 'lag-finder':
        return <LagFinderPanel privacyGuard={privacyGuard} onToast={onToast} />;
      case 'perf-mode':
        return (
          <PerfAndStreamPanel
            osrFpsState={osrFpsState}
            renderMode={renderMode}
            powerProfile={powerProfile}
            performanceMode={performanceMode}
            performanceModeActive={performanceModeActive}
            privacyGuard={privacyGuard}
            radialWheel={radialWheel}
            powerCompatValue={powerCompatValue}
            hardwareReason={hardwareReason}
            compatCapabilities={compatCapabilities}
            onSelectPowerProfile={onSelectPowerProfile}
            onUpdatePowerCompatPatch={onUpdatePowerCompatPatch}
            onUpdatePerformanceMode={onUpdatePerformanceMode}
            onUpdatePrivacyGuard={onUpdatePrivacyGuard}
            onUpdateRadialWheel={onUpdateRadialWheel}
          />
        );
      case 'stream-chat':
        return (
          <StreamChatPanel
            privacyGuard={privacyGuard}
            onEnableStreamerMode={() => onUpdatePrivacyGuard({ streamerMode: true })}
            onToast={onToast}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden bg-obsidian-bg">
      <div className="px-2.5 py-1.5 border-b border-obsidian-border bg-obsidian-surface/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
          {effectiveSubList.map((subId) => {
            const avail = resolveSubModuleAvailability(subId, compatCapabilities, compatSettings);
            const active = subId === currentSubId;
            return (
              <button
                key={subId}
                type="button"
                onClick={() => onSelectSubTab(subId)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-tint text-emerald-active border border-emerald-primary/45'
                    : avail.active
                    ? 'text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover border border-transparent'
                    : 'text-nordic-muted/65 hover:text-nordic-text hover:bg-obsidian-hover border border-transparent'
                }`}
              >
                {!avail.active && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                <span>{getSubLabel(subId)}</span>
              </button>
            );
          })}
        </div>

        {currentSubDef.popoutPanelId && currentAvailability.active && (
          <button
            type="button"
            onClick={() => onPopout(currentSubDef.popoutPanelId!)}
            title={oh.popoutTooltip}
            className="px-2 py-1 rounded-md bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border hover:border-emerald-primary/45 text-[10px] font-semibold text-emerald-300 flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
          >
            <ArrowUpRight className="w-3 h-3" />
            <span>{oh.popoutBtn}</span>
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        <PanelErrorBoundary resetKey={`${hubId}:${currentSubId}`}>
          <Suspense
            fallback={
              <div className="h-full w-full flex items-center justify-center text-xs text-nordic-muted">
                Loading...
              </div>
            }
          >
            {renderSubContent()}
          </Suspense>
        </PanelErrorBoundary>
      </div>
    </div>
  );
};
