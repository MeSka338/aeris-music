import type { AudioEngine } from "./AudioEngine";
import type { AudioTrack } from "./types";

export function registerMediaControls(
  engine: AudioEngine,
  options: {
    resolveArtwork?: (track: AudioTrack) => Promise<MediaImage[]>;
  } = {},
): () => void {
  // Native iOS owns the audio session, lock screen metadata and remote commands.
  // Registering WebView handlers as well would create a competing paused session.
  if (engine.usesNativeAudio) return () => {};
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
  const registered = new Set<MediaSessionAction>();

  const registerActions = () => {
    if (!session) return;
    // iOS uses the same two button slots for seeking and track navigation.
    for (const action of ["seekbackward", "seekforward"] as const) {
      try {
        session.setActionHandler(action, null);
      } catch {
        /* Unsupported action. */
      }
    }
    for (const [action, handler] of Object.entries(actions)) {
      try {
        session.setActionHandler(action as MediaSessionAction, () =>
          run(handler),
        );
        registered.add(action as MediaSessionAction);
      } catch {
        // Some WebViews expose Media Session but only support a subset of actions.
      }
    }
    try {
      session.setActionHandler("seekto", ({ seekTime }) => {
        if (seekTime !== undefined && Number.isFinite(seekTime)) {
          engine.seek(
            Math.max(0, Math.min(seekTime, engine.getState().duration)),
          );
        }
      });
      registered.add("seekto");
    } catch {
      /* Unsupported action. */
    }
  };
  registerActions();

  let metadataKey = "";
  let playbackState = "";
  let disposed = false;
  const unsubscribe = engine.subscribe((state) => {
    if (!session) return;
    session.playbackState = state.trackName
      ? state.isPlaying
        ? "playing"
        : "paused"
      : "none";
    if (playbackState !== session.playbackState) {
      playbackState = session.playbackState;
      // Loading a new audio source can reset the WebView's default controls.
      registerActions();
    }
    try {
      if (state.duration > 0) {
        session.setPositionState?.({
          duration: state.duration,
          position: Math.max(0, Math.min(state.currentTime, state.duration)),
          playbackRate: 1,
        });
      } else {
        session.setPositionState?.();
      }
    } catch {
      /* Older WebViews may reject position updates. */
    }
    const track = engine.getCurrentTrack();
    const metadata = track
      ? {
          title: state.trackName ?? track.title,
          artist: track.artist ?? "",
          album: track.album ?? "",
          artwork: [] as MediaImage[],
        }
      : null;
    const key = JSON.stringify([track?.id, track?.coverFileName, metadata]);
    if (key !== metadataKey && typeof MediaMetadata !== "undefined") {
      session.metadata = metadata ? new MediaMetadata(metadata) : null;
      registerActions();
      metadataKey = key;
      if (track && metadata && options.resolveArtwork) {
        void options
          .resolveArtwork(track)
          .then((artwork) => {
            // A slow cover load must not overwrite the next track or a closed player.
            if (!disposed && metadataKey === key) {
              session.metadata = new MediaMetadata({ ...metadata, artwork });
              registerActions();
            }
          })
          .catch((error) => console.error("Media artwork failed:", error));
      }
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
    disposed = true;
    window.removeEventListener("keydown", onKeyDown);
    unsubscribe();
    for (const action of registered) session.setActionHandler(action, null);
    if (session) {
      session.metadata = null;
      session.playbackState = "none";
    }
  };
}
