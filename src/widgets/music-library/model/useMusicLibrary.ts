import { useCallback, useEffect, useState } from "react";
import { getTracks, deleteTrack } from "@/entities/track/api/library";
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
