import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Pin, PinOff, Trash2, Tv } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type { HudCornerPosition, PrivacyGuardConfig } from '../../../../overlay/protocol.js';

interface StreamChatMsg {
  id: string;
  platform: 'twitch' | 'youtube';
  author: string;
  color: string;
  badges: string[];
  text: string;
  timestamp: string;
}

interface StreamChatPanelProps {
  privacyGuard: PrivacyGuardConfig;
  onEnableStreamerMode: () => void;
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

export const StreamChatPanel: React.FC<StreamChatPanelProps> = ({
  privacyGuard,
  onEnableStreamerMode,
  onToast,
}) => {
  const { t } = useLanguage();
  const os = t.overlayStream;
  const oh = t.overlayHubs;

  const [twitchInput, setTwitchInput] = useState('');
  const [ytInput, setYtInput] = useState('');
  const [hudPinned, setHudPinned] = useState(false);
  const [hudPosition, setHudPosition] = useState<HudCornerPosition>('bottom-right');
  const [hudCompact, setHudCompact] = useState(true);
  const [hudMaxMessages, setHudMaxMessages] = useState(6);
  const [status, setStatus] = useState({
    twitchConnected: false,
    twitchChannel: '',
    youtubeConnected: false,
    youtubeVideoId: '',
  });
  const [messages, setMessages] = useState<StreamChatMsg[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!privacyGuard.streamerMode) return;
    void window.api.streamChat
      .getState()
      .then((res: any) => {
        if (res?.settings) {
          setTwitchInput(res.settings.twitchChannel || '');
          setYtInput(res.settings.youtubeVideoId || '');
          setHudPinned(Boolean(res.settings.pinned));
          if (res.settings.position) setHudPosition(res.settings.position);
          setHudCompact(res.settings.compact !== false);
          if (typeof res.settings.maxMessages === 'number') {
            setHudMaxMessages(res.settings.maxMessages);
          }
        }
        if (res?.status) setStatus(res.status);
        if (Array.isArray(res?.messages)) setMessages(res.messages);
      })
      .catch(() => {});
    const unsubMsg = window.api.streamChat.onMessage((msg: StreamChatMsg) => {
      setMessages((prev) => [...prev.slice(-149), msg]);
    });
    const unsubSt = window.api.streamChat.onStatusChanged((st: any) => {
      if (st) setStatus(st);
    });
    const unsubSettings = window.api.app.onSettingsChanged((settings: any) => {
      const sc = settings?.streamChat;
      if (!sc) return;
      setHudPinned(Boolean(sc.pinned));
      if (sc.position) setHudPosition(sc.position);
      setHudCompact(sc.compact !== false);
      if (typeof sc.maxMessages === 'number') setHudMaxMessages(sc.maxMessages);
    });
    return () => {
      unsubMsg();
      unsubSt();
      unsubSettings();
    };
  }, [privacyGuard.streamerMode]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  if (!privacyGuard.streamerMode) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
        <div className="w-11 h-11 rounded-2xl bg-purple-500/15 border border-purple-500/35 flex items-center justify-center text-purple-300">
          <Tv className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-xs">
          <h3 className="text-xs font-bold text-nordic-text">{oh.streamerGateTitle}</h3>
          <p className="text-[11px] text-nordic-muted leading-relaxed">{oh.streamerGateDesc}</p>
        </div>
        <button
          type="button"
          onClick={onEnableStreamerMode}
          className="px-3.5 py-1.5 rounded-lg bg-emerald-primary hover:bg-emerald-active text-black font-bold text-xs cursor-pointer"
        >
          {oh.enableStreamerBtn}
        </button>
      </div>
    );
  }

  const updateHudSettings = async (patch: {
    pinned?: boolean;
    position?: HudCornerPosition;
    compact?: boolean;
    maxMessages?: number;
  }) => {
    if (typeof patch.pinned === 'boolean') setHudPinned(patch.pinned);
    if (patch.position) setHudPosition(patch.position);
    if (typeof patch.compact === 'boolean') setHudCompact(patch.compact);
    if (typeof patch.maxMessages === 'number') setHudMaxMessages(patch.maxMessages);

    try {
      const res = await window.api.streamChat.updateSettings(patch);
      if (res?.settings) {
        setHudPinned(Boolean(res.settings.pinned));
        setHudPosition(res.settings.position);
        setHudCompact(res.settings.compact !== false);
        setHudMaxMessages(res.settings.maxMessages);
      }
      if (typeof patch.pinned === 'boolean') {
        onToast('ok', patch.pinned ? os.hudPinnedToast : os.hudUnpinnedToast);
      }
    } catch {}
  };

  const handleClearMessages = async () => {
    setMessages([]);
    await window.api.streamChat.clearMessages().catch(() => {});
  };

  const handleTwitchToggle = async () => {
    try {
      if (status.twitchConnected) {
        const r = await window.api.streamChat.disconnectTwitch();
        if (r.status) setStatus(r.status);
      } else {
        const r = await window.api.streamChat.connectTwitch(twitchInput);
        if (r.status) setStatus(r.status);
        if (!r.success) onToast('err', r.error || 'Twitch connect failed');
      }
    } catch (err: any) {
      onToast('err', err?.message || 'Twitch connect failed');
    }
  };

  const handleYtToggle = async () => {
    try {
      if (status.youtubeConnected) {
        const r = await window.api.streamChat.disconnectYouTube();
        if (r.status) setStatus(r.status);
      } else {
        const r = await window.api.streamChat.connectYouTube(ytInput);
        if (r.status) setStatus(r.status);
        if (!r.success) onToast('err', r.error || 'YouTube connect failed');
      }
    } catch (err: any) {
      onToast('err', err?.message || 'YouTube connect failed');
    }
  };

  const censorActive = privacyGuard.enabled && privacyGuard.censorChatAndPlayers;
  const cornerOptions: Array<{ id: HudCornerPosition; label: string }> = [
    { id: 'top-left', label: os.posTopLeft },
    { id: 'top-right', label: os.posTopRight },
    { id: 'bottom-left', label: os.posBottomLeft },
    { id: 'bottom-right', label: os.posBottomRight },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden text-xs">
      <div className="p-3 border-b border-obsidian-border bg-obsidian-surface/75 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-nordic-text">
            <MessageSquare className="w-3.5 h-3.5 text-purple-400" />
            <span>{os.title}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void updateHudSettings({ pinned: !hudPinned })}
              className={`px-2 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                hudPinned
                  ? 'bg-emerald-tint border-emerald-primary/45 text-emerald-300'
                  : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
              }`}
            >
              {hudPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
              <span>{hudPinned ? os.unpinCornerBtn : os.pinCornerBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleClearMessages()}
              className="p-1 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted hover:text-nordic-text cursor-pointer"
              title={os.clearBtn}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="p-2 rounded-lg bg-obsidian-bg/65 border border-obsidian-border/80 flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-nordic-muted font-semibold mr-1">{os.hudPosLabel}:</span>
            {cornerOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => void updateHudSettings({ position: opt.id })}
                className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                  hudPosition === opt.id
                    ? 'bg-purple-500/20 border-purple-400/55 text-purple-200 font-semibold'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-nordic-muted font-semibold">{os.hudLinesLabel}:</span>
            {[4, 6, 8].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => void updateHudSettings({ maxMessages: n })}
                className={`px-1.5 py-0.5 rounded font-mono border cursor-pointer ${
                  hudMaxMessages === n
                    ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300 font-semibold'
                    : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
                }`}
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void updateHudSettings({ compact: !hudCompact })}
              className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                hudCompact
                  ? 'bg-emerald-tint border-emerald-primary/50 text-emerald-300 font-semibold'
                  : 'bg-obsidian-card border-obsidian-border text-nordic-muted hover:text-nordic-text'
              }`}
            >
              {os.hudCompactLabel}
            </button>
          </div>

          <div className="w-full text-[10px] text-nordic-muted">{os.hudPinHint}</div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={twitchInput}
              onChange={(e) => setTwitchInput(e.target.value)}
              placeholder={`${os.twitchLabel}: ${os.twitchPlaceholder}`}
              className="flex-1 min-w-0 px-2 py-1 rounded bg-obsidian-card border border-obsidian-border text-[11px] text-nordic-text placeholder-nordic-muted focus:outline-none focus:border-purple-400"
            />
            <button
              type="button"
              onClick={() => void handleTwitchToggle()}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer shrink-0 ${
                status.twitchConnected
                  ? 'bg-purple-500/25 border border-purple-500/50 text-purple-200'
                  : 'bg-obsidian-card border border-obsidian-border text-nordic-text hover:border-purple-400'
              }`}
            >
              {status.twitchConnected ? os.disconnectBtn : os.connectBtn}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={ytInput}
              onChange={(e) => setYtInput(e.target.value)}
              placeholder={os.ytPlaceholder}
              className="flex-1 min-w-0 px-2 py-1 rounded bg-obsidian-card border border-obsidian-border text-[11px] text-nordic-text placeholder-nordic-muted focus:outline-none focus:border-red-400"
            />
            <button
              type="button"
              onClick={() => void handleYtToggle()}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer shrink-0 ${
                status.youtubeConnected
                  ? 'bg-red-500/25 border border-red-500/50 text-red-200'
                  : 'bg-obsidian-card border border-obsidian-border text-nordic-text hover:border-red-400'
              }`}
            >
              {status.youtubeConnected ? os.disconnectBtn : os.connectBtn}
            </button>
          </div>
        </div>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto p-3 space-y-1.5 font-sans">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center text-[11px] text-nordic-muted px-4">
            {os.emptyChat}
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="px-2.5 py-1.5 rounded-lg bg-obsidian-surface/65 border border-obsidian-border/60 text-[11px] leading-snug break-words"
            >
              <span
                className={`inline-block text-[9px] font-mono font-bold px-1 py-0.2 rounded mr-1.5 ${
                  m.platform === 'twitch'
                    ? 'bg-purple-500/25 text-purple-300'
                    : 'bg-red-500/25 text-red-300'
                }`}
              >
                {m.platform === 'twitch' ? 'TW' : 'YT'}
              </span>
              <span className="font-bold mr-1.5" style={{ color: m.color }}>
                {censorActive ? 'Viewer' : m.author}:
              </span>
              <span className="text-nordic-text">{censorActive ? '••••••••' : m.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
