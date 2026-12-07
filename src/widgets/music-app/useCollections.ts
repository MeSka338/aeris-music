import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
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
  const ready = useRef<Promise<void>>(Promise.resolve());
  const [isLoading, setLoading] = useState(isTauri());
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const accept = (next: Collections) => {
      latest.current = next;
      if (!disposed) {
        setData(next);
        setError(null);
      }
    };
    ready.current = invoke<Collections>("initialize_collections", {
      legacy: read(),
    })
      .then(accept)
      .catch((error) => {
        if (!disposed) setError(String(error));
        throw error;
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    // Attach rejection handling even if no mutation waits on initialization.
    void ready.current.catch(() => {});
    const refresh = () => {
      tail.current = tail.current
        .catch(() => {})
        .then(async () => {
          try {
            accept(await invoke<Collections>("get_collections"));
          } catch (e) {
            if (!disposed) setError(String(e));
          }
        });
    };
    const unlisten = listen("library-changed", refresh);
    window.addEventListener("aero-library-refresh", refresh);
    return () => {
      disposed = true;
      window.removeEventListener("aero-library-refresh", refresh);
      void unlisten.then((fn) => fn()).catch(() => {});
    };
  }, []);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const update = (
    change: (previous: Collections) => Collections,
  ): Promise<boolean> => {
    const operation = tail.current
      .catch(() => {})
      .then(async () => {
        try {
          await ready.current;
          const next = change(latest.current);
          const saved = isTauri()
            ? await invoke<Collections>("save_collections", {
                collections: next,
                expectedRevision: null,
              })
            : next;
          if (!isTauri()) localStorage.setItem(key, JSON.stringify(saved));
          latest.current = saved;
          setData(saved);
          setError(null);
          return true;
        } catch (error) {
          setError(String(error));
          return false;
        }
      });
    tail.current = operation;
    return operation;
  };
  return {
    ...data,
    error,
    isLoading,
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
