import type { Track } from "@/entities/track/model/types";
import { getTrackUrl } from "@/entities/track/api/library";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { togglePlayback } from "@/shared/lib/audio/togglePlayback";
export function useLibraryPlayback(tracks: Track[]) {
  return async (track: Track) => {
    try {
      if (audioEngine.getCurrentTrack()?.id === track.id) {
        await togglePlayback();
        return;
      }
      const queue = await Promise.all(
        tracks.map(async (item) => ({ ...item, src: await getTrackUrl(item) })),
      );
      audioEngine.setQueue(queue, track.id);
      await audioEngine.playTrack(track.id);
    } catch (error) {
      console.error(error);
    }
  };
}
