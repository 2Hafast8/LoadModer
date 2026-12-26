import { EventEmitter } from "node:events";
import tls from "node:tls";
import crypto from "node:crypto";

const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_FRAME_BYTES = 1024 * 1024;
const MAX_YT_SEEN_IDS = 2000;

export interface StreamChatMessage {
  id: string;
  platform: "twitch" | "youtube";
  author: string;
  color: string;
  badges: string[];
  text: string;
  timestamp: string;
}

export interface StreamChatStatus {
  twitchConnected: boolean;
  twitchChannel: string;
  youtubeConnected: boolean;
  youtubeVideoId: string;
  lastError?: string;
}

/**
 * Extracts a YouTube 11-character video ID from a full URL or raw ID string.
 */
export function extractYoutubeVideoId(input: string): string | null {
  const trimmed = (input || "").trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const v = parsed.searchParams.get("v");
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const match = parsed.pathname.match(/\/(?:live|embed|shorts)\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];
    if (parsed.hostname.includes("youtu.be")) {
      const seg = parsed.pathname.replace(/^\//, "").slice(0, 11);
      if (/^[a-zA-Z0-9_-]{11}$/.test(seg)) return seg;
    }
  } catch {}
  return null;
}

/**
 * Parses an IRCv3 PRIVMSG line from Twitch IRC into a normalized StreamChatMessage.
 */
export function parseTwitchIrcLine(rawLine: string): StreamChatMessage | null {
  const line = rawLine.trim();
  if (!line || !line.includes(" PRIVMSG ")) return null;

  const tags: Record<string, string> = {};
  let rest = line;
  if (rest.startsWith("@")) {
    const spaceIdx = rest.indexOf(" ");
    if (spaceIdx === -1) return null;
    const tagStr = rest.slice(1, spaceIdx);
    for (const part of tagStr.split(";")) {
      const eq = part.indexOf("=");
      if (eq > 0) {
        tags[part.slice(0, eq)] = part.slice(eq + 1);
      }
    }
    rest = rest.slice(spaceIdx + 1);
  }

  const privIdx = rest.indexOf(" PRIVMSG ");
  if (privIdx === -1) return null;
  const prefix = rest.slice(0, privIdx);
  const afterPriv = rest.slice(privIdx + " PRIVMSG ".length);
  const msgIdx = afterPriv.indexOf(" :");
  if (msgIdx === -1) return null;

  const text = afterPriv.slice(msgIdx + 2).trim();
  if (!text) return null;

  const fallbackNick = prefix.startsWith(":")
    ? prefix.slice(1).split("!")[0]
    : "viewer";
  const author = tags["display-name"] || fallbackNick;
  const color = /^#[0-9a-fA-F]{6}$/.test(tags["color"] || "") ? tags["color"] : "#34D399";
  const badges = (tags["badges"] || "")
    .split(",")
    .map((b) => b.split("/")[0]?.trim())
    .filter(Boolean);

  return {
    id: tags["id"] || crypto.randomUUID(),
    platform: "twitch",
    author,
    color,
    badges,
    text,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Lazy-started read-only Stream Chat reader (0 connections when Streamer Mode is OFF).
 * Supports public Twitch IRC over TLS WebSocket and YouTube Live Chat continuation polling.
 */
export class StreamChatService extends EventEmitter {
  private twitchSocket: tls.TLSSocket | null = null;
  private twitchHandshakeDone = false;
  private twitchRxBuf: Buffer = Buffer.alloc(0);
  private ytTimer: ReturnType<typeof setTimeout> | null = null;
  private ytContinuation: string | null = null;
  private ytApiKey: string | null = null;
  private ytSeenIds = new Set<string>();
  private ytEpoch = 0;
  private ytAbortController: AbortController | null = null;

  private status: StreamChatStatus = {
    twitchConnected: false,
    twitchChannel: "",
    youtubeConnected: false,
    youtubeVideoId: "",
  };
  private recentMessages: StreamChatMessage[] = [];

  getStatus(): StreamChatStatus {
    return { ...this.status };
  }

  getMessages(): StreamChatMessage[] {
    return [...this.recentMessages];
  }

  clearMessages(): void {
    this.recentMessages = [];
  }

  async connectTwitch(channelInput: string): Promise<StreamChatStatus> {
    this.disconnectTwitch();
    const channel = channelInput.trim().toLowerCase().replace(/^#/, "");
    if (!channel) {
      throw new Error("Twitch channel name is required");
    }
    this.status.twitchChannel = channel;
    this.status.lastError = undefined;

    await new Promise<void>((resolve, reject) => {
      const key = crypto.randomBytes(16).toString("base64");
      const expectedAccept = crypto
        .createHash("sha1")
        .update(key + WS_MAGIC_GUID)
        .digest("base64");
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnectTwitch("Timed out connecting to Twitch IRC");
          reject(new Error("Timed out connecting to Twitch IRC"));
        }
      }, 6000);

      const sock = tls.connect({
        host: "irc-ws.chat.twitch.tv",
        port: 443,
        servername: "irc-ws.chat.twitch.tv",
      });
      this.twitchSocket = sock;
      this.twitchHandshakeDone = false;
      this.twitchRxBuf = Buffer.alloc(0);

      sock.on("secureConnect", () => {
        if (this.twitchSocket !== sock) return;
        const upgradeReq = [
          "GET / HTTP/1.1",
          "Host: irc-ws.chat.twitch.tv",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${key}`,
          "Sec-WebSocket-Version: 13",
          "",
          "",
        ].join("\r\n");
        sock.write(upgradeReq);
      });

      sock.on("data", (chunk: Buffer) => {
        if (this.twitchSocket !== sock) return;
        this.twitchRxBuf =
          this.twitchRxBuf.length === 0 ? chunk : Buffer.concat([this.twitchRxBuf, chunk]);

        if (!this.twitchHandshakeDone) {
          const endIdx = this.twitchRxBuf.indexOf("\r\n\r\n");
          if (endIdx === -1) return;
          const headerText = this.twitchRxBuf.subarray(0, endIdx).toString("utf8");
          this.twitchRxBuf = this.twitchRxBuf.subarray(endIdx + 4);
          if (!headerText.includes(expectedAccept)) {
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              this.disconnectTwitch("Twitch WebSocket handshake failed");
              reject(new Error("Twitch WebSocket handshake failed"));
            }
            return;
          }
          this.twitchHandshakeDone = true;
          this.status.twitchConnected = true;
          const anonNick = `justinfan${Math.floor(10000 + Math.random() * 89999)}`;
          this.sendTwitchText("CAP REQ :twitch.tv/tags");
          this.sendTwitchText("PASS SCHMOOPIIE");
          this.sendTwitchText(`NICK ${anonNick}`);
          this.sendTwitchText(`JOIN #${channel}`);
          this.emitStatus();
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            resolve();
          }
        }

        this.consumeTwitchFrames();
      });

      sock.on("close", () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error("Twitch IRC connection closed"));
        }
        if (this.twitchSocket === sock) {
          this.disconnectTwitch();
        }
      });

      sock.on("error", (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          if (this.twitchSocket === sock) {
            this.disconnectTwitch(err.message);
          }
          reject(err);
        } else if (this.twitchSocket === sock) {
          this.disconnectTwitch(err.message);
        }
      });
    });

    return this.getStatus();
  }

  disconnectTwitch(errMsg?: string): void {
    if (this.twitchSocket) {
      try {
        this.twitchSocket.destroy();
      } catch {}
      this.twitchSocket = null;
    }
    this.twitchHandshakeDone = false;
    this.twitchRxBuf = Buffer.alloc(0);
    const changed = this.status.twitchConnected || Boolean(errMsg);
    this.status.twitchConnected = false;
    if (errMsg) this.status.lastError = errMsg;
    if (changed) this.emitStatus();
  }

  async connectYouTube(urlOrVideoId: string): Promise<StreamChatStatus> {
    this.disconnectYouTube();
    const videoId = extractYoutubeVideoId(urlOrVideoId);
    if (!videoId) {
      throw new Error("Invalid YouTube Live URL or 11-character Video ID");
    }

    const epoch = ++this.ytEpoch;
    const controller = new AbortController();
    this.ytAbortController = controller;
    this.status.youtubeVideoId = videoId;
    this.status.lastError = undefined;

    const reqTimer = setTimeout(() => controller.abort(), 8000);
    let watchResp: Response;
    try {
      watchResp = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(reqTimer);
    }
    if (epoch !== this.ytEpoch) {
      return this.getStatus();
    }
    if (!watchResp.ok) {
      throw new Error(`YouTube watch page returned HTTP ${watchResp.status}`);
    }
    const html = await watchResp.text();
    if (epoch !== this.ytEpoch) {
      return this.getStatus();
    }
    const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    const contMatch = html.match(/"continuations":\[\{"reloadContinuationData":\{"continuation":"([^"]+)"/);

    if (!apiKeyMatch || !contMatch) {
      throw new Error("Live chat continuation not found (stream may be offline or chat disabled)");
    }

    this.ytApiKey = apiKeyMatch[1];
    this.ytContinuation = contMatch[1];
    this.ytSeenIds.clear();
    this.status.youtubeConnected = true;
    this.emitStatus();
    this.scheduleYouTubePoll(200, epoch);
    return this.getStatus();
  }

  disconnectYouTube(errMsg?: string): void {
    this.ytEpoch++;
    if (this.ytAbortController) {
      try {
        this.ytAbortController.abort();
      } catch {}
      this.ytAbortController = null;
    }
    if (this.ytTimer) {
      clearTimeout(this.ytTimer);
      this.ytTimer = null;
    }
    this.ytContinuation = null;
    this.ytApiKey = null;
    this.ytSeenIds.clear();
    const changed = this.status.youtubeConnected || Boolean(errMsg);
    this.status.youtubeConnected = false;
    if (errMsg) this.status.lastError = errMsg;
    if (changed) this.emitStatus();
  }

  stopAll(): void {
    this.disconnectTwitch();
    this.disconnectYouTube();
  }

  private scheduleYouTubePoll(delayMs: number, epoch: number): void {
    if (epoch !== this.ytEpoch || !this.status.youtubeConnected || !this.ytContinuation || !this.ytApiKey) return;
    if (this.ytTimer) clearTimeout(this.ytTimer);
    this.ytTimer = setTimeout(() => {
      this.ytTimer = null;
      void this.pollYouTubeOnce(epoch);
    }, delayMs);
  }

  private async pollYouTubeOnce(epoch: number): Promise<void> {
    if (epoch !== this.ytEpoch || !this.status.youtubeConnected || !this.ytContinuation || !this.ytApiKey) return;
    const controller = new AbortController();
    this.ytAbortController = controller;
    const reqTimer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(
        `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(this.ytApiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00" } },
            continuation: this.ytContinuation,
          }),
          signal: controller.signal,
        }
      );
      if (epoch !== this.ytEpoch) return;
      if (!resp.ok) {
        this.scheduleYouTubePoll(4000, epoch);
        return;
      }
      const json = (await resp.json()) as any;
      if (epoch !== this.ytEpoch) return;
      const liveChat = json?.continuationContents?.liveChatContinuation;
      const actions = Array.isArray(liveChat?.actions) ? liveChat.actions : [];
      for (const action of actions) {
        const renderer = action?.addChatItemAction?.item?.liveChatTextMessageRenderer;
        if (!renderer) continue;
        const id = String(renderer.id || crypto.randomUUID());
        if (this.ytSeenIds.has(id)) continue;
        if (this.ytSeenIds.size >= MAX_YT_SEEN_IDS) {
          const oldest = this.ytSeenIds.values().next().value;
          if (oldest !== undefined) this.ytSeenIds.delete(oldest);
        }
        this.ytSeenIds.add(id);
        const author = String(renderer.authorName?.simpleText || "Viewer");
        const runs = Array.isArray(renderer.message?.runs) ? renderer.message.runs : [];
        const text = runs
          .map((r: any) => (typeof r.text === "string" ? r.text : r.emoji?.shortcuts?.[0] || ""))
          .join("")
          .trim();
        if (!text) continue;
        this.pushMessage({
          id,
          platform: "youtube",
          author,
          color: "#F87171",
          badges: [],
          text,
          timestamp: new Date().toISOString(),
        });
      }

      const nextContObj = liveChat?.continuations?.[0];
      const nextCont =
        nextContObj?.invalidationContinuationData?.continuation ||
        nextContObj?.timedContinuationData?.continuation;
      const timeoutMs =
        nextContObj?.invalidationContinuationData?.timeoutMs ||
        nextContObj?.timedContinuationData?.timeoutMs ||
        2500;
      if (nextCont) {
        this.ytContinuation = nextCont;
        this.scheduleYouTubePoll(Math.max(1500, Math.min(8000, Number(timeoutMs) || 2500)), epoch);
      } else {
        this.disconnectYouTube("YouTube Live stream ended");
      }
    } catch {
      if (epoch === this.ytEpoch) {
        this.scheduleYouTubePoll(5000, epoch);
      }
    } finally {
      clearTimeout(reqTimer);
      if (this.ytAbortController === controller) {
        this.ytAbortController = null;
      }
    }
  }

  private sendTwitchText(line: string): void {
    if (!this.twitchSocket || this.twitchSocket.destroyed) return;
    const payload = Buffer.from(line, "utf8");
    const len = payload.length;
    let header: Buffer;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x81;
      header[1] = 0x80 | len;
    } else {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    }
    const mask = crypto.randomBytes(4);
    const masked = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i & 3];
    this.twitchSocket.write(Buffer.concat([header, mask, masked]));
  }

  private consumeTwitchFrames(): void {
    while (this.twitchRxBuf.length >= 2) {
      const opcode = this.twitchRxBuf[0] & 0x0f;
      const masked = (this.twitchRxBuf[1] & 0x80) !== 0;
      let len = this.twitchRxBuf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.twitchRxBuf.length < offset + 2) break;
        len = this.twitchRxBuf.readUInt16BE(offset);
        offset += 2;
      } else if (len === 127) {
        if (this.twitchRxBuf.length < offset + 8) break;
        const bigLen = this.twitchRxBuf.readBigUInt64BE(offset);
        if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) {
          this.disconnectTwitch("Twitch WebSocket frame exceeded size limit");
          return;
        }
        len = Number(bigLen);
        offset += 8;
      }
      if (len > MAX_WS_FRAME_BYTES) {
        this.disconnectTwitch("Twitch WebSocket frame exceeded size limit");
        return;
      }
      if (masked) offset += 4;
      if (this.twitchRxBuf.length < offset + len) break;

      const payload = this.twitchRxBuf.subarray(offset, offset + len);
      this.twitchRxBuf = this.twitchRxBuf.subarray(offset + len);

      if (opcode === 0x1) {
        const text = payload.toString("utf8");
        for (const rawLine of text.split("\r\n")) {
          if (rawLine.startsWith("PING")) {
            this.sendTwitchText(rawLine.replace("PING", "PONG"));
            continue;
          }
          const parsed = parseTwitchIrcLine(rawLine);
          if (parsed) {
            this.pushMessage(parsed);
          }
        }
      } else if (opcode === 0x8) {
        this.disconnectTwitch();
        break;
      }
    }
  }

  private pushMessage(msg: StreamChatMessage): void {
    this.recentMessages = [...this.recentMessages.slice(-149), msg];
    this.emit("message", msg);
  }

  private emitStatus(): void {
    this.emit("status", this.getStatus());
  }
}

export const streamChatService = new StreamChatService();
