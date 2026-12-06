import { useRef, useState } from "react";
export type Playlist = { id: string; name: string; trackIds: string[] };
type Collections = { favorites: string[]; playlists: Playlist[] };
// Preserve the existing storage key so mobile collections also appear on desktop.
const key = "aero.mobile.collections.v1";
function read(): Collections {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "null");
    if (
      !data ||
      !Array.isArray(data.favorites) ||
      !Array.isArray(data.playlists)
    )
      return { favorites: [], playlists: [] };
    return {
      favorites: data.favorites.filter((id: unknown) => typeof id === "string"),
      playlists: data.playlists
        .filter(
          (p: Playlist) =>
            p &&
            typeof p.id === "string" &&
            typeof p.name === "string" &&
            Array.isArray(p.trackIds),
        )
        .map((p: Playlist) => ({
          ...p,
          trackIds: p.trackIds.filter((id) => typeof id === "string"),
        })),
    };
  } catch {
    return { favorites: [], playlists: [] };
  }
}
export function useCollections() {
  const [data, setData] = useState<Collections>(read);
  const latest = useRef(data);
  const [error, setError] = useState<string | null>(null);
  const update = (change: (previous: Collections) => Collections) => {
    const next = change(latest.current);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      latest.current = next;
      setData(next);
      setError(null);
      return true;
    } catch {
      setError(
        "Не удалось сохранить коллекцию на устройстве. Проверьте свободное место.",
      );
      return false;
    }
  };
  return {
    ...data,
    error,
    toggleFavorite: (id: string) =>
      update((p) => ({
        ...p,
        favorites: p.favorites.includes(id)
          ? p.favorites.filter((item) => item !== id)
          : [...p.favorites, id],
      })),
    createPlaylist: (name: string, trackId?: string | string[]) => {
      const playlist = {
        id: crypto.randomUUID(),
        name: name.trim(),
        trackIds: Array.isArray(trackId)
          ? [...new Set(trackId)]
          : trackId
            ? [trackId]
            : [],
      };
      return update((p) => ({ ...p, playlists: [...p.playlists, playlist] }));
    },
    renamePlaylist: (id: string, name: string) =>
      update((p) => ({
        ...p,
        playlists: p.playlists.map((item) =>
          item.id === id ? { ...item, name: name.trim() } : item,
        ),
      })),
    deletePlaylist: (id: string) =>
      update((p) => ({
        ...p,
        playlists: p.playlists.filter((item) => item.id !== id),
      })),
    togglePlaylistTrack: (id: string, trackId: string) =>
      update((p) => ({
        ...p,
        playlists: p.playlists.map((item) =>
          item.id === id
            ? {
                ...item,
                trackIds: item.trackIds.includes(trackId)
                  ? item.trackIds.filter((t) => t !== trackId)
                  : [...item.trackIds, trackId],
              }
            : item,
        ),
      })),
    addToPlaylist: (id: string, ids: string[]) =>
      update((p) => ({
        ...p,
        playlists: p.playlists.map((item) =>
          item.id === id
            ? { ...item, trackIds: [...new Set([...item.trackIds, ...ids])] }
            : item,
        ),
      })),
    removeTracks: (ids: Set<string>) =>
      update((p) => ({
        favorites: p.favorites.filter((id) => !ids.has(id)),
        playlists: p.playlists.map((item) => ({
          ...item,
          trackIds: item.trackIds.filter((id) => !ids.has(id)),
        })),
      })),
  };
}
