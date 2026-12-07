import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import {
  getTracks,
  deleteTrack,
  getTrackUrl,
} from "@/entities/track/api/library";
import type { Track } from "@/entities/track/model/types";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
export function useMusicLibrary() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getTracks()
      .then((data) => {
        if (active) setTracks(data);
      })
      .catch((error) => {
        if (active) setError(String(error));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let disposed = false;
    const refresh = () => {
      void getTracks()
        .then(async (tracks) => {
          if (disposed) return;
          const byId = new Map(tracks.map((track) => [track.id, track]));
          for (const queued of audioEngine.getQueue()) {
            const track = byId.get(queued.id);
            if (track) {
              const src = await getTrackUrl(track);
              if (disposed) return;
              audioEngine.updateTrackMetadata(track, src);
            } else audioEngine.removeFromQueue(queued.id);
          }
          setTracks(tracks);
          setError(null);
        })
        .catch((e) => {
          if (!disposed) setError(String(e));
        });
    };
    const subscription = isTauri() ? listen("library-changed", refresh) : null;
    window.addEventListener("aero-library-refresh", refresh);
    return () => {
      disposed = true;
      window.removeEventListener("aero-library-refresh", refresh);
      void subscription?.then((fn) => fn()).catch(() => {});
    };
  }, []);
  const addTracks = useCallback(
    (added: Track[]) => setTracks((previous) => [...added, ...previous]),
    [],
  );
  const updateTrack = (updated: Track) => {
    setTracks((previous) =>
      previous.map((track) => (track.id === updated.id ? updated : track)),
    );
    audioEngine.updateTrackMetadata(updated);
  };
  const removeTracks = async (ids: Iterable<string>) => {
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
    setTracks((previous) => previous.filter((track) => !removed.has(track.id)));
    setError(errors.length ? errors.join("\n") : null);
    return removed;
  };
  const reload = async () => {
    try {
      setTracks(await getTracks());
      setError(null);
    } catch (error) {
      setError(String(error));
    }
  };
  return {
    tracks,
    isLoading,
    error,
    addTracks,
    updateTrack,
    removeTracks,
    reload,
  };
}
