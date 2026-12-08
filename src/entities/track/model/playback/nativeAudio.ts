import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AudioTrack } from "./types";
import type { RepeatMode } from "./types";

export type NativeAudioSnapshot = {
  revision: number;
  id: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  repeatMode: RepeatMode;
};
export type NativeAudioCommand =
  | [
      action:
        "state" | "play" | "pause" | "next" | "previous" | "mute" | "stop",
      payload?: Record<string, never>,
    ]
  | [action: "playTrack", payload: { id: string; tracks: AudioTrack[] }]
  | [action: "queue", payload: { tracks: AudioTrack[] }]
  | [action: "seek", payload: { time: number }]
  | [action: "volume", payload: { value: number }]
  | [action: "repeat", payload: { mode: RepeatMode }];

function isSnapshot(value: unknown): value is NativeAudioSnapshot {
  if (!value || typeof value !== "object") return false;
  const state = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(state.revision) &&
    (state.revision as number) >= 0 &&
    (state.id === null ||
      (typeof state.id === "string" && state.id.length > 0)) &&
    typeof state.isPlaying === "boolean" &&
    typeof state.isMuted === "boolean" &&
    ["currentTime", "duration"].every(
      (key) =>
        typeof state[key] === "number" &&
        Number.isFinite(state[key]) &&
        state[key] >= 0,
    ) &&
    typeof state.volume === "number" &&
    Number.isFinite(state.volume) &&
    state.volume >= 0 &&
    state.volume <= 1 &&
    (state.repeatMode === "off" || state.repeatMode === "one")
  );
}

export type NativeAudioBridge = {
  subscribe: (
    callback: (state: NativeAudioSnapshot) => void,
  ) => (() => void) | void;
  subscribeErrors?: (callback: (cause: unknown) => void) => () => void;
  dispose?: () => Promise<void>;
  command: (...request: NativeAudioCommand) => Promise<void>;
};

export function createNativeAudioBridge(): NativeAudioBridge | undefined {
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isTauri() || !ios) return;
  const listeners = new Set<(state: NativeAudioSnapshot) => void>();
  const errorListeners = new Set<(cause: unknown) => void>();
  let disposed = false;
  let newestRevision = -1;
  const report = (cause: unknown) => {
    if (disposed) return;
    if (!errorListeners.size) console.error(cause);
    for (const listener of errorListeners) listener(cause);
  };
  const receive = (state: unknown) => {
    if (disposed) return;
    if (!isSnapshot(state)) throw new Error("Invalid native audio snapshot");
    const revision = state.revision;
    if (revision <= newestRevision) return;
    newestRevision = revision;
    for (const listener of listeners) listener(state);
  };
  // Subscribe before the first command so the initial playing snapshot isn't lost.
  const ready = listen<NativeAudioSnapshot>(
    "native-audio-state",
    ({ payload }) => {
      try {
        receive(payload);
      } catch (cause) {
        report(cause);
      }
    },
  );
  // Observe early rejection; the next command still receives the registration error.
  void ready.catch(() => {});
  let pending = Promise.resolve();
  const command: NativeAudioBridge["command"] = (
    ...[action, payload = {}]: NativeAudioCommand
  ) => {
    const request = pending
      .catch(() => {})
      .then(async () => {
        await ready;
        if (disposed) throw new Error("Native audio bridge is disposed");
        receive(
          await invoke<NativeAudioSnapshot>("native_audio", {
            action,
            payload,
          }),
        );
      });
    pending = request;
    return request;
  };
  const onVisible = () => {
    if (!disposed && !document.hidden) void command("state").catch(report);
  };
  document.addEventListener("visibilitychange", onVisible);
  let disposal: Promise<void> | undefined;
  return {
    subscribe: (listener) => {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    command,
    subscribeErrors: (listener) => {
      if (disposed) return () => {};
      errorListeners.add(listener);
      return () => {
        errorListeners.delete(listener);
      };
    },
    dispose: () => {
      if (!disposal) {
        disposed = true;
        listeners.clear();
        errorListeners.clear();
        document.removeEventListener("visibilitychange", onVisible);
        disposal = ready.then((unlisten) => unlisten()).catch(() => {});
      }
      return disposal;
    },
  };
}
