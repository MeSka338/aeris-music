import type { AudioEngine } from "./AudioEngine";

export function registerMediaControls(engine: AudioEngine): () => void {
  const session = navigator.mediaSession;
  const run = (action: () => void | Promise<void>) => {
    void Promise.resolve()
      .then(action)
      .catch((error) => {
        console.error("Media control failed:", error);
      });
  };
  const actions = {
    nexttrack: () => engine.next(),
    previoustrack: () => engine.previous(),
    play: () => engine.play(),
    pause: () => engine.pause(),
  } satisfies Partial<Record<MediaSessionAction, () => void | Promise<void>>>;
  const registered: MediaSessionAction[] = [];

  for (const [action, handler] of Object.entries(actions)) {
    if (!session) break;
    try {
      session.setActionHandler(action as MediaSessionAction, () =>
        run(handler),
      );
      registered.push(action as MediaSessionAction);
    } catch {
      // Some WebViews expose Media Session but only support a subset of actions.
    }
  }

  let metadataKey = "";
  const unsubscribe = engine.subscribe((state) => {
    if (!session) return;
    session.playbackState = state.trackName
      ? state.isPlaying
        ? "playing"
        : "paused"
      : "none";
    const track = engine.getCurrentTrack();
    const metadata = track
      ? {
          title: state.trackName ?? track.title,
          artist: track.artist ?? "",
          album: track.album ?? "",
        }
      : null;
    const key = JSON.stringify(metadata);
    if (key !== metadataKey && typeof MediaMetadata !== "undefined") {
      session.metadata = metadata ? new MediaMetadata(metadata) : null;
      metadataKey = key;
    }
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const handler =
      event.key === "MediaTrackNext"
        ? actions.nexttrack
        : event.key === "MediaTrackPrevious"
          ? actions.previoustrack
          : null;
    if (!handler) return;
    event.preventDefault();
    if (!event.repeat) run(handler);
  };
  window.addEventListener("keydown", onKeyDown);

  return () => {
    window.removeEventListener("keydown", onKeyDown);
    unsubscribe();
    for (const action of registered) session.setActionHandler(action, null);
    if (session) {
      session.metadata = null;
      session.playbackState = "none";
    }
  };
}
