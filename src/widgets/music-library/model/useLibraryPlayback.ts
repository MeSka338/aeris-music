import {
  type Track,
  getTrackUrl,
  audioEngine,
  togglePlayback,
} from "@/entities/track";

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
