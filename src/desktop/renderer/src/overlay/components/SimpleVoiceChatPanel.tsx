import React, { useCallback, useEffect, useState } from 'react';
import {
  Headphones,
  LogOut,
  Mic,
  MicOff,
  Pin,
  PinOff,
  RefreshCw,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import { RealtimeSlider } from './RealtimeSlider.js';
import type {
  HudCornerPosition,
  PrivacyGuardConfig,
  SimpleVoiceChatState,
  VoiceHudConfig,
} from '../../../../overlay/protocol.js';

interface SimpleVoiceChatPanelProps {
  privacyGuard: PrivacyGuardConfig;
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

const DEFAULT_SVC: SimpleVoiceChatState = {
  installed: false,
  connected: false,
  muted: false,
  deafened: false,
  speakingSelf: false,
  masterVolume: 1.0,
  group: null,
  speakers: [],
  players: [],
  updatedAt: '',
};

const DEFAULT_VOICE_HUD: VoiceHudConfig = {
  pinned: false,
  position: 'bottom-left',
  compact: true,
  showGroup: true,
  showSpeakers: true,
};

export const SimpleVoiceChatPanel: React.FC<SimpleVoiceChatPanelProps> = ({
  privacyGuard,
  onToast,
}) => {
  const { t } = useLanguage();
  const s = t.overlaySocialHub;
  const [mcConnected, setMcConnected] = useState(false);
  const [svc, setSvc] = useState<SimpleVoiceChatState>(DEFAULT_SVC);
  const [voiceHud, setVoiceHud] = useState<VoiceHudConfig>(DEFAULT_VOICE_HUD);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const maskName = useCallback(
    (raw: string) => {
      if (privacyGuard.enabled && privacyGuard.censorChatAndPlayers) {
        return t.overlayPerf.hiddenValue;
      }
      return raw;
    },
    [privacyGuard.censorChatAndPlayers, privacyGuard.enabled, t.overlayPerf.hiddenValue],
  );

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.api.socialHub.getSvcState();
      if (res?.success) {
        setMcConnected(Boolean(res.connected));
        if (res.state) setSvc(res.state);
        if (res.voiceHud) setVoiceHud(res.voiceHud);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
    const unsub = window.api.socialHub.onSvcStateChanged((nextState: SimpleVoiceChatState) => {
      if (nextState) {
        setMcConnected(true);
        setSvc(nextState);
      }
    });
    return () => {
      unsub();
    };
  }, [loadState]);

  const runAction = async (payload: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await window.api.socialHub.svcAction(payload);
      if (res?.state) setSvc(res.state);
      if (!res?.success && res?.error) {
        onToast('err', res.error);
      }
    } catch (err: any) {
      onToast('err', err?.message || s.svcActionFailed);
    } finally {
      setBusy(false);
    }
  };

  const updateHud = async (patch: Partial<VoiceHudConfig>) => {
    const optimistic = { ...voiceHud, ...patch };
    setVoiceHud(optimistic);
    try {
      const res = await window.api.socialHub.setVoiceHudConfig(patch);
      if (res?.voiceHud) setVoiceHud(res.voiceHud);
      if (patch.pinned !== undefined) {
        onToast('ok', patch.pinned ? s.svcHudPinnedToast : s.svcHudUnpinnedToast);
      }
    } catch {}
  };

  return (
    <div className="h-full overflow-y-auto p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Headphones className="w-4 h-4 text-emerald-400" />
          <h2 className="text-xs font-bold text-nordic-text">{s.svcTitle}</h2>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
              !mcConnected
                ? 'bg-obsidian-card border-obsidian-border text-nordic-muted'
                : svc.installed && svc.connected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : svc.installed
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-muted'
            }`}
          >
            {!mcConnected
              ? s.mcDisconnectedBadge
              : svc.installed && svc.connected
              ? s.svcConnectedBadge
              : svc.installed
              ? s.svcInstalledStandbyBadge
              : s.svcNotInstalledBadge}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void loadState()}
          disabled={loading}
          className="px-2 py-1 rounded-md bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[11px] text-nordic-muted hover:text-nordic-text flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>{t.overlayGameHub.refreshBtn}</span>
        </button>
      </div>

      {!svc.installed ? (
        <div className="p-4 rounded-xl bg-obsidian-surface/70 border border-obsidian-border text-center space-y-2">
          <MicOff className="w-6 h-6 text-nordic-muted mx-auto" />
          <div className="text-xs font-semibold text-nordic-text">{s.svcNotInstalledTitle}</div>
          <p className="text-[11px] text-nordic-muted max-w-md mx-auto leading-relaxed">
            {s.svcNotInstalledDesc}
          </p>
        </div>
      ) : (
        <>
          <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction({ action: 'toggle-mute' })}
                className={`py-2 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  svc.muted
                    ? 'bg-red-500/20 border-red-500/45 text-red-300 hover:bg-red-500/30'
                    : svc.speakingSelf
                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-text hover:bg-obsidian-hover'
                }`}
              >
                {svc.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-emerald-400" />}
                <span>{svc.muted ? s.svcUnmuteBtn : s.svcMuteBtn}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction({ action: 'toggle-deafen' })}
                className={`py-2 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  svc.deafened
                    ? 'bg-red-500/20 border-red-500/45 text-red-300 hover:bg-red-500/30'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-text hover:bg-obsidian-hover'
                }`}
              >
                {svc.deafened ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
                <span>{svc.deafened ? s.svcUndeafenBtn : s.svcDeafenBtn}</span>
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-nordic-muted">{s.svcMasterVolumeLabel}</span>
                <span className="font-mono text-emerald-300">{Math.round((svc.masterVolume ?? 1) * 100)}%</span>
              </div>
              <RealtimeSlider
                min={0}
                max={200}
                step={5}
                value={Math.round((svc.masterVolume ?? 1) * 100)}
                onChange={(pct) => {
                  setSvc((prev) => ({ ...prev, masterVolume: pct / 100 }));
                }}
                onCommit={(pct) => {
                  void runAction({ action: 'set-master-volume', volume: pct / 100 });
                }}
                ariaLabel={s.svcMasterVolumeLabel}
                className="w-full"
              />
            </div>

            <div className="pt-2 border-t border-obsidian-border flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] text-nordic-muted">{s.svcGroupLabel}</div>
                  <div className="text-xs font-semibold text-nordic-text truncate">
                    {svc.group ? maskName(svc.group.name) : s.svcNoGroup}
                  </div>
                </div>
              </div>
              {svc.group && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction({ action: 'leave-group' })}
                  className="px-2.5 py-1 rounded-md bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-[11px] font-semibold text-red-300 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3 h-3" />
                  <span>{s.svcLeaveGroupBtn}</span>
                </button>
              )}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-nordic-text">{s.svcSpeakersTitle}</span>
              <span className="text-[10px] font-mono text-nordic-muted">
                {svc.speakers.length} {s.svcTalkingUnit} • {svc.players.length} {s.svcPlayersUnit}
              </span>
            </div>

            {svc.players.length === 0 ? (
              <p className="text-[11px] text-nordic-muted">{s.svcNoPlayers}</p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {svc.players.map((pl) => (
                  <div
                    key={pl.uuid}
                    className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                      pl.talking
                        ? 'bg-emerald-500/15 border-emerald-500/45'
                        : 'bg-obsidian-bg/60 border-obsidian-border'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          pl.talking
                            ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                            : pl.disabled || pl.disconnected
                            ? 'bg-red-400/70'
                            : 'bg-nordic-muted/50'
                        }`}
                      />
                      <span className="text-xs font-medium text-nordic-text truncate">
                        {maskName(pl.name)}
                      </span>
                      {pl.whispering && (
                        <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-sky-500/20 text-sky-300">
                          Whisper
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <RealtimeSlider
                        min={0}
                        max={200}
                        step={5}
                        value={Math.round((pl.volume ?? 1) * 100)}
                        onChange={(pct) => {
                          setSvc((prev) => ({
                            ...prev,
                            players: prev.players.map((item) =>
                              item.uuid === pl.uuid ? { ...item, volume: pct / 100 } : item,
                            ),
                          }));
                        }}
                        onCommit={(pct) => {
                          void runAction({
                            action: 'set-player-volume',
                            playerUuid: pl.uuid,
                            volume: pct / 100,
                          });
                        }}
                        className="w-24"
                        title={s.svcPlayerVolTooltip}
                        ariaLabel={pl.name}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-nordic-text">{s.svcHudTitle}</div>
            <p className="text-[10px] text-nordic-muted">{s.svcHudDesc}</p>
          </div>
          <button
            type="button"
            onClick={() => void updateHud({ pinned: !voiceHud.pinned })}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0 ${
              voiceHud.pinned
                ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                : 'bg-obsidian-card border-obsidian-border text-nordic-text hover:bg-obsidian-hover'
            }`}
          >
            {voiceHud.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            <span>{voiceHud.pinned ? s.svcUnpinHudBtn : s.svcPinHudBtn}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[10px] text-nordic-muted">{t.overlayStream.hudPosLabel}:</span>
          {(['top-left', 'top-right', 'bottom-left', 'bottom-right'] as HudCornerPosition[]).map((pos) => (
            <button
              key={pos}
              type="button"
              onClick={() => void updateHud({ position: pos })}
              className={`px-2 py-0.5 rounded text-[10px] font-medium border cursor-pointer ${
                voiceHud.position === pos
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                  : 'bg-obsidian-bg border-obsidian-border text-nordic-muted hover:text-nordic-text'
              }`}
            >
              {pos === 'top-left'
                ? t.overlayStream.posTopLeft
                : pos === 'top-right'
                ? t.overlayStream.posTopRight
                : pos === 'bottom-left'
                ? t.overlayStream.posBottomLeft
                : t.overlayStream.posBottomRight}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
