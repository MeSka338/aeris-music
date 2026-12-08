import type {
  NativeAudioBridge,
  NativeAudioSnapshot,
  NativeAudioCommand,
} from "./nativeAudio";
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

export type AudioCommandError = { action: string; cause: unknown };

export class AudioEngine {
  private disposed = false;
  private disposal?: Promise<void>;
  private unsubscribeNative?: () => void;
  private unsubscribeNativeErrors?: () => void;
  private errorListeners = new Set<(error: AudioCommandError) => void>();
  private subscribers = new Set<() => void>();
  private mediaListeners = new Map<HTMLAudioElement, () => void>();
  private playbackGeneration = 0;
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
    revision: 0,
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
    const unsubscribe = native?.subscribe((state) => {
      if (this.disposed) return;
      this.nativeState = state;
      this.queueIndex = this.queue.findIndex((track) => track.id === state.id);
      this.trackName = this.getCurrentTrack()?.title ?? null;
      this.repeatMode = state.repeatMode;
      this.events.dispatchEvent(new Event("nativechange"));
    });
    if (unsubscribe) this.unsubscribeNative = unsubscribe;
    this.unsubscribeNativeErrors = native?.subscribeErrors?.((cause) =>
      this.reportError("state", cause),
    );
  }

  get usesNativeAudio() {
    return Boolean(this.native);
  }

  subscribeErrors(listener: (error: AudioCommandError) => void) {
    if (this.disposed) return () => {};
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  private reportError(action: string, cause: unknown) {
    if (this.disposed) return;
    const failure = { action, cause };
    if (!this.errorListeners.size)
      console.error("Audio command failed:", failure);
    for (const listener of this.errorListeners) listener(failure);
  }

  private nativeCommand(...command: NativeAudioCommand) {
    const [action] = command;
    const request = Promise.resolve()
      .then(() => {
        if (this.disposed) throw new Error("Audio engine is disposed");
        return this.native!.command(...command);
      })
      .catch((cause) => {
        this.reportError(action, cause);
        throw cause;
      });
    // Legacy void callbacks may ignore the result; awaiters still see rejection.
    void request.catch(() => {});
    return request;
  }

  private syncNativeQueue() {
    if (this.native) return this.nativeCommand("queue", { tracks: this.queue });
  }

  private configureAudio(audio: HTMLAudioElement) {
    audio.crossOrigin = "anonymous";
    audio.preload = "auto";
    const listeners = this.mediaEvents.map((event) => {
      const listener = () => {
        if (this.disposed || audio !== this.audio || this.switching) return;
        this.events.dispatchEvent(new Event(event));
        if (event === "ended") void this.handleTrackEnded().catch(() => {});
      };
      audio.addEventListener(event, listener);
      return () => audio.removeEventListener(event, listener);
    });
    this.mediaListeners.set(audio, () =>
      listeners.forEach((remove) => remove()),
    );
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
    this.mediaListeners.get(audio)?.();
    this.mediaListeners.delete(audio);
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
    if (this.disposed) return;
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
    if (this.disposed) return;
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

  // Apply one accepted library snapshot without restarting an immutable active file.
  reconcileLibrary(tracks: AudioTrack[]) {
    if (this.disposed || !this.queue.length) return;
    const currentId = this.getCurrentTrack()?.id;
    const byId = new Map(tracks.map((track) => [track.id, track]));
    const reconcile = (queue: AudioTrack[]) =>
      queue.flatMap((queued) => {
        const track = byId.get(queued.id);
        return track ? [{ ...queued, ...track }] : [];
      });
    this.queue = reconcile(this.queue);
    this.originalQueue = reconcile(this.originalQueue);
    this.queueIndex = this.queue.findIndex((track) => track.id === currentId);
    this.trackName = this.getCurrentTrack()?.title ?? null;
    if (currentId && this.queueIndex === -1 && !this.native) {
      ++this.playbackGeneration;
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
      this.activeSrc = null;
    }
    this.prepareNeighbors();
    const result = this.syncNativeQueue();
    this.events.dispatchEvent(new Event("trackchange"));
    return result;
  }

  loadUrl(url: string, title: string): void {
    if (this.disposed) return;
    ++this.playbackGeneration;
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

  private async startPlayback() {
    if (this.disposed) return;
    const request = ++this.playbackGeneration;
    const audio = this.audio;
    try {
      if (this.volumeContext?.state === "suspended")
        await this.volumeContext.resume();
      if (this.disposed || request !== this.playbackGeneration) return;
      await audio.play();
    } catch (cause) {
      if (this.disposed || request !== this.playbackGeneration) return;
      throw cause;
    }
  }

  async play() {
    if (this.disposed) return;
    if (this.native) return this.nativeCommand("play");
    try {
      await this.startPlayback();
    } catch (cause) {
      this.reportError("play", cause);
      throw cause;
    }
  }

  async playTrack(id: string): Promise<void> {
    if (this.disposed) return;
    const index = this.queue.findIndex((track) => track.id === id);

    if (index === -1) return;

    if (this.native)
      return this.nativeCommand("playTrack", { id, tracks: this.queue });
    this.queueIndex = index;

    const track = this.queue[index];

    this.loadUrl(track.src, track.title);

    const selectedAudio = this.audio;
    const playing = this.startPlayback();
    this.prepareNeighbors();
    try {
      await playing;
    } catch (error) {
      // Rapid skips abort the old play promise; that is not a playback error.
      if (this.disposed || selectedAudio !== this.audio) return;
      this.reportError("playTrack", error);
      throw error;
    }
  }

  toggleShuffle() {
    if (this.disposed) return;
    const currentTrack = this.getCurrentTrack();

    this.isShuffle = !this.isShuffle;

    this.queue = this.buildQueue(this.originalQueue, currentTrack?.id);

    this.queueIndex = this.queue.findIndex(
      (track) => track.id === currentTrack?.id,
    );

    this.prepareNeighbors();
    const result = this.syncNativeQueue();
    this.events.dispatchEvent(new Event("shufflechange"));
    return result;
  }

  pause() {
    if (this.disposed) return;
    if (this.native) return this.nativeCommand("pause");
    ++this.playbackGeneration;
    this.audio.pause();
  }

  stop() {
    if (this.disposed) return;
    if (this.native) {
      const request = this.nativeCommand("pause").then(() =>
        this.nativeCommand("seek", { time: 0 }),
      );
      void request.catch(() => {});
      return request;
    }
    this.pause();
    this.audio.currentTime = 0;
  }

  repeat() {
    return this.seek(0);
  }

  async next(): Promise<void> {
    if (this.disposed) return;
    if (this.native) return this.nativeCommand("next");
    const nextIndex = this.queueIndex + 1;

    if (nextIndex >= this.queue.length) return;

    await this.playTrack(this.queue[nextIndex].id);
  }

  async previous(): Promise<void> {
    if (this.disposed) return;
    if (this.native) return this.nativeCommand("previous");
    const previousIndex = this.queueIndex - 1;

    if (previousIndex < 0) return;

    await this.playTrack(this.queue[previousIndex].id);
  }

  seek(time: number) {
    if (!this.disposed && Number.isFinite(time)) {
      if (this.native) {
        return this.nativeCommand("seek", { time });
      }
      this.audio.currentTime = time;
    }
  }

  toggleMute() {
    if (this.disposed) return;
    if (this.native) {
      return this.nativeCommand("mute");
    }
    this.audio.muted = !this.audio.muted;
  }

  setVolume(volume: number) {
    if (this.disposed || !Number.isFinite(volume)) return;
    const next = Math.max(0, Math.min(1, volume));
    if (this.native) {
      return this.nativeCommand("volume", { value: next });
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
        void this.volumeContext
          .resume()
          .catch((cause) => this.reportError("volume", cause));
    }
    // Some webviews do not emit volumechange for programmatic assignments.
    this.events.dispatchEvent(new Event("volumechange"));
  }

  setQueue(tracks: AudioTrack[], selectedId: string): void {
    if (this.disposed) return;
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

  setRepeatMode(mode: RepeatMode) {
    if (this.disposed) return;
    if (this.native) {
      return this.nativeCommand("repeat", { mode });
    }
    this.repeatMode = mode;

    this.events.dispatchEvent(new Event("repeatchange"));
  }

  removeFromQueue(id: string): void {
    if (this.disposed) return;
    this.originalQueue = this.originalQueue.filter((track) => track.id !== id);

    const index = this.queue.findIndex((track) => track.id === id);

    if (index === -1) return;

    this.queue.splice(index, 1);

    if (index === this.queueIndex) {
      ++this.playbackGeneration;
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
    if (this.disposed) {
      callback(this.getState());
      return () => {};
    }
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

    const unsubscribe = () => {
      events.forEach((event) => this.events.removeEventListener(event, update));
      this.subscribers.delete(unsubscribe);
    };
    this.subscribers.add(unsubscribe);
    update();
    return unsubscribe;
  }

  destroy(): Promise<void> {
    if (this.disposal) return this.disposal;
    if (this.disposed) return Promise.resolve();
    this.disposed = true;
    this.unsubscribeNative?.();
    this.unsubscribeNativeErrors?.();
    this.clearPrepared();
    this.audio.pause();
    this.releaseAudio(this.audio);
    for (const remove of this.mediaListeners.values()) remove();
    this.mediaListeners.clear();
    const context = this.volumeContext;
    this.volumeContext = null;
    this.volumeGain = null;
    this.queue = [];
    this.originalQueue = [];
    this.queueIndex = -1;
    this.trackName = null;
    this.activeSrc = null;
    this.nativeState = {
      ...this.nativeState,
      id: null,
      isPlaying: false,
      currentTime: 0,
    };
    this.events.dispatchEvent(new Event("trackchange"));
    for (const unsubscribe of this.subscribers) unsubscribe();
    this.errorListeners.clear();
    // Stop the owned backend before closing its command/event bridge.
    const stop = Promise.resolve().then(() => this.native?.command("stop"));
    this.disposal = Promise.all([
      stop
        .catch((cause) => console.error("Audio stop failed:", cause))
        .finally(() => this.native?.dispose?.()),
      context?.close(),
    ])
      .then(() => {})
      .catch((cause) => console.error("Audio disposal failed:", cause));
    return this.disposal;
  }
}
