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
  private trackName: string | null = null;
  private queue: AudioTrack[] = [];
  private queueIndex: number = -1;
  private repeatMode: RepeatMode = "off";
  private isShuffle: boolean = false;
  private originalQueue: AudioTrack[] = [];

  constructor() {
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

    const isLastTrack = this.queueIndex === this.queue.length - 1;

    if (this.repeatMode === "all" && isLastTrack) {
      const firstTrack = this.queue[0];

      if (firstTrack) {
        await this.playTrack(firstTrack.id);
      }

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

  loadUrl(url: string, title: string): void {
    this.audio.pause();
    this.trackName = title;
    this.audio.src = url;
    this.audio.load();

    this.audio.dispatchEvent(new Event("trackchange"));
  }

  async play() {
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

    if (this.isShuffle) {
      const remainingTracks = this.originalQueue.filter(
        (track) => track.id !== currentTrack?.id,
      );

      const shuffled = this.shuffleQueue(remainingTracks);

      this.queue = currentTrack ? [currentTrack, ...shuffled] : shuffled;
    } else {
      this.queue = [...this.originalQueue];
    }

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
    this.audio.volume = Math.max(0, Math.min(1, volume));
  }

  setQueue(tracks: AudioTrack[], selectedId: string): void {
    this.originalQueue = [...tracks];

    if (this.isShuffle) {
      const selected = tracks.find((track) => track.id === selectedId);

      const remaining = tracks.filter((track) => track.id !== selectedId);

      this.queue = selected
        ? [selected, ...this.shuffleQueue(remaining)]
        : this.shuffleQueue(remaining);
    } else {
      this.queue = [...tracks];
    }

    this.queueIndex = -1;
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
  }

  getState(): AudioState {
    return {
      isPlaying: !this.audio.paused,
      currentTime: this.audio.currentTime,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
      isMuted: this.audio.muted,
      volume: this.audio.volume,
      trackName: this.trackName,
      repeatMode: this.repeatMode,
      isShuffle: this.isShuffle,
    };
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
