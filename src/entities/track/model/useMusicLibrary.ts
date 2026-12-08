import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { getTracks, deleteTrack, getTrackUrl } from "../api/library";
import type { Track } from "./types";
import { audioEngine } from "./playback/audioEngineInstance";
export function useMusicLibrary() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const active = useRef(true);
  const refreshing = useRef(false);
  const refresh = useCallback(async function refresh(): Promise<void> {
    if (!active.current) return;
    const request = ++generation.current;
    refreshing.current = true;
    const current = () => active.current && request === generation.current;
    try {
      const tracks = await getTracks();
      if (!current()) return;
      const byId = new Map(tracks.map((track) => [track.id, track]));
      const queue = audioEngine.getQueue();
      const playable = await Promise.all(
        queue.flatMap((queued) => {
          const track = byId.get(queued.id);
          return track
            ? [
                Promise.resolve().then(async () => ({
                  ...track,
                  src: audioEngine.usesNativeAudio
                    ? ""
                    : await getTrackUrl(track),
                })),
              ]
            : [];
        }),
      );
      if (!current()) return;
      // A user action may have replaced/shuffled the queue while URLs resolved.
      const latest = audioEngine.getQueue();
      if (
        latest.length !== queue.length ||
        latest.some((track, i) => track !== queue[i])
      ) {
        await refresh();
        return;
      }
      audioEngine.reconcileLibrary(playable);
      setTracks(tracks);
      setError(null);
    } catch (error) {
      if (current()) setError(String(error));
    } finally {
      if (current()) {
        refreshing.current = false;
        setIsLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    let disposed = false;
    active.current = true;
    const onRefresh = () => {
      void refresh();
    };
    const subscription = isTauri()
      ? listen("library-changed", onRefresh)
      : null;
    void subscription?.catch((error) => {
      if (!disposed) setError(String(error));
    });
    window.addEventListener("aero-library-refresh", onRefresh);
    void refresh();
    return () => {
      disposed = true;
      active.current = false;
      window.removeEventListener("aero-library-refresh", onRefresh);
      void subscription?.then((fn) => fn()).catch(() => {});
    };
  }, [refresh]);
  const addTracks = useCallback(
    (added: Track[]) => {
      if (!active.current) return;
      ++generation.current;
      setIsLoading(false);
      setTracks((previous) => [...added, ...previous]);
      if (refreshing.current) void refresh();
    },
    [refresh],
  );
  const updateTrack = (updated: Track) => {
    if (!active.current) return;
    ++generation.current;
    setIsLoading(false);
    setTracks((previous) =>
      previous.map((track) => (track.id === updated.id ? updated : track)),
    );
    audioEngine.updateTrackMetadata(updated);
    if (refreshing.current) void refresh();
  };
  const removeTracks = async (ids: Iterable<string>) => {
    ++generation.current;
    const removed = new Set<string>();
    const errors: string[] = [];
    for (const id of ids) {
      try {
        await deleteTrack(id);
        audioEngine.removeFromQueue(id);
        removed.add(id);
      } catch (error) {
        errors.push(String(error));
      }
    }
    if (!active.current) return removed;
    ++generation.current;
    setIsLoading(false);
    setTracks((previous) => previous.filter((track) => !removed.has(track.id)));
    setError(errors.length ? errors.join("\n") : null);
    if (refreshing.current) void refresh();
    return removed;
  };
  return {
    tracks,
    isLoading,
    error,
    addTracks,
    updateTrack,
    removeTracks,
    reload: refresh,
  };
}
