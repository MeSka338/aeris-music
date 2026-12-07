import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { RepeatMode } from "./types";

export type NativeAudioSnapshot = {
  revision?: number;
  id: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  repeatMode: RepeatMode;
};
export type NativeAudioBridge = {
  subscribe: (callback: (state: NativeAudioSnapshot) => void) => void;
  command: (action: string, payload?: Record<string, unknown>) => Promise<void>;
};

export function createNativeAudioBridge(): NativeAudioBridge | undefined {
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isTauri() || !ios) return;
  let callback: (state: NativeAudioSnapshot) => void = () => {};
  let newestRevision = -1;
  const receive = (state: NativeAudioSnapshot) => {
    const revision = state.revision ?? 0;
    if (revision <= newestRevision) return;
    newestRevision = revision;
    callback(state);
  };
  // Subscribe before the first command so the initial playing snapshot isn't lost.
  const ready = listen<NativeAudioSnapshot>(
    "native-audio-state",
    ({ payload }) => receive(payload),
  );
  let pending = Promise.resolve();
  const command: NativeAudioBridge["command"] = (action, payload = {}) => {
    const request = pending
      .catch(() => {})
      .then(async () => {
        await ready;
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
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void command("state").catch(console.error);
  });
  return {
    subscribe: (listener) => {
      callback = listener;
    },
    command,
  };
}
