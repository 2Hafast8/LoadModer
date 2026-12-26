import { execFile, spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GLOBAL_CONFIG_DIR } from "../../constants.js";

/**
 * Encodes a PowerShell script to UTF-16LE Base64 for `-EncodedCommand`
 * so Windows command-line quote/escape stripping never corrupts scripts.
 */
export function encodePowerShellBase64(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

export type SmtcPlaybackStatus = "playing" | "paused" | "stopped" | "unknown";
export type SmtcCommandAction = "toggle" | "play" | "pause" | "next" | "previous";

export interface WindowsSmtcNowPlaying {
  available: boolean;
  hasSession: boolean;
  title: string;
  artist: string;
  album: string;
  appId: string;
  playbackStatus: SmtcPlaybackStatus;
  canNext: boolean;
  canPrevious: boolean;
  canPlayPause: boolean;
  positionMs: number;
  durationMs: number;
  lastUpdatedMs: number;
  updatedAt: string;
}

const SMTC_STATUS_MAP: Record<string, SmtcPlaybackStatus> = {
  "4": "playing",
  playing: "playing",
  "5": "paused",
  paused: "paused",
  "3": "stopped",
  stopped: "stopped",
  closed: "stopped",
  "0": "stopped",
};

export function parseSmtcJsonOutput(rawStdout: string): WindowsSmtcNowPlaying {
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const empty: WindowsSmtcNowPlaying = {
    available: process.platform === "win32",
    hasSession: false,
    title: "",
    artist: "",
    album: "",
    appId: "",
    playbackStatus: "stopped",
    canNext: false,
    canPrevious: false,
    canPlayPause: false,
    positionMs: 0,
    durationMs: 0,
    lastUpdatedMs: nowMs,
    updatedAt: now,
  };

  const trimmed = (rawStdout || "").trim();
  if (!trimmed) return empty;

  try {
    const startIdx = trimmed.indexOf("{");
    const endIdx = trimmed.lastIndexOf("}");
    if (startIdx < 0 || endIdx <= startIdx) return empty;
    const obj = JSON.parse(trimmed.slice(startIdx, endIdx + 1)) as Record<string, unknown>;
    if (!obj || obj.hasSession !== true) return empty;

    const statusKey = String(obj.status ?? "").trim().toLowerCase();
    const rawPos = Number(obj.positionMs);
    const rawDur = Number(obj.durationMs);
    const rawUpd = Number(obj.lastUpdatedMs);

    return {
      available: true,
      hasSession: true,
      title: typeof obj.title === "string" ? obj.title.trim() : "",
      artist: typeof obj.artist === "string" ? obj.artist.trim() : "",
      album: typeof obj.album === "string" ? obj.album.trim() : "",
      appId: typeof obj.appId === "string" ? obj.appId.trim() : "",
      playbackStatus: SMTC_STATUS_MAP[statusKey] ?? "unknown",
      canNext: Boolean(obj.canNext),
      canPrevious: Boolean(obj.canPrevious),
      canPlayPause: Boolean(obj.canPlayPause),
      positionMs: Number.isFinite(rawPos) && rawPos >= 0 ? Math.round(rawPos) : 0,
      durationMs: Number.isFinite(rawDur) && rawDur >= 0 ? Math.round(rawDur) : 0,
      lastUpdatedMs: Number.isFinite(rawUpd) && rawUpd > 0 ? Math.round(rawUpd) : nowMs,
      updatedAt: now,
    };
  } catch {
    return empty;
  }
}

const WINRT_AWAIT_HELPER = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
Function AwaitOp($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(2500) | Out-Null
  return $netTask.Result
}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
`;

let activeQueryInFlight: Promise<WindowsSmtcNowPlaying> | null = null;

/**
 * On-demand Windows SMTC query (Spotify, YouTube Music, Chrome, Edge, VLC, etc.)
 * including timeline position & duration for synced lyrics interpolation.
 * Uses -EncodedCommand (UTF-16LE Base64) to avoid Windows quote escaping bugs.
 */
export function getWindowsSmtcNowPlaying(): Promise<WindowsSmtcNowPlaying> {
  if (process.platform !== "win32") {
    return Promise.resolve(parseSmtcJsonOutput(""));
  }
  if (activeQueryInFlight) {
    return activeQueryInFlight;
  }

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
${WINRT_AWAIT_HELPER}
$mgr = AwaitOp ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = if ($mgr) { $mgr.GetCurrentSession() } else { $null }
if (-not $session) { Write-Output '{"hasSession":false}'; exit 0 }
$props = AwaitOp ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$pb = $session.GetPlaybackInfo()
$ctrl = if ($pb) { $pb.Controls } else { $null }
$tl = $session.GetTimelineProperties()
$posMs = if ($tl) { [int64]$tl.Position.TotalMilliseconds } else { 0 }
$durMs = if ($tl) { [int64]$tl.EndTime.TotalMilliseconds } else { 0 }
$updMs = 0
if ($tl -and $tl.LastUpdatedTime -and $tl.LastUpdatedTime.Year -gt 1970) {
  $updMs = [int64]$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
}
if ($updMs -le 0) {
  $updMs = [int64][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
}
$out = @{
  hasSession = $true
  title = if ($props) { [string]$props.Title } else { '' }
  artist = if ($props) { [string]$props.Artist } else { '' }
  album = if ($props) { [string]$props.AlbumTitle } else { '' }
  appId = [string]$session.SourceAppUserModelId
  status = if ($pb) { [string]$pb.PlaybackStatus } else { 'Stopped' }
  canNext = if ($ctrl) { [bool]$ctrl.IsNextEnabled } else { $true }
  canPrevious = if ($ctrl) { [bool]$ctrl.IsPreviousEnabled } else { $true }
  canPlayPause = if ($ctrl) { [bool]($ctrl.IsPlayPauseToggleEnabled -or $ctrl.IsPlayEnabled -or $ctrl.IsPauseEnabled) } else { $true }
  positionMs = $posMs
  durationMs = $durMs
  lastUpdatedMs = $updMs
}
Write-Output ($out | ConvertTo-Json -Compress)
`;

  const encoded = encodePowerShellBase64(psScript);
  activeQueryInFlight = new Promise<WindowsSmtcNowPlaying>((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      { timeout: 4_500, windowsHide: true },
      (_err, stdout) => {
        activeQueryInFlight = null;
        resolve(parseSmtcJsonOutput(stdout || ""));
      },
    );
  });
  return activeQueryInFlight;
}

/**
 * Dispatches a Windows SMTC media transport command with automatic VK_MEDIA_* fallback.
 */
export function sendWindowsSmtcCommand(
  action: SmtcCommandAction,
): Promise<{ success: boolean; error?: string }> {
  if (process.platform !== "win32") {
    return Promise.resolve({ success: false, error: "Windows SMTC requires Windows" });
  }

  const winrtMethod =
    action === "next"
      ? "TrySkipNextAsync"
      : action === "previous"
      ? "TrySkipPreviousAsync"
      : action === "play"
      ? "TryPlayAsync"
      : action === "pause"
      ? "TryPauseAsync"
      : "TryTogglePlayPauseAsync";

  const fallbackVk =
    action === "next" ? 0xb0 : action === "previous" ? 0xb1 : 0xb3; // VK_MEDIA_NEXT / PREV / PLAY_PAUSE

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
${WINRT_AWAIT_HELPER}
$ok = $false
$mgr = AwaitOp ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = if ($mgr) { $mgr.GetCurrentSession() } else { $null }
if ($session) { $ok = [bool](AwaitOp ($session.${winrtMethod}()) ([bool])) }
if (-not $ok) {
  $code = @'
using System;
using System.Runtime.InteropServices;
public static class LMMediaKey {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
'@
  Add-Type -TypeDefinition $code -Language CSharp
  [LMMediaKey]::keybd_event(${fallbackVk},0,0,[UIntPtr]::Zero)
  Start-Sleep -Milliseconds 30
  [LMMediaKey]::keybd_event(${fallbackVk},0,2,[UIntPtr]::Zero)
}
`;

  const encoded = encodePowerShellBase64(psScript);
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      { timeout: 4_500, windowsHide: true },
      (err) => {
        if (err) {
          resolve({ success: false, error: err.message });
        } else {
          resolve({ success: true });
        }
      },
    );
  });
}

export interface SmtcAppVolumeResult {
  found: boolean;
  volume: number; // 0..1
  muted: boolean;
  processName?: string;
}

/**
 * Extracts normalized Windows process/app search tokens from an SMTC SourceAppUserModelId
 * (e.g. "SpotifyAB.SpotifyMusic_...!Spotify" -> ["spotify"], "308046B0AF4A39CB" -> ["firefox"]).
 */
export function extractSmtcAppMatchTokens(appId: string): string[] {
  const raw = (appId || "").trim().toLowerCase();
  if (!raw) return [];
  const tokens = new Set<string>();
  const clean = raw.replace(/\.exe$/i, "");
  if (clean.includes("spotify")) tokens.add("spotify");
  if (clean.includes("chrome")) tokens.add("chrome");
  if (clean.includes("msedge") || clean.includes("edge")) tokens.add("msedge");
  if (clean.includes("firefox") || clean.includes("308046b0af4a39cb") || clean.includes("mozilla")) {
    tokens.add("firefox");
  }
  if (clean.includes("brave")) tokens.add("brave");
  if (clean.includes("opera")) tokens.add("opera");
  if (clean.includes("vivaldi")) tokens.add("vivaldi");
  if (clean.includes("vlc")) tokens.add("vlc");
  if (clean.includes("applemusic") || clean.includes("itunes")) {
    tokens.add("applemusic");
    tokens.add("itunes");
  }
  if (clean.includes("music.ui") || clean.includes("zunemusic") || clean.includes("mediaplayer")) {
    tokens.add("microsoft.media.player");
    tokens.add("music.ui");
  }
  if (clean.includes("tidal")) tokens.add("tidal");
  if (clean.includes("foobar")) tokens.add("foobar2000");

  for (const part of clean.split(/[!\\/_.\-\s]+/)) {
    const p = part.replace(/\.exe$/i, "").trim();
    if (p.length >= 3 && !/^[0-9a-f]{10,}$/.test(p) && p !== "app" && p !== "exe" && p !== "windows") {
      tokens.add(p);
    }
  }
  return Array.from(tokens).slice(0, 6);
}

/**
 * Builds a Windows PowerShell 5.1 script using Core Audio WASAPI (IAudioSessionManager2 + ISimpleAudioVolume)
 * to read or update the per-application Windows Volume Mixer level for the active SMTC media app
 * without modifying Minecraft or Windows master volume.
 */
export function buildWasapiAppVolumeScript(options: {
  mode: "get" | "set";
  appTokens: string[];
  volume?: number;
  muted?: boolean;
}): string {
  const safeTokens = options.appTokens
    .map((t) => t.replace(/[^a-z0-9._-]/gi, "").toLowerCase())
    .filter((t) => t.length >= 2)
    .slice(0, 6);
  const tokensLiteral = safeTokens.map((t) => `'${t}'`).join(", ");
  const clampedVol =
    typeof options.volume === "number" && Number.isFinite(options.volume)
      ? Math.max(0, Math.min(1, options.volume))
      : -1;
  const mutedFlag = typeof options.muted === "boolean" ? (options.muted ? 1 : 0) : -1;
  const isSet = options.mode === "set" ? "$true" : "$false";

  return `
$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class LMWasapiVolume {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  private class MMDeviceEnumeratorComObject {}

  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDeviceEnumerator {
    int NotImpl1();
    [PreserveSig]
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
  }

  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDevice {
    [PreserveSig]
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
  }

  [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioSessionManager2 {
    int NotImpl1();
    int NotImpl2();
    [PreserveSig]
    int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
  }

  [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioSessionEnumerator {
    [PreserveSig]
    int GetCount(out int SessionCount);
    [PreserveSig]
    int GetSession(int SessionCount, out IAudioSessionControl2 Session);
  }

  [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioSessionControl2 {
    int NotImpl1();
    int NotImpl2();
    int NotImpl3();
    int NotImpl4();
    int NotImpl5();
    int NotImpl6();
    int NotImpl7();
    int NotImpl8();
    int NotImpl9();
    [PreserveSig]
    int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    [PreserveSig]
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    [PreserveSig]
    int GetProcessId(out uint pRetVal);
    [PreserveSig]
    int IsSystemSoundsSession();
  }

  [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface ISimpleAudioVolume {
    [PreserveSig]
    int SetMasterVolume(float fLevel, ref Guid EventContext);
    [PreserveSig]
    int GetMasterVolume(out float pfLevel);
    [PreserveSig]
    int SetMute(bool bMute, ref Guid EventContext);
    [PreserveSig]
    int GetMute(out bool pbMute);
  }

  public static string Handle(string[] tokens, bool isSet, float targetVol, int targetMute) {
    if (tokens == null || tokens.Length == 0) return "{\\"found\\":false}";
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice device;
    if (enumerator.GetDefaultAudioEndpoint(0, 1, out device) != 0 || device == null) {
      return "{\\"found\\":false}";
    }
    Guid iidMgr = typeof(IAudioSessionManager2).GUID;
    object mgrObj;
    if (device.Activate(ref iidMgr, 0x17, IntPtr.Zero, out mgrObj) != 0 || mgrObj == null) {
      return "{\\"found\\":false}";
    }
    var mgr = (IAudioSessionManager2)mgrObj;
    IAudioSessionEnumerator sessionEnum;
    if (mgr.GetSessionEnumerator(out sessionEnum) != 0 || sessionEnum == null) {
      return "{\\"found\\":false}";
    }
    int count = 0;
    sessionEnum.GetCount(out count);
    bool found = false;
    float outVol = 1.0f;
    bool outMute = false;
    string matchedProc = "";
    Guid ctx = Guid.Empty;

    for (int i = 0; i < count; i++) {
      IAudioSessionControl2 ctrl;
      if (sessionEnum.GetSession(i, out ctrl) != 0 || ctrl == null) continue;
      if (ctrl.IsSystemSoundsSession() == 0) continue;
      uint pid = 0;
      ctrl.GetProcessId(out pid);
      string procName = "";
      if (pid > 0) {
        try { procName = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch {}
      }
      string sid = "";
      try { ctrl.GetSessionIdentifier(out sid); } catch {}
      string sidLower = (sid ?? "").ToLowerInvariant();
      if (procName == "javaw" || procName == "java" || procName == "loadmoder") continue;

      bool match = false;
      for (int t = 0; t < tokens.Length; t++) {
        string tk = tokens[t];
        if (string.IsNullOrEmpty(tk)) continue;
        if (procName.Contains(tk) || sidLower.Contains(tk)) { match = true; break; }
      }
      if (!match) continue;

      var vol = ctrl as ISimpleAudioVolume;
      if (vol == null) continue;
      if (isSet) {
        if (targetVol >= 0.0f && targetVol <= 1.0f) vol.SetMasterVolume(targetVol, ref ctx);
        if (targetMute == 0) vol.SetMute(false, ref ctx);
        else if (targetMute == 1) vol.SetMute(true, ref ctx);
      }
      if (!found) {
        vol.GetMasterVolume(out outVol);
        vol.GetMute(out outMute);
        matchedProc = procName;
        found = true;
      }
    }
    if (!found) return "{\\"found\\":false}";
    string safeProc = (matchedProc ?? "").Replace("\\\\", "").Replace("\\"", "");
    return string.Format(
      System.Globalization.CultureInfo.InvariantCulture,
      "{{\\"found\\":true,\\"volume\\":{0:0.000},\\"muted\\":{1},\\"processName\\":\\"{2}\\"}}",
      outVol,
      outMute ? "true" : "false",
      safeProc
    );
  }
}
'@
if (-not ('LMWasapiVolume' -as [type])) {
  Add-Type -TypeDefinition $code -Language CSharp
}
[string[]]$tokens = @(${tokensLiteral})
Write-Output ([LMWasapiVolume]::Handle($tokens, ${isSet}, [float]${clampedVol.toFixed(3)}, [int]${mutedFlag}))
`;
}

export function parseWasapiAppVolumeOutput(rawStdout: string): SmtcAppVolumeResult {
  const trimmed = (rawStdout || "").trim();
  if (!trimmed) return { found: false, volume: 1, muted: false };
  try {
    const startIdx = trimmed.indexOf("{");
    const endIdx = trimmed.lastIndexOf("}");
    if (startIdx < 0 || endIdx <= startIdx) return { found: false, volume: 1, muted: false };
    const obj = JSON.parse(trimmed.slice(startIdx, endIdx + 1)) as Record<string, unknown>;
    if (obj?.found !== true) return { found: false, volume: 1, muted: false };
    const v = Number(obj.volume);
    return {
      found: true,
      volume: Number.isFinite(v) ? Math.max(0, Math.min(1, Math.round(v * 100) / 100)) : 1,
      muted: Boolean(obj.muted),
      processName: typeof obj.processName === "string" ? obj.processName : undefined,
    };
  } catch {
    return { found: false, volume: 1, muted: false };
  }
}

export function getWindowsSmtcAppVolume(appId: string): Promise<SmtcAppVolumeResult> {
  if (process.platform !== "win32") {
    return Promise.resolve({ found: false, volume: 1, muted: false });
  }
  const appTokens = extractSmtcAppMatchTokens(appId);
  if (appTokens.length === 0) {
    return Promise.resolve({ found: false, volume: 1, muted: false });
  }
  const encoded = encodePowerShellBase64(buildWasapiAppVolumeScript({ mode: "get", appTokens }));
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      { timeout: 4_500, windowsHide: true },
      (_err, stdout) => {
        resolve(parseWasapiAppVolumeOutput(stdout || ""));
      },
    );
  });
}

export function setWindowsSmtcAppVolume(
  appId: string,
  volume0to1?: number,
  muted?: boolean,
): Promise<SmtcAppVolumeResult & { success: boolean }> {
  if (process.platform !== "win32") {
    return Promise.resolve({ success: false, found: false, volume: 1, muted: false });
  }
  const appTokens = extractSmtcAppMatchTokens(appId);
  if (appTokens.length === 0) {
    return Promise.resolve({ success: false, found: false, volume: 1, muted: false });
  }
  const encoded = encodePowerShellBase64(
    buildWasapiAppVolumeScript({ mode: "set", appTokens, volume: volume0to1, muted }),
  );
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      { timeout: 4_500, windowsHide: true },
      (err, stdout) => {
        const parsed = parseWasapiAppVolumeOutput(stdout || "");
        resolve({ ...parsed, success: !err && parsed.found });
      },
    );
  });
}

export const SMTC_RESTART_BACKOFF_MS = [4_000, 12_000, 30_000] as const;
export const SMTC_CIRCUIT_BREAKER_WINDOW_MS = 90_000;
const SMTC_RAPID_EXIT_THRESHOLD_MS = 15_000;

/**
 * Builds a compact C# 5.0 WinRT SMTC watcher program compiled once into ~/.loadmoder/cache/.
 * Uses genuine Windows.Foundation.TypedEventHandler delegates (unlike PowerShell Register-ObjectEvent,
 * which fails on WinRT events in PS 5.1) and blocks on AutoResetEvent(false) for 0.0% idle CPU.
 */
export function buildPersistentSmtcWatcherCSharpSource(): string {
  return `using System;
using System.Collections.Concurrent;
using System.IO;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Media.Control;

public static class LoadModerSmtcHelper
{
    private static readonly ConcurrentQueue<string> Queue = new ConcurrentQueue<string>();
    private static readonly AutoResetEvent Wake = new AutoResetEvent(false);
    private static readonly object SessionLock = new object();
    private static GlobalSystemMediaTransportControlsSessionManager _sessionMgr;
    private static GlobalSystemMediaTransportControlsSession _currentSession;

    private static readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, MediaPropertiesChangedEventArgs> MediaHandler =
        delegate(GlobalSystemMediaTransportControlsSession s, MediaPropertiesChangedEventArgs e)
        {
            Queue.Enqueue("EVENT");
            Wake.Set();
        };

    private static readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, PlaybackInfoChangedEventArgs> PlaybackHandler =
        delegate(GlobalSystemMediaTransportControlsSession s, PlaybackInfoChangedEventArgs e)
        {
            Queue.Enqueue("EVENT");
            Wake.Set();
        };

    private static readonly TypedEventHandler<GlobalSystemMediaTransportControlsSession, TimelinePropertiesChangedEventArgs> TimelineHandler =
        delegate(GlobalSystemMediaTransportControlsSession s, TimelinePropertiesChangedEventArgs e)
        {
            Queue.Enqueue("EVENT");
            Wake.Set();
        };

    private static readonly TypedEventHandler<GlobalSystemMediaTransportControlsSessionManager, CurrentSessionChangedEventArgs> CurrentSessionHandler =
        delegate(GlobalSystemMediaTransportControlsSessionManager m, CurrentSessionChangedEventArgs e)
        {
            Queue.Enqueue("REBIND");
            Wake.Set();
        };

    private static T AwaitOp<T>(IAsyncOperation<T> op, int timeoutMs)
    {
        if (op == null) return default(T);
        try
        {
            if (op.Status == AsyncStatus.Completed) return op.GetResults();
            using (ManualResetEvent done = new ManualResetEvent(false))
            {
                op.Completed = delegate(IAsyncOperation<T> asyncInfo, AsyncStatus status)
                {
                    try { done.Set(); } catch { }
                };
                if (op.Status == AsyncStatus.Completed || done.WaitOne(timeoutMs))
                {
                    if (op.Status == AsyncStatus.Completed) return op.GetResults();
                }
            }
        }
        catch { }
        return default(T);
    }

    private static string EscapeJson(string s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        StringBuilder sb = new StringBuilder(s.Length + 8);
        for (int i = 0; i < s.Length; i++)
        {
            char c = s[i];
            if (c == '\\\\') sb.Append("\\\\\\\\");
            else if (c == '"') sb.Append("\\\\\\"");
            else if (c == '\\r') sb.Append("\\\\r");
            else if (c == '\\n') sb.Append("\\\\n");
            else if (c == '\\t') sb.Append("\\\\t");
            else if (c < 0x20) sb.AppendFormat("\\\\u{0:x4}", (int)c);
            else sb.Append(c);
        }
        return sb.ToString();
    }

    private static void DetachSessionLocked()
    {
        if (_currentSession != null)
        {
            try { _currentSession.MediaPropertiesChanged -= MediaHandler; } catch { }
            try { _currentSession.PlaybackInfoChanged -= PlaybackHandler; } catch { }
            try { _currentSession.TimelinePropertiesChanged -= TimelineHandler; } catch { }
            _currentSession = null;
        }
    }

    private static void AttachSession(GlobalSystemMediaTransportControlsSession next)
    {
        lock (SessionLock)
        {
            if (object.ReferenceEquals(_currentSession, next)) return;
            DetachSessionLocked();
            _currentSession = next;
            if (_currentSession != null)
            {
                try { _currentSession.MediaPropertiesChanged += MediaHandler; } catch { }
                try { _currentSession.PlaybackInfoChanged += PlaybackHandler; } catch { }
                try { _currentSession.TimelinePropertiesChanged += TimelineHandler; } catch { }
            }
        }
    }

    private static void EmitCurrentSnapshot()
    {
        GlobalSystemMediaTransportControlsSession session;
        lock (SessionLock)
        {
            session = _currentSession;
            if (session == null && _sessionMgr != null)
            {
                try { session = _sessionMgr.GetCurrentSession(); } catch { }
                if (session != null)
                {
                    _currentSession = session;
                    try { _currentSession.MediaPropertiesChanged += MediaHandler; } catch { }
                    try { _currentSession.PlaybackInfoChanged += PlaybackHandler; } catch { }
                    try { _currentSession.TimelinePropertiesChanged += TimelineHandler; } catch { }
                }
            }
        }

        if (session == null)
        {
            Console.Out.WriteLine("{\\"hasSession\\":false}");
            Console.Out.Flush();
            return;
        }

        try
        {
            GlobalSystemMediaTransportControlsSessionMediaProperties props = AwaitOp(session.TryGetMediaPropertiesAsync(), 2000);
            GlobalSystemMediaTransportControlsSessionPlaybackInfo pb = session.GetPlaybackInfo();
            GlobalSystemMediaTransportControlsSessionPlaybackControls ctrl = pb != null ? pb.Controls : null;
            GlobalSystemMediaTransportControlsSessionTimelineProperties tl = session.GetTimelineProperties();

            string title = props != null && props.Title != null ? props.Title : "";
            string artist = props != null && props.Artist != null ? props.Artist : "";
            string album = props != null && props.AlbumTitle != null ? props.AlbumTitle : "";
            string appId = session.SourceAppUserModelId != null ? session.SourceAppUserModelId : "";
            string status = pb != null ? pb.PlaybackStatus.ToString() : "Stopped";
            bool canNext = ctrl != null ? ctrl.IsNextEnabled : true;
            bool canPrev = ctrl != null ? ctrl.IsPreviousEnabled : true;
            bool canPlayPause = ctrl != null ? (ctrl.IsPlayPauseToggleEnabled || ctrl.IsPlayEnabled || ctrl.IsPauseEnabled) : true;
            long posMs = tl != null ? (long)tl.Position.TotalMilliseconds : 0L;
            long durMs = tl != null ? (long)tl.EndTime.TotalMilliseconds : 0L;
            long updMs = 0L;
            if (tl != null && tl.LastUpdatedTime.Year > 1970)
            {
                updMs = (long)(tl.LastUpdatedTime.UtcDateTime - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            }
            if (updMs <= 0L)
            {
                updMs = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            }

            StringBuilder json = new StringBuilder(256);
            json.Append("{\\"hasSession\\":true,\\"title\\":\\"").Append(EscapeJson(title))
                .Append("\\",\\"artist\\":\\"").Append(EscapeJson(artist))
                .Append("\\",\\"album\\":\\"").Append(EscapeJson(album))
                .Append("\\",\\"appId\\":\\"").Append(EscapeJson(appId))
                .Append("\\",\\"status\\":\\"").Append(EscapeJson(status))
                .Append("\\",\\"canNext\\":").Append(canNext ? "true" : "false")
                .Append(",\\"canPrevious\\":").Append(canPrev ? "true" : "false")
                .Append(",\\"canPlayPause\\":").Append(canPlayPause ? "true" : "false")
                .Append(",\\"positionMs\\":").Append(posMs)
                .Append(",\\"durationMs\\":").Append(durMs)
                .Append(",\\"lastUpdatedMs\\":").Append(updMs)
                .Append("}");

            Console.Out.WriteLine(json.ToString());
            Console.Out.Flush();
        }
        catch
        {
            Console.Out.WriteLine("{\\"hasSession\\":false}");
            Console.Out.Flush();
        }
    }

    private static void DispatchCommand(string act)
    {
        GlobalSystemMediaTransportControlsSession session;
        lock (SessionLock)
        {
            session = _currentSession;
            if (session == null && _sessionMgr != null)
            {
                try { session = _sessionMgr.GetCurrentSession(); } catch { }
            }
        }
        if (session == null) return;
        try
        {
            if (act == "next") AwaitOp(session.TrySkipNextAsync(), 2000);
            else if (act == "previous") AwaitOp(session.TrySkipPreviousAsync(), 2000);
            else if (act == "play") AwaitOp(session.TryPlayAsync(), 2000);
            else if (act == "pause") AwaitOp(session.TryPauseAsync(), 2000);
            else AwaitOp(session.TryTogglePlayPauseAsync(), 2000);
        }
        catch { }
    }

    public static int Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        _sessionMgr = AwaitOp(GlobalSystemMediaTransportControlsSessionManager.RequestAsync(), 3500);
        if (_sessionMgr != null)
        {
            try { _sessionMgr.CurrentSessionChanged += CurrentSessionHandler; } catch { }
            try { AttachSession(_sessionMgr.GetCurrentSession()); } catch { }
        }

        Thread stdinThread = new Thread(delegate()
        {
            try
            {
                while (true)
                {
                    string line = Console.In.ReadLine();
                    if (line == null)
                    {
                        Queue.Enqueue("EXIT");
                        Wake.Set();
                        break;
                    }
                    string trimmed = line.Trim();
                    if (trimmed.Length > 0)
                    {
                        Queue.Enqueue(trimmed);
                        Wake.Set();
                    }
                    if (trimmed == "EXIT") break;
                }
            }
            catch
            {
                Queue.Enqueue("EXIT");
                Wake.Set();
            }
        });
        stdinThread.IsBackground = true;
        stdinThread.Start();

        EmitCurrentSnapshot();

        bool running = true;
        while (running)
        {
            Wake.WaitOne();
            bool needsEmit = false;
            bool hadEventOnly = true;
            string item;
            while (Queue.TryDequeue(out item))
            {
                if (item == "EXIT")
                {
                    running = false;
                    needsEmit = false;
                    break;
                }
                else if (item == "REBIND")
                {
                    if (_sessionMgr != null)
                    {
                        try { AttachSession(_sessionMgr.GetCurrentSession()); } catch { }
                    }
                    needsEmit = true;
                }
                else if (item == "QUERY")
                {
                    hadEventOnly = false;
                    needsEmit = true;
                }
                else if (item.StartsWith("CMD:", StringComparison.Ordinal))
                {
                    hadEventOnly = false;
                    DispatchCommand(item.Substring(4));
                    needsEmit = true;
                }
                else if (item == "EVENT")
                {
                    needsEmit = true;
                }
            }

            if (running && needsEmit)
            {
                if (hadEventOnly)
                {
                    // Coalesce rapid bursts of MediaProperties + Playback + Timeline events into 1 snapshot
                    Thread.Sleep(80);
                    string extra;
                    while (Queue.TryDequeue(out extra))
                    {
                        if (extra == "EXIT")
                        {
                            running = false;
                            needsEmit = false;
                            break;
                        }
                        if (extra == "REBIND" && _sessionMgr != null)
                        {
                            try { AttachSession(_sessionMgr.GetCurrentSession()); } catch { }
                        }
                    }
                }
                if (running && needsEmit)
                {
                    EmitCurrentSnapshot();
                }
            }
        }

        lock (SessionLock)
        {
            DetachSessionLocked();
        }
        if (_sessionMgr != null)
        {
            try { _sessionMgr.CurrentSessionChanged -= CurrentSessionHandler; } catch { }
        }
        return 0;
    }
}
`;
}

/**
 * Backward-compatible alias returning the event-driven WinRT SMTC watcher source.
 */
export function buildPersistentSmtcWatcherScript(): string {
  return buildPersistentSmtcWatcherCSharpSource();
}

export interface SmtcCompilerPaths {
  cscExe: string;
  sysRuntimeWinRt: string;
  sysRuntime: string;
  sysInteropWinRt: string;
  winMediaMd: string;
  winFoundationMd: string;
}

export function resolveWindowsSmtcCompilerPaths(): SmtcCompilerPaths | null {
  if (process.platform !== "win32") return null;
  const windir = process.env.WINDIR || "C:\\Windows";
  const fw64 = path.join(windir, "Microsoft.NET", "Framework64", "v4.0.30319");
  const fw32 = path.join(windir, "Microsoft.NET", "Framework", "v4.0.30319");
  const fw = existsSync(path.join(fw64, "csc.exe")) ? fw64 : fw32;
  const winmdDir = path.join(windir, "System32", "WinMetadata");

  const paths: SmtcCompilerPaths = {
    cscExe: path.join(fw, "csc.exe"),
    sysRuntimeWinRt: path.join(fw, "System.Runtime.WindowsRuntime.dll"),
    sysRuntime: path.join(fw, "System.Runtime.dll"),
    sysInteropWinRt: path.join(fw, "System.Runtime.InteropServices.WindowsRuntime.dll"),
    winMediaMd: path.join(winmdDir, "Windows.Media.winmd"),
    winFoundationMd: path.join(winmdDir, "Windows.Foundation.winmd"),
  };

  if (
    !existsSync(paths.cscExe) ||
    !existsSync(paths.sysRuntimeWinRt) ||
    !existsSync(paths.sysRuntime) ||
    !existsSync(paths.winMediaMd) ||
    !existsSync(paths.winFoundationMd)
  ) {
    return null;
  }
  return paths;
}

let compileHelperPromise: Promise<string | null> | null = null;

/**
 * Compiles the tiny C# WinRT SMTC watcher once and caches the resulting .exe
 * under ~/.loadmoder/cache/ keyed by SHA-256 of the source (zero PowerShell runtime overhead).
 */
export function ensureCompiledSmtcHelperExe(cacheDir = path.join(GLOBAL_CONFIG_DIR, "cache")): Promise<string | null> {
  if (process.platform !== "win32") return Promise.resolve(null);

  const source = buildPersistentSmtcWatcherCSharpSource();
  const hash = crypto.createHash("sha256").update(source).digest("hex").slice(0, 12);
  const exePath = path.join(cacheDir, `lm-smtc-helper-${hash}.exe`);
  if (existsSync(exePath)) {
    return Promise.resolve(exePath);
  }
  if (compileHelperPromise) {
    return compileHelperPromise;
  }

  const compiler = resolveWindowsSmtcCompilerPaths();
  if (!compiler) {
    return Promise.resolve(null);
  }

  compileHelperPromise = new Promise<string | null>((resolve) => {
    try {
      mkdirSync(cacheDir, { recursive: true });
      const csPath = path.join(cacheDir, `lm-smtc-helper-${hash}.cs`);
      const tmpExePath = path.join(cacheDir, `lm-smtc-helper-${hash}.${process.pid}.tmp.exe`);
      writeFileSync(csPath, source, "utf8");

      const args = [
        "/nologo",
        "/optimize+",
        "/target:exe",
        `/out:${tmpExePath}`,
        `/reference:${compiler.sysRuntime}`,
        ...(existsSync(compiler.sysInteropWinRt) ? [`/reference:${compiler.sysInteropWinRt}`] : []),
        `/reference:${compiler.winFoundationMd}`,
        `/reference:${compiler.winMediaMd}`,
        csPath,
      ];

      execFile(
        compiler.cscExe,
        args,
        { timeout: 15_000, windowsHide: true },
        (err) => {
          try { rmSync(csPath, { force: true }); } catch {}
          if (err || !existsSync(tmpExePath)) {
            try { rmSync(tmpExePath, { force: true }); } catch {}
            resolve(null);
            return;
          }
          try {
            if (!existsSync(exePath)) {
              renameSync(tmpExePath, exePath);
            } else {
              rmSync(tmpExePath, { force: true });
            }
            resolve(exePath);
          } catch {
            resolve(existsSync(exePath) ? exePath : tmpExePath);
          }
        },
      );
    } catch {
      resolve(null);
    }
  }).finally(() => {
    compileHelperPromise = null;
  });

  return compileHelperPromise;
}

/**
 * Computes next exponential backoff delay in ms, or null when the circuit breaker trips.
 */
export function computeSmtcRestartBackoffMs(
  recentFailureTimestamps: number[],
  nowMs: number,
): { nextDelayMs: number | null; prunedFailures: number[] } {
  const pruned = recentFailureTimestamps.filter(
    (ts) => nowMs - ts <= SMTC_CIRCUIT_BREAKER_WINDOW_MS,
  );
  if (pruned.length >= SMTC_RESTART_BACKOFF_MS.length) {
    return { nextDelayMs: null, prunedFailures: pruned };
  }
  const idx = Math.max(0, Math.min(SMTC_RESTART_BACKOFF_MS.length - 1, pruned.length - 1));
  return { nextDelayMs: SMTC_RESTART_BACKOFF_MS[idx], prunedFailures: pruned };
}

// Single persistent C# WinRT SMTC helper with exponential backoff and circuit breaker.
export class PersistentSmtcWatcher extends EventEmitter {
  private child: ChildProcess | null = null;
  private stdoutBuffer = "";
  private lastSnapshot: WindowsSmtcNowPlaying | null = null;
  private stopping = false;
  private starting = false;
  private startEpoch = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAtMs = 0;
  private recentFailures: number[] = [];
  private circuitTripped = false;
  private pendingQueryResolvers: Array<(snap: WindowsSmtcNowPlaying) => void> = [];

  isRunning(): boolean {
    return Boolean(this.child && !this.child.killed && this.child.exitCode === null);
  }

  isCircuitTripped(): boolean {
    return this.circuitTripped;
  }

  resetCircuitBreaker(): void {
    this.recentFailures = [];
    this.circuitTripped = false;
  }

  getLastSnapshot(): WindowsSmtcNowPlaying | null {
    return this.lastSnapshot ? { ...this.lastSnapshot } : null;
  }

  start(): void {
    if (process.platform !== "win32") return;
    if (this.isRunning() || this.starting || this.circuitTripped) return;
    const epoch = ++this.startEpoch;
    this.stopping = false;
    this.starting = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    void ensureCompiledSmtcHelperExe()
      .then((exePath) => {
        if (epoch !== this.startEpoch) return;
        this.starting = false;
        if (this.stopping || this.isRunning()) return;
        if (!exePath || !existsSync(exePath)) {
          this.circuitTripped = true;
          return;
        }
        this.spawnCompiledHelper(exePath);
      })
      .catch(() => {
        if (epoch === this.startEpoch) {
          this.starting = false;
        }
      });
  }

  private spawnCompiledHelper(exePath: string): void {
    try {
      const proc = spawn(exePath, [], {
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      });
      this.child = proc;
      this.startedAtMs = Date.now();
      this.stdoutBuffer = "";

      proc.stdout?.setEncoding("utf8");
      proc.stdout?.on("data", (chunk: string) => {
        if (this.child !== proc) return;
        this.stdoutBuffer += chunk;
        let nl = this.stdoutBuffer.indexOf("\n");
        while (nl >= 0) {
          const line = this.stdoutBuffer.slice(0, nl).trim();
          this.stdoutBuffer = this.stdoutBuffer.slice(nl + 1);
          if (line.startsWith("{")) {
            const snap = parseSmtcJsonOutput(line);
            this.lastSnapshot = snap;
            this.flushPendingQueries(snap);
            this.emit("update", snap);
          }
          nl = this.stdoutBuffer.indexOf("\n");
        }
      });

      proc.on("exit", () => {
        if (this.child !== proc) return;
        this.child = null;
        this.flushPendingQueries(this.lastSnapshot ?? parseSmtcJsonOutput(""));
        if (this.stopping) return;

        const now = Date.now();
        const uptime = now - this.startedAtMs;
        if (uptime < SMTC_RAPID_EXIT_THRESHOLD_MS) {
          this.recentFailures.push(now);
        } else {
          this.recentFailures = [];
        }

        const { nextDelayMs, prunedFailures } = computeSmtcRestartBackoffMs(
          this.recentFailures,
          now,
        );
        this.recentFailures = prunedFailures;

        if (nextDelayMs === null) {
          this.circuitTripped = true;
          return;
        }

        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (!this.stopping && !this.circuitTripped) {
            this.start();
          }
        }, nextDelayMs);
      });

      proc.on("error", () => {
        if (this.child === proc) {
          this.child = null;
        }
      });
    } catch {
      this.child = null;
    }
  }

  requestRefresh(): boolean {
    if (!this.isRunning() || !this.child?.stdin?.writable) return false;
    try {
      this.child.stdin.write("QUERY\n");
      return true;
    } catch {
      return false;
    }
  }

  queryNow(timeoutMs = 2_000): Promise<WindowsSmtcNowPlaying> {
    if (!this.isRunning()) {
      return getWindowsSmtcNowPlaying();
    }
    return new Promise<WindowsSmtcNowPlaying>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.pendingQueryResolvers = this.pendingQueryResolvers.filter((r) => r !== onSnap);
        resolve(this.lastSnapshot ?? parseSmtcJsonOutput(""));
      }, timeoutMs);
      const onSnap = (snap: WindowsSmtcNowPlaying) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(snap);
      };
      this.pendingQueryResolvers.push(onSnap);
      if (!this.requestRefresh()) {
        clearTimeout(timer);
        this.pendingQueryResolvers = this.pendingQueryResolvers.filter((r) => r !== onSnap);
        void getWindowsSmtcNowPlaying().then(resolve);
      }
    });
  }

  sendCommand(action: SmtcCommandAction): Promise<{ success: boolean; error?: string }> {
    if (this.isRunning() && this.child?.stdin?.writable) {
      try {
        this.child.stdin.write(`CMD:${action}\n`);
        return Promise.resolve({ success: true });
      } catch {}
    }
    return sendWindowsSmtcCommand(action);
  }

  stop(): void {
    this.startEpoch++;
    this.stopping = true;
    this.starting = false;
    this.resetCircuitBreaker();
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const proc = this.child;
    this.child = null;
    this.stdoutBuffer = "";
    this.flushPendingQueries(parseSmtcJsonOutput(""));
    if (proc && !proc.killed) {
      try {
        if (proc.stdin?.writable) {
          proc.stdin.write("EXIT\n");
          proc.stdin.end();
        }
      } catch {}
      const killTimer = setTimeout(() => {
        try {
          if (!proc.killed && proc.exitCode === null) {
            proc.kill();
          }
        } catch {}
      }, 350);
      killTimer.unref?.();
    }
  }

  private flushPendingQueries(snap: WindowsSmtcNowPlaying): void {
    if (this.pendingQueryResolvers.length === 0) return;
    const list = this.pendingQueryResolvers;
    this.pendingQueryResolvers = [];
    for (const fn of list) {
      try {
        fn(snap);
      } catch {}
    }
  }
}

export const persistentSmtcWatcher = new PersistentSmtcWatcher();
