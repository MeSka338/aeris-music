import type { Track } from "@/entities/track/model/types";
export function filterTracks(tracks: Track[], query: string) {
  const normalized = query.trim().toLowerCase();
  return tracks.filter((track) =>
    [track.title, track.artist, track.album].some((value) =>
      value?.toLowerCase().includes(normalized),
    ),
  );
}
