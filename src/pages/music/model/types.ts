import type { Track } from "@/entities/track";

export type Playlist = { id: string; name: string; trackIds: string[] };
export type Collections = { favorites: string[]; playlists: Playlist[] };
export type CollectionsSnapshot = {
  collections: Collections;
  revision: number | null;
};

export type Sheet =
  | { type: "actions"; track: Track }
  | { type: "playlistTrack"; track: Track }
  | { type: "playlistTracks"; ids: string[] }
  | { type: "playlistForm"; id?: string; trackId?: string; trackIds?: string[] }
  | { type: "delete"; ids: string[] }
  | { type: "deletePlaylist"; id: string };
