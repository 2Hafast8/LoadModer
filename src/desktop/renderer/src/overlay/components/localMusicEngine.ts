export interface LocalTrackItem {
  id: string;
  filePath: string;
  fileName: string;
  title: string;
  artist: string;
  ext: string;
  sizeBytes: number;
  folderName: string;
}

export interface LocalMusicSnapshot {
  tracks: LocalTrackItem[];
  currentIndex: number;
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  autoMuteGameMusic: boolean;
  error: string | null;
}

type Listener = (snap: LocalMusicSnapshot) => void;

/**
 * Persistent lightweight streaming <audio> controller backed by `loadmoder-media://` HTTP 206 streams.
 * Keeps audio playing across Overlay close/tab switches while using ~1-2 MB RAM (never buffers full files).
 */
class LocalMusicEngine {
  private audio: HTMLAudioElement | null = null;
  private tracks: LocalTrackItem[] = [];
  private currentIndex = -1;
  private playing = false;
  private currentTime = 0;
  private duration = 0;
  private volume = 0.7;
  private shuffle = false;
  private repeatMode: 'off' | 'all' | 'one' = 'all';
  private autoMuteGameMusic = true;
  private error: string | null = null;
  private listeners = new Set<Listener>();
  private lastReportedPlaying = false;

  private ensureAudio(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const el = new Audio();
    el.preload = 'metadata';
    el.volume = this.volume;

    el.addEventListener('timeupdate', () => {
      this.currentTime = Number.isFinite(el.currentTime) ? el.currentTime : 0;
      this.emit();
    });
    el.addEventListener('loadedmetadata', () => {
      this.duration = Number.isFinite(el.duration) ? el.duration : 0;
      this.emit();
    });
    el.addEventListener('play', () => {
      this.playing = true;
      this.error = null;
      this.syncMainPlaybackState(true);
      this.emit();
    });
    el.addEventListener('pause', () => {
      this.playing = false;
      this.syncMainPlaybackState(false);
      this.emit();
    });
    el.addEventListener('ended', () => {
      this.handleEnded();
    });
    el.addEventListener('error', () => {
      this.playing = false;
      this.error = 'Failed to decode audio stream';
      this.syncMainPlaybackState(false);
      this.emit();
    });

    this.audio = el;
    return el;
  }

  private syncMainPlaybackState(playing: boolean): void {
    if (this.lastReportedPlaying === playing) return;
    this.lastReportedPlaying = playing;
    try {
      void window.api?.socialHub?.setMusicPlaybackState(playing, this.autoMuteGameMusic);
    } catch {}
  }

  getSnapshot(): LocalMusicSnapshot {
    return {
      tracks: this.tracks,
      currentIndex: this.currentIndex,
      playing: this.playing,
      currentTime: this.currentTime,
      duration: this.duration,
      volume: this.volume,
      shuffle: this.shuffle,
      repeatMode: this.repeatMode,
      autoMuteGameMusic: this.autoMuteGameMusic,
      error: this.error,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {}
    }
  }

  hydrateSettings(settings: {
    volume?: number;
    shuffle?: boolean;
    repeatMode?: 'off' | 'all' | 'one';
    autoMuteGameMusic?: boolean;
  }): void {
    if (typeof settings.volume === 'number' && Number.isFinite(settings.volume)) {
      this.volume = Math.max(0, Math.min(1, settings.volume));
      if (this.audio) this.audio.volume = this.volume;
    }
    if (typeof settings.shuffle === 'boolean') this.shuffle = settings.shuffle;
    if (settings.repeatMode === 'off' || settings.repeatMode === 'all' || settings.repeatMode === 'one') {
      this.repeatMode = settings.repeatMode;
    }
    if (typeof settings.autoMuteGameMusic === 'boolean') {
      const changed = this.autoMuteGameMusic !== settings.autoMuteGameMusic;
      this.autoMuteGameMusic = settings.autoMuteGameMusic;
      if (changed && this.playing) {
        try {
          void window.api?.socialHub?.setMusicPlaybackState(true, this.autoMuteGameMusic);
        } catch {}
      }
    }
    this.emit();
  }

  setTracks(tracks: LocalTrackItem[]): void {
    const prevId = this.currentIndex >= 0 ? this.tracks[this.currentIndex]?.id : null;
    this.tracks = tracks;
    if (prevId) {
      const nextIdx = tracks.findIndex((t) => t.id === prevId);
      this.currentIndex = nextIdx;
      if (nextIdx === -1) {
        if (this.audio) {
          this.audio.pause();
          this.audio.removeAttribute('src');
          this.audio.load();
        }
        this.playing = false;
        this.currentTime = 0;
        this.duration = 0;
        this.syncMainPlaybackState(false);
      }
    } else if (this.currentIndex >= tracks.length) {
      this.currentIndex = -1;
    }
    this.emit();
  }

  playTrackAt(index: number): void {
    if (index < 0 || index >= this.tracks.length) return;
    const track = this.tracks[index];
    const el = this.ensureAudio();
    this.currentIndex = index;
    this.currentTime = 0;
    this.duration = 0;
    this.error = null;
    el.src = `loadmoder-media://track?path=${encodeURIComponent(track.filePath)}`;
    el.volume = this.volume;
    void el.play().catch((err) => {
      this.error = err?.message || 'Unable to start audio playback';
      this.playing = false;
      this.syncMainPlaybackState(false);
      this.emit();
    });
    this.emit();
  }

  togglePlayPause(): void {
    if (this.tracks.length === 0) return;
    if (this.currentIndex < 0) {
      this.playTrackAt(0);
      return;
    }
    const el = this.ensureAudio();
    if (this.playing) {
      el.pause();
    } else {
      if (!el.src) {
        this.playTrackAt(this.currentIndex);
        return;
      }
      void el.play().catch(() => {});
    }
  }

  stop(): void {
    if (this.audio) {
      this.audio.pause();
      this.audio.currentTime = 0;
    }
    this.playing = false;
    this.currentTime = 0;
    this.syncMainPlaybackState(false);
    this.emit();
  }

  next(): void {
    if (this.tracks.length === 0) return;
    if (this.shuffle && this.tracks.length > 1) {
      let nextIdx = this.currentIndex;
      while (nextIdx === this.currentIndex) {
        nextIdx = Math.floor(Math.random() * this.tracks.length);
      }
      this.playTrackAt(nextIdx);
      return;
    }
    const nextIdx = this.currentIndex + 1;
    if (nextIdx < this.tracks.length) {
      this.playTrackAt(nextIdx);
    } else if (this.repeatMode === 'all') {
      this.playTrackAt(0);
    } else {
      this.stop();
    }
  }

  previous(): void {
    if (this.tracks.length === 0) return;
    if (this.audio && this.audio.currentTime > 3) {
      this.audio.currentTime = 0;
      this.currentTime = 0;
      this.emit();
      return;
    }
    const prevIdx = this.currentIndex > 0 ? this.currentIndex - 1 : this.tracks.length - 1;
    this.playTrackAt(prevIdx);
  }

  seek(seconds: number): void {
    if (!this.audio || !Number.isFinite(seconds)) return;
    const clamped = Math.max(0, Math.min(this.duration || 0, seconds));
    this.audio.currentTime = clamped;
    this.currentTime = clamped;
    this.emit();
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.volume = clamped;
    if (this.audio) this.audio.volume = clamped;
    this.emit();
  }

  private handleEnded(): void {
    if (this.repeatMode === 'one' && this.currentIndex >= 0) {
      this.playTrackAt(this.currentIndex);
      return;
    }
    this.next();
  }
}

export const localMusicEngine = new LocalMusicEngine();
