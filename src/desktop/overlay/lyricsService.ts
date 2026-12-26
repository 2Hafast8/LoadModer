import { USER_AGENT } from "../../constants.js";

export interface SyncedLyricLine {
  timeMs: number;
  text: string;
}

export interface TrackLyricsResult {
  found: boolean;
  trackName: string;
  artistName: string;
  instrumental: boolean;
  syncedLines: SyncedLyricLine[];
  plainLines: string[];
  source: "lrclib" | "none";
}

export interface ActiveLyricWindow {
  activeIndex: number;
  prevLine: string;
  activeLine: string;
  nextLine: string;
}

/**
 * Strips common YouTube / streaming suffixes like "(Official Music Video)", "[Lyrics]", "(feat. ...)"
 * so LRCLIB lookup succeeds reliably for browser & YouTube Music sessions.
 */
export function sanitizeTrackMetadata(rawTitle: string, rawArtist: string): {
  title: string;
  artist: string;
} {
  let title = (rawTitle || "").trim();
  let artist = (rawArtist || "").trim();

  // If browser title uses "Artist - Song (Official Video)" with empty/generic artist
  if ((!artist || /^(youtube|spotify|chrome|edge|browser)$/i.test(artist)) && title.includes(" - ")) {
    const idx = title.indexOf(" - ");
    const left = title.slice(0, idx).trim();
    const right = title.slice(idx + 3).trim();
    if (left.length > 0 && right.length > 0) {
      artist = left;
      title = right;
    }
  }

  // Remove trailing " - YouTube" / " - Topic"
  title = title.replace(/\s*[-|•]\s*(youtube|youtube music|spotify|official)\s*$/i, "");
  artist = artist.replace(/\s*-\s*topic\s*$/i, "").replace(/vevo$/i, "").trim();

  // Remove bracketed video/audio descriptors
  title = title
    .replace(/\s*[\(\[]\s*(official\s*(music\s*)?video|official\s*audio|lyric\s*video|lyrics?|audio|hd|4k|mv|live|visualizer|remastered(\s*\d{4})?)\s*[\)\]]/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return { title, artist };
}

/**
 * Parses standard LRC synced lyrics (`[mm:ss.xx]` or `[mm:ss.xxx]`, supporting multiple tags per line)
 * into a chronologically sorted array.
 */
export function parseLrcSyncedLyrics(lrcText: string): SyncedLyricLine[] {
  if (!lrcText || typeof lrcText !== "string") return [];
  const results: SyncedLyricLine[] = [];
  const tagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const rawLine of lrcText.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] || "0";
      const millis =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
          ? Number(fracRaw) * 10
          : Number(fracRaw.slice(0, 3));
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(millis)) {
        timestamps.push(mins * 60_000 + secs * 1000 + millis);
      }
    }
    if (timestamps.length === 0) continue;
    const text = rawLine.replace(tagRegex, "").trim();
    if (!text) continue;
    for (const timeMs of timestamps) {
      results.push({ timeMs, text });
    }
  }

  results.sort((a, b) => a.timeMs - b.timeMs);
  return results;
}

/**
 * Resolves the active lyric line and surrounding context (prev/active/next) for a given playback position.
 */
export function resolveActiveLyricWindow(
  lyrics: TrackLyricsResult | null,
  positionMs: number,
): ActiveLyricWindow {
  if (!lyrics || !lyrics.found) {
    return { activeIndex: -1, prevLine: "", activeLine: "", nextLine: "" };
  }
  if (lyrics.instrumental) {
    return { activeIndex: 0, prevLine: "", activeLine: "♪ Instrumental ♪", nextLine: "" };
  }

  if (lyrics.syncedLines.length > 0) {
    const lines = lyrics.syncedLines;
    // Slight +250ms lookahead makes HUD feel crisp against WinRT timeline latency
    const targetMs = Math.max(0, positionMs + 250);
    let lo = 0;
    let hi = lines.length - 1;
    let activeIdx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (lines[mid].timeMs <= targetMs) {
        activeIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (activeIdx < 0) {
      return {
        activeIndex: -1,
        prevLine: "",
        activeLine: "♪ ...",
        nextLine: lines[0]?.text || "",
      };
    }
    return {
      activeIndex: activeIdx,
      prevLine: activeIdx > 0 ? lines[activeIdx - 1].text : "",
      activeLine: lines[activeIdx].text,
      nextLine: activeIdx + 1 < lines.length ? lines[activeIdx + 1].text : "",
    };
  }

  if (lyrics.plainLines.length > 0) {
    return {
      activeIndex: 0,
      prevLine: "",
      activeLine: lyrics.plainLines[0] || "",
      nextLine: lyrics.plainLines[1] || "",
    };
  }

  return { activeIndex: -1, prevLine: "", activeLine: "", nextLine: "" };
}

const MAX_LYRICS_CACHE = 50;
const lyricsCache = new Map<string, TrackLyricsResult>();
const inFlightRequests = new Map<string, Promise<TrackLyricsResult>>();

function buildEmptyLyrics(title: string, artist: string): TrackLyricsResult {
  return {
    found: false,
    trackName: title,
    artistName: artist,
    instrumental: false,
    syncedLines: [],
    plainLines: [],
    source: "none",
  };
}

function parseLrclibRecord(rec: any, fallbackTitle: string, fallbackArtist: string): TrackLyricsResult | null {
  if (!rec || typeof rec !== "object") return null;
  const instrumental = Boolean(rec.instrumental);
  const syncedLines = typeof rec.syncedLyrics === "string" ? parseLrcSyncedLyrics(rec.syncedLyrics) : [];
  const plainLines =
    typeof rec.plainLyrics === "string"
      ? rec.plainLyrics
          .split(/\r?\n/)
          .map((l: string) => l.trim())
          .filter((l: string) => l.length > 0)
      : [];
  if (!instrumental && syncedLines.length === 0 && plainLines.length === 0) {
    return null;
  }
  return {
    found: true,
    trackName: typeof rec.trackName === "string" && rec.trackName.trim() ? rec.trackName.trim() : fallbackTitle,
    artistName: typeof rec.artistName === "string" && rec.artistName.trim() ? rec.artistName.trim() : fallbackArtist,
    instrumental,
    syncedLines,
    plainLines,
    source: "lrclib",
  };
}

/**
 * Fetches synced/plain lyrics from free open-source LRCLIB API with LRU caching and 4s timeout.
 */
export async function fetchTrackLyrics(
  rawTitle: string,
  rawArtist: string,
  durationSec?: number,
  forceRefresh = false,
): Promise<TrackLyricsResult> {
  const { title, artist } = sanitizeTrackMetadata(rawTitle, rawArtist);
  if (!title) {
    return buildEmptyLyrics("", "");
  }

  const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
  if (!forceRefresh && lyricsCache.has(cacheKey)) {
    const hit = lyricsCache.get(cacheKey)!;
    // Refresh LRU order
    lyricsCache.delete(cacheKey);
    lyricsCache.set(cacheKey, hit);
    return hit;
  }
  if (!forceRefresh && inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey)!;
  }

  const task = (async (): Promise<TrackLyricsResult> => {
    const headers = {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    };

    const fetchJson = async (url: string): Promise<any | null> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4_000);
      try {
        const res = await fetch(url, { headers, signal: controller.signal });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      if (artist) {
        const params = new URLSearchParams({
          track_name: title,
          artist_name: artist,
        });
        if (durationSec && Number.isFinite(durationSec) && durationSec > 5) {
          params.set("duration", String(Math.round(durationSec)));
        }
        const exact = await fetchJson(`https://lrclib.net/api/get?${params.toString()}`);
        const parsedExact = parseLrclibRecord(exact, title, artist);
        if (parsedExact) {
          return parsedExact;
        }
      }

      const q = artist ? `${artist} ${title}` : title;
      const list = await fetchJson(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
      if (Array.isArray(list) && list.length > 0) {
        const withSynced = list.find((item) => typeof item?.syncedLyrics === "string" && item.syncedLyrics.trim());
        const chosen = withSynced ?? list[0];
        const parsedSearch = parseLrclibRecord(chosen, title, artist);
        if (parsedSearch) {
          return parsedSearch;
        }
      }
    } catch {}

    return buildEmptyLyrics(title, artist);
  })();

  inFlightRequests.set(cacheKey, task);
  try {
    const result = await task;
    if (lyricsCache.size >= MAX_LYRICS_CACHE) {
      const oldestKey = lyricsCache.keys().next().value;
      if (oldestKey !== undefined) lyricsCache.delete(oldestKey);
    }
    lyricsCache.set(cacheKey, result);
    return result;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}
