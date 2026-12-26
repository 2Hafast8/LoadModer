import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Copy,
  Globe,
  RefreshCw,
  Search,
  Server,
  Shield,
  Users,
  Wifi,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext.js';
import type {
  PrivacyGuardConfig,
  ServerInfoSnapshot,
} from '../../../../overlay/protocol.js';

interface ServerInfoPanelProps {
  privacyGuard: PrivacyGuardConfig;
  onToast: (tone: 'ok' | 'warn' | 'err', text: string) => void;
}

export const ServerInfoPanel: React.FC<ServerInfoPanelProps> = ({
  privacyGuard,
  onToast,
}) => {
  const { t } = useLanguage();
  const w = t.overlayWorldHub;
  const [info, setInfo] = useState<ServerInfoSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerQuery, setPlayerQuery] = useState('');

  const loadServerInfo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.api.worldHub.getServerInfo();
      setConnected(Boolean(res?.connected));
      if (res?.success && res.info) {
        setInfo(res.info);
      } else {
        setInfo(null);
        setError(res?.error || null);
      }
    } catch (err: any) {
      setError(err?.message || w.serverLoadFailed);
    } finally {
      setLoading(false);
    }
  }, [w.serverLoadFailed]);

  useEffect(() => {
    void loadServerInfo();
  }, [loadServerInfo]);

  const censorIp = privacyGuard.enabled && privacyGuard.censorServerIp;
  const censorWorld = privacyGuard.enabled && privacyGuard.censorWorldName;
  const censorPlayers = privacyGuard.enabled && privacyGuard.censorChatAndPlayers;

  const filteredPlayers = useMemo(() => {
    const list = info?.players || [];
    const q = playerQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((p) => p.name.toLowerCase().includes(q));
  }, [info?.players, playerQuery]);

  const tpsColor = (tps: number) =>
    tps >= 19 ? 'text-emerald-300' : tps >= 16 ? 'text-amber-300' : 'text-red-300';

  const pingColor = (ping: number) =>
    ping < 0 ? 'text-nordic-muted' : ping <= 80 ? 'text-emerald-300' : ping <= 160 ? 'text-amber-300' : 'text-red-300';

  const handleCopyIp = () => {
    if (!info?.ip || censorIp) return;
    void navigator.clipboard
      ?.writeText(info.ip)
      .then(() => {
        onToast('ok', w.serverIpCopied);
      })
      .catch(() => {});
  };

  return (
    <div className="h-full flex flex-col overflow-hidden p-3.5 gap-2.5">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-emerald-400" />
          <h2 className="text-xs font-bold text-nordic-text">{w.serverTitle}</h2>
          {info?.inWorld && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
              {info.isSingleplayer ? w.serverSingleplayerBadge : w.serverMultiplayerBadge}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void loadServerInfo()}
          disabled={loading}
          className="px-2.5 py-1 rounded-md bg-obsidian-card hover:bg-obsidian-hover border border-obsidian-border text-[11px] text-nordic-muted hover:text-nordic-text flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>{t.overlayGameHub.refreshBtn}</span>
        </button>
      </div>

      {!connected ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2">
          <Globe className="w-7 h-7 text-nordic-muted" />
          <div className="text-xs font-semibold text-nordic-text">{w.notConnectedTitle}</div>
          <p className="text-[11px] text-nordic-muted max-w-xs">{error || w.notConnectedDesc}</p>
        </div>
      ) : !info || !info.inWorld ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2">
          <Server className="w-7 h-7 text-nordic-muted" />
          <div className="text-xs font-semibold text-nordic-text">{w.serverNotInWorldTitle}</div>
          <p className="text-[11px] text-nordic-muted max-w-xs">{w.serverNotInWorldDesc}</p>
        </div>
      ) : (
        <>
          <div className="p-3 rounded-xl bg-obsidian-surface/80 border border-obsidian-border space-y-2.5 shrink-0">
            <div className="flex items-start gap-3">
              {info.iconBase64 ? (
                <img
                  src={`data:image/png;base64,${info.iconBase64}`}
                  alt="Server icon"
                  className="w-11 h-11 rounded-lg border border-obsidian-border object-cover shrink-0 bg-obsidian-bg"
                />
              ) : (
                <div className="w-11 h-11 rounded-lg border border-obsidian-border bg-obsidian-card flex items-center justify-center text-emerald-400 shrink-0">
                  <Server className="w-5 h-5" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-xs font-bold text-nordic-text truncate">
                  {info.isSingleplayer && censorWorld ? '[HIDDEN WORLD]' : info.name || w.serverUnknownName}
                </div>

                {!info.isSingleplayer && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-mono text-emerald-300 truncate">
                      {censorIp ? '•••.•••.•••.•••' : info.ip}
                    </span>
                    {!censorIp && info.ip && (
                      <button
                        type="button"
                        onClick={handleCopyIp}
                        className="p-0.5 rounded hover:bg-obsidian-hover text-nordic-muted hover:text-nordic-text cursor-pointer"
                        title={w.copyBtn}
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                    {censorIp && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
                        <Shield className="w-2.5 h-2.5" />
                        <span>Privacy</span>
                      </span>
                    )}
                  </div>
                )}

                {info.motd && (
                  <p className="text-[10px] text-nordic-muted line-clamp-2 leading-snug">
                    {censorIp ? '••••••••••••••••••••' : info.motd}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-obsidian-border/60">
              <div className="px-2 py-1.5 rounded-lg bg-obsidian-bg/60 border border-obsidian-border">
                <div className="text-[9px] text-nordic-muted uppercase">{w.serverBrandLabel}</div>
                <div className="text-[11px] font-mono font-semibold text-nordic-text truncate">
                  {info.serverBrand || 'Vanilla'}
                </div>
              </div>
              <div className="px-2 py-1.5 rounded-lg bg-obsidian-bg/60 border border-obsidian-border">
                <div className="text-[9px] text-nordic-muted uppercase">{w.serverVersionLabel}</div>
                <div className="text-[11px] font-mono font-semibold text-nordic-text truncate">
                  {info.version || '-'}
                </div>
              </div>
              <div className="px-2 py-1.5 rounded-lg bg-obsidian-bg/60 border border-obsidian-border">
                <div className="text-[9px] text-nordic-muted uppercase flex items-center gap-1">
                  <Wifi className="w-2.5 h-2.5" />
                  <span>{w.serverPingLabel}</span>
                </div>
                <div className={`text-[11px] font-mono font-bold ${pingColor(info.pingMs)}`}>
                  {info.pingMs >= 0 ? `${info.pingMs} ms` : 'Local'}
                </div>
              </div>
              <div className="px-2 py-1.5 rounded-lg bg-obsidian-bg/60 border border-obsidian-border">
                <div className="text-[9px] text-nordic-muted uppercase flex items-center gap-1">
                  <Activity className="w-2.5 h-2.5" />
                  <span>{w.serverTpsLabel}</span>
                </div>
                <div className={`text-[11px] font-mono font-bold ${tpsColor(info.estimatedTps)}`}>
                  {info.estimatedTps.toFixed(1)} TPS
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-0 rounded-xl bg-obsidian-surface/75 border border-obsidian-border flex flex-col overflow-hidden">
            <div className="px-3 py-2 border-b border-obsidian-border flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-[11px] font-bold text-nordic-text">
                  {w.serverOnlinePlayersTitle} ({info.players.length})
                </span>
              </div>
              <div className="relative w-44">
                <Search className="w-3 h-3 text-nordic-muted absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={playerQuery}
                  onChange={(e) => setPlayerQuery(e.target.value)}
                  placeholder={w.serverSearchPlayersPlaceholder}
                  className="w-full pl-6 pr-2 py-0.5 rounded bg-obsidian-bg border border-obsidian-border text-[10px] text-nordic-text focus:outline-none focus:border-emerald-primary"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredPlayers.length === 0 ? (
                <p className="text-[11px] text-nordic-muted text-center py-6">{w.serverNoPlayersMatch}</p>
              ) : (
                filteredPlayers.map((pl, idx) => (
                  <div
                    key={`${pl.uuid || pl.name}-${idx}`}
                    className="px-2.5 py-1.5 rounded-lg bg-obsidian-bg/60 border border-obsidian-border flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                      <span className="text-[11px] font-medium text-nordic-text truncate">
                        {censorPlayers ? `Player #${idx + 1}` : pl.name}
                      </span>
                      {pl.gameMode && (
                        <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-obsidian-card border border-obsidian-border text-nordic-muted">
                          {pl.gameMode}
                        </span>
                      )}
                    </div>
                    <span className={`text-[10px] font-mono font-semibold shrink-0 ${pingColor(pl.pingMs)}`}>
                      {pl.pingMs >= 0 ? `${pl.pingMs} ms` : '-'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
