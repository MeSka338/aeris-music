import type { NativeAudioBridge, NativeAudioSnapshot } from "./nativeAudio";
import type { Track } from "../types";
import type { AudioTrack, RepeatMode } from "./types";

export type AudioState = {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isMuted: boolean;
  volume: number;
  trackName: string | null;
  repeatMode: RepeatMode;
  isShuffle: boolean;
};

export class AudioEngine {
  private audio = new Audio();
  private events = new EventTarget();
  private switching = false;
  private prepared = new Map<string, HTMLAudioElement>();
  private sources = new WeakMap<
    HTMLAudioElement,
    MediaElementAudioSourceNode
  >();
  private activeSrc: string | null = null;
  private readonly mediaEvents = [
    "play",
    "pause",
    "timeupdate",
    "loadedmetadata",
    "durationchange",
    "seeked",
    "ended",
    "volumechange",
  ];

  private volumeContext: AudioContext | null = null;
  private volumeGain: GainNode | null = null;
  private trackName: string | null = null;
  private queue: AudioTrack[] = [];
  private queueIndex: number = -1;
  private repeatMode: RepeatMode = "off";
  private isShuffle: boolean = false;
  private originalQueue: AudioTrack[] = [];

  private nativeState: NativeAudioSnapshot = {
    id: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 1,
    isMuted: false,
    repeatMode: "off",
  };

  constructor(private native?: NativeAudioBridge) {
    this.configureAudio(this.audio);
    native?.subscribe((state) => {
      this.nativeState = state;
      this.queueIndex = this.queue.findIndex((track) => track.id === state.id);
      this.trackName = this.getCurrentTrack()?.title ?? null;
      this.repeatMode = state.repeatMode;
      this.events.dispatchEvent(new Event("nativechange"));
    });
  }

  get usesNativeAudio() {
    return Boolean(this.native);
  }

  private nativeCommand(action: string, payload?: Record<string, unknown>) {
    return this.native!.command(action, payload);
  }

  private syncNativeQueue() {
    if (this.native)
      void this.nativeCommand("queue", { tracks: this.queue }).catch(
        console.error,
      );
  }

  private configureAudio(audio: HTMLAudioElement) {
    audio.crossOrigin = "anonymous";
    audio.preload = "auto";
    for (const event of this.mediaEvents) {
      audio.addEventListener(event, () => {
        if (audio !== this.audio || this.switching) return;
        this.events.dispatchEvent(new Event(event));
        if (event === "ended") void this.handleTrackEnded();
      });
    }
  }

  private connectVolume(audio: HTMLAudioElement) {
    if (!this.volumeContext || !this.volumeGain || this.sources.has(audio))
      return;
    const source = this.volumeContext.createMediaElementSource(audio);
    source.connect(this.volumeGain);
    this.sources.set(audio, source);
    audio.volume = 1;
  }

  private prepareNeighbors() {
    if (this.native) return;
    const neighbors = [
      this.queue[this.queueIndex + 1],
      this.queue[this.queueIndex - 1],
    ].filter(Boolean);
    const wanted = new Set(neighbors.map((track) => track.src));
    for (const [src, audio] of this.prepared) {
      if (!wanted.has(src)) {
        this.releaseAudio(audio);
        this.prepared.delete(src);
      }
    }
    for (const track of neighbors) {
      if (this.prepared.has(track.src)) continue;
      const audio = new Audio();
      this.configureAudio(audio);
      audio.src = track.src;
      this.prepared.set(track.src, audio);
    }
  }

  private releaseAudio(audio: HTMLAudioElement) {
    this.sources.get(audio)?.disconnect();
    this.sources.delete(audio);
    audio.removeAttribute("src");
    audio.load();
  }

  private clearPrepared() {
    for (const audio of this.prepared.values()) {
      this.releaseAudio(audio);
    }
    this.prepared.clear();
  }

  private async handleTrackEnded(): Promise<void> {
    if (this.repeatMode === "one") {
      this.audio.currentTime = 0;
      await this.play();
      return;
    }

    await this.next();
  }

  private shuffleQueue(tracks: AudioTrack[]): AudioTrack[] {
    const shuffled = [...tracks];

    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));

      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    return shuffled;
  }

  updateTrackTitle(id: string, title: string): void {
    this.queue = this.queue.map((track) =>
      track.id === id ? { ...track, title } : track,
    );

    this.originalQueue = this.originalQueue.map((track) =>
      track.id === id ? { ...track, title } : track,
    );

    if (this.getCurrentTrack()?.id === id) {
      this.trackName = title;

      this.events.dispatchEvent(new Event("trackchange"));
    }
  }

  updateTrackMetadata(updated: Track, src?: string): void {
    const update = (track: AudioTrack) =>
      track.id === updated.id
        ? { ...track, ...updated, ...(src ? { src } : {}) }
        : track;
    this.queue = this.queue.map(update);
    this.originalQueue = this.originalQueue.map(update);
    if (this.getCurrentTrack()?.id === updated.id) {
      this.trackName = updated.title;
      this.events.dispatchEvent(new Event("trackchange"));
    }
    this.syncNativeQueue();
    this.events.dispatchEvent(new Event("queuechange"));
  }

  loadUrl(url: string, title: string): void {
    this.switching = true;
    const previous = this.audio;
    const previousSrc = this.activeSrc;
    const prepared = this.prepared.get(url);
    const volume = previous.volume;
    const muted = previous.muted;
    // Select the warm element before pausing the old one: its pause event must
    // never publish the new track with the old track's metadata/artwork.
    if (prepared) {
      this.prepared.delete(url);
      this.audio = prepared;
    }
    previous.pause();
    this.trackName = title;
    this.activeSrc = url;
    this.audio.volume = volume;
    this.audio.muted = muted;
    this.connectVolume(this.audio);
    if (!prepared) {
      this.audio.src = url;
      this.audio.load();
    } else {
      if (this.audio.currentTime > 0) this.audio.currentTime = 0;
      if (previousSrc) this.prepared.set(previousSrc, previous);
    }
    this.switching = false;
    this.events.dispatchEvent(new Event("trackchange"));
  }

  async play() {
    if (this.native) return this.nativeCommand("play");
    if (this.volumeContext?.state === "suspended") {
      await this.volumeContext.resume();
    }
    await this.audio.play();
  }

  async playTrack(id: string): Promise<void> {
    const index = this.queue.findIndex((track) => track.id === id);

    if (index === -1) return;

    if (this.native)
      return this.nativeCommand("playTrack", { id, tracks: this.queue });
    this.queueIndex = index;

    const track = this.queue[index];

    this.loadUrl(track.src, track.title);

    const selectedAudio = this.audio;
    const playing = this.play();
    this.prepareNeighbors();
    try {
      await playing;
    } catch (error) {
      // Rapid skips abort the old play promise; that is not a playback error.
      if (selectedAudio !== this.audio) return;
      throw error;
    }
  }

  toggleShuffle(): void {
    const currentTrack = this.getCurrentTrack();

    this.isShuffle = !this.isShuffle;

    this.queue = this.buildQueue(this.originalQueue, currentTrack?.id);

    this.queueIndex = this.queue.findIndex(
      (track) => track.id === currentTrack?.id,
    );

    this.prepareNeighbors();
    this.syncNativeQueue();
    this.events.dispatchEvent(new Event("shufflechange"));
  }

  pause() {
    if (this.native) return this.nativeCommand("pause");
    this.audio.pause();
  }

  stop() {
    if (this.native) {
      void this.nativeCommand("pause")
        .then(() => this.nativeCommand("seek", { time: 0 }))
        .catch(console.error);
      return;
    }
    this.audio.pause();
    this.audio.currentTime = 0;
  }

  repeat() {
    if (this.native) {
      void this.nativeCommand("seek", { time: 0 }).catch(console.error);
      return;
    }
    this.audio.currentTime = 0;
  }

  async next(): Promise<void> {
    if (this.native) return this.nativeCommand("next");
    const nextIndex = this.queueIndex + 1;

    if (nextIndex >= this.queue.length) return;

    await this.playTrack(this.queue[nextIndex].id);
  }

  async previous(): Promise<void> {
    if (this.native) return this.nativeCommand("previous");
    const previousIndex = this.queueIndex - 1;

    if (previousIndex < 0) return;

    await this.playTrack(this.queue[previousIndex].id);
  }

  seek(time: number) {
    if (Number.isFinite(time)) {
      if (this.native) {
        void this.nativeCommand("seek", { time }).catch(console.error);
        return;
      }
      this.audio.currentTime = time;
    }
  }

  toggleMute() {
    if (this.native) {
      void this.nativeCommand("mute").catch(console.error);
      return;
    }
    this.audio.muted = !this.audio.muted;
  }

  setVolume(volume: number) {
    if (!Number.isFinite(volume)) return;
    const next = Math.max(0, Math.min(1, volume));
    if (this.native) {
      void this.nativeCommand("volume", { value: next }).catch(console.error);
      return;
    }
    if (!this.volumeGain) {
      this.audio.volume = next;
      // iOS may accept media.volume without changing the audible level.
      // iPadOS can also identify itself as a Mac when using desktop mode.
      const isIOS =
        typeof navigator !== "undefined" &&
        (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
          (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
      if (
        (isIOS || Math.abs(this.audio.volume - next) > 0.001) &&
        typeof AudioContext !== "undefined"
      ) {
        const context = new AudioContext();
        try {
          const gain = context.createGain();
          const source = context.createMediaElementSource(this.audio);
          gain.gain.value = next;
          source.connect(gain);
          this.sources.set(this.audio, source);
          gain.connect(context.destination);
          this.volumeContext = context;
          this.volumeGain = gain;
          this.audio.volume = 1;
        } catch {
          void context.close();
        }
      }
    }
    if (this.volumeGain && this.volumeContext) {
      this.volumeGain.gain.value = next;
      if (this.volumeContext.state === "suspended")
        void this.volumeContext.resume().catch(() => {});
    }
    // Some webviews do not emit volumechange for programmatic assignments.
    this.events.dispatchEvent(new Event("volumechange"));
  }

  setQueue(tracks: AudioTrack[], selectedId: string): void {
    const available = new Set(tracks.map((track) => track.src));
    for (const [src, audio] of this.prepared) {
      if (!available.has(src)) {
        this.releaseAudio(audio);
        this.prepared.delete(src);
      }
    }
    this.originalQueue = [...tracks];

    this.queue = this.buildQueue(tracks, selectedId);

    this.queueIndex = -1;
  }

  private buildQueue(tracks: AudioTrack[], selectedId?: string): AudioTrack[] {
    if (!this.isShuffle) return [...tracks];
    const selected = tracks.find((track) => track.id === selectedId);
    const remaining = this.shuffleQueue(
      tracks.filter((track) => track.id !== selectedId),
    );
    return selected ? [selected, ...remaining] : remaining;
  }

  setRepeatMode(mode: RepeatMode): void {
    if (this.native) {
      void this.nativeCommand("repeat", { mode }).catch(console.error);
      return;
    }
    this.repeatMode = mode;

    this.events.dispatchEvent(new Event("repeatchange"));
  }

  removeFromQueue(id: string): void {
    this.originalQueue = this.originalQueue.filter((track) => track.id !== id);

    const index = this.queue.findIndex((track) => track.id === id);

    if (index === -1) return;

    this.queue.splice(index, 1);

    if (index === this.queueIndex) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();

      this.queueIndex = -1;
      this.trackName = null;

      this.events.dispatchEvent(new Event("trackchange"));
    } else if (index < this.queueIndex) {
      this.queueIndex--;
    }
    this.prepareNeighbors();
    this.syncNativeQueue();
    this.events.dispatchEvent(new Event("queuechange"));
  }

  getState(): AudioState {
    if (this.native)
      return {
        ...this.nativeState,
        trackName: this.trackName,
        isShuffle: this.isShuffle,
        repeatMode: this.repeatMode,
      };
    return {
      isPlaying: !this.audio.paused,
      currentTime: this.audio.currentTime,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
      isMuted: this.audio.muted,
      volume: this.volumeGain?.gain.value ?? this.audio.volume,
      trackName: this.trackName,
      repeatMode: this.repeatMode,
      isShuffle: this.isShuffle,
    };
  }

  getQueue(): AudioTrack[] {
    return [...this.queue];
  }

  getCurrentTrack() {
    return this.queue[this.queueIndex] || null;
  }

  subscribe(callback: (state: AudioState) => void) {
    const update = () => callback(this.getState());

    const events = [
      "play",
      "pause",
      "timeupdate",
      "loadedmetadata",
      "durationchange",
      "seeked",
      "ended",
      "volumechange",
      "trackchange",
      "nativechange",
      "repeatchange",
      "shufflechange",
      "queuechange",
    ];

    events.forEach((event) => {
      this.events.addEventListener(event, update);
    });

    update();

    return () => {
      events.forEach((event) => {
        this.events.removeEventListener(event, update);
      });
    };
  }

  destroy() {
    if (this.native) void this.nativeCommand("stop").catch(console.error);
    this.clearPrepared();
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();

    this.queue = [];
    this.originalQueue = [];
    this.queueIndex = -1;
    this.trackName = null;
    this.activeSrc = null;

    this.events.dispatchEvent(new Event("trackchange"));
  }
}
