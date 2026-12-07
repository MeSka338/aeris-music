import type { Track } from "@/entities/track/model/types";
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
  private volumeContext: AudioContext | null = null;
  private volumeGain: GainNode | null = null;
  private trackName: string | null = null;
  private queue: AudioTrack[] = [];
  private queueIndex: number = -1;
  private repeatMode: RepeatMode = "off";
  private isShuffle: boolean = false;
  private originalQueue: AudioTrack[] = [];

  constructor() {
    // The Web Audio graph needs CORS access to Tauri's asset URLs.
    this.audio.crossOrigin = "anonymous";
    this.audio.addEventListener("ended", () => {
      void this.handleTrackEnded();
    });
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

      this.audio.dispatchEvent(new Event("trackchange"));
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
      this.audio.dispatchEvent(new Event("trackchange"));
    }
    this.audio.dispatchEvent(new Event("queuechange"));
  }

  loadUrl(url: string, title: string): void {
    this.audio.pause();
    this.trackName = title;
    this.audio.src = url;
    this.audio.load();

    this.audio.dispatchEvent(new Event("trackchange"));
  }

  async play() {
    if (this.volumeContext?.state === "suspended") {
      await this.volumeContext.resume();
    }
    await this.audio.play();
  }

  async playTrack(id: string): Promise<void> {
    const index = this.queue.findIndex((track) => track.id === id);

    if (index === -1) return;

    this.queueIndex = index;

    const track = this.queue[index];

    this.loadUrl(track.src, track.title);

    await this.play();
  }

  toggleShuffle(): void {
    const currentTrack = this.getCurrentTrack();

    this.isShuffle = !this.isShuffle;

    this.queue = this.buildQueue(this.originalQueue, currentTrack?.id);

    this.queueIndex = this.queue.findIndex(
      (track) => track.id === currentTrack?.id,
    );

    this.audio.dispatchEvent(new Event("shufflechange"));
  }

  pause() {
    this.audio.pause();
  }

  stop() {
    this.audio.pause();
    this.audio.currentTime = 0;
  }

  repeat() {
    this.audio.currentTime = 0;
  }

  async next(): Promise<void> {
    const nextIndex = this.queueIndex + 1;

    if (nextIndex >= this.queue.length) return;

    await this.playTrack(this.queue[nextIndex].id);
  }

  async previous(): Promise<void> {
    const previousIndex = this.queueIndex - 1;

    if (previousIndex < 0) return;

    await this.playTrack(this.queue[previousIndex].id);
  }

  seek(time: number) {
    if (Number.isFinite(time)) {
      this.audio.currentTime = time;
    }
  }

  toggleMute() {
    this.audio.muted = !this.audio.muted;
  }

  setVolume(volume: number) {
    if (!Number.isFinite(volume)) return;
    const next = Math.max(0, Math.min(1, volume));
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
    this.audio.dispatchEvent(new Event("volumechange"));
  }

  setQueue(tracks: AudioTrack[], selectedId: string): void {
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
    this.repeatMode = mode;

    this.audio.dispatchEvent(new Event("repeatchange"));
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

      this.audio.dispatchEvent(new Event("trackchange"));
    } else if (index < this.queueIndex) {
      this.queueIndex--;
    }
    this.audio.dispatchEvent(new Event("queuechange"));
  }

  getState(): AudioState {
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
      "repeatchange",
      "shufflechange",
      "queuechange",
    ];

    events.forEach((event) => {
      this.audio.addEventListener(event, update);
    });

    update();

    return () => {
      events.forEach((event) => {
        this.audio.removeEventListener(event, update);
      });
    };
  }

  destroy() {
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();

    this.queue = [];
    this.originalQueue = [];
    this.queueIndex = -1;
    this.trackName = null;

    this.audio.dispatchEvent(new Event("trackchange"));
  }
}
