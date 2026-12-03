import type { Track, UpdateTrackMetadata } from "@/entities/track/model/types";
export type EditTrackValues = {
  title: string;
  artist: string;
  album: string;
  genre: string;
};
export function toEditTrackValues(track: Track): EditTrackValues {
  return {
    title: track.title,
    artist: track.artist ?? "",
    album: track.album ?? "",
    genre: track.genre ?? "",
  };
}
export function toTrackMetadata(values: EditTrackValues): UpdateTrackMetadata {
  return {
    title: values.title.trim(),
    artist: values.artist.trim() || null,
    album: values.album.trim() || null,
    genre: values.genre.trim() || null,
  };
}
