import { useCallback, useEffect, useState } from "react";
import { getTrackUrl } from "@/entities/track/api/library";

import { getTracks } from "@/entities/track/api/library";
import type { Track } from "@/entities/track/model/types";
import type { AudioTrack } from "@/shared/lib/audio/types";
import { MusicImport } from "@/features/MusicImport/MusicImport";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { deleteTrack } from "@/entities/track/api/library";
import { formatTime } from "@/shared/utils/formatTime";
import { TrackCover } from "@/entities/track/ui/TrackCover";

export function MusicLibrary() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    getTracks()
      .then((data) => {
        if (active) setTracks(data);
      })
      .catch((err) => {
        if (active) setError(String(err));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleImported = useCallback((track: Track) => {
    setTracks((previous) => [...previous, track]);
  }, []);

  const handlePlay = async (track: Track) => {
    try {
      const queue: AudioTrack[] = await Promise.all(
        tracks.map(async (item) => ({
          id: item.id,
          title: item.title,
          src: await getTrackUrl(item),
        })),
      );

      audioEngine.setQueue(queue, track.id);

      await audioEngine.playTrack(track.id);
    } catch (error) {
      console.error(error);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteTrack(id);

      audioEngine.removeFromQueue(id);

      setTracks((previous) => previous.filter((track) => track.id !== id));
    } catch (error) {
      setError(String(error));
    }
  };

  return (
    <section>
      <h2>Music Library</h2>

      <MusicImport onImported={handleImported} />

      {error && <p role="alert">Error: {error}</p>}

      {isLoading ? (
        <p>Loading library...</p>
      ) : tracks.length === 0 ? (
        <p>Your library is empty. Drag a song to import it.</p>
      ) : (
        <>
          <p>{tracks.length} tracks</p>

          <ul>
            {tracks.map((track) => (
              <li key={track.id}>
                <TrackCover track={track} />

                <button onClick={() => handlePlay(track)}>{track.title}</button>

                <span>{track.artist ?? "Unknown artist"}</span>
                <span>{track.album ?? "Unknown album"}</span>
                <span>{formatTime(track.duration)}</span>

                <button onClick={() => handleDelete(track.id)}>Delete</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
