import { filterTracks, type Track } from "@/entities/track";
import { categories, type Category, type Page, type View } from "./navigation";
import type { Collections, Playlist } from "./types";

export type LibraryGroup = { id: string; name: string; tracks: Track[] };

export function selectVisibleTracks(
  library: Track[],
  collections: Collections,
  view: View,
  query: string,
) {
  let tracks = library;
  if (view.category === "favorites")
    tracks = tracks.filter((t) => collections.favorites.includes(t.id));
  if (view.category === "playlists" && view.group) {
    const playlist = collections.playlists.find(
      (item) => item.id === view.group,
    );
    // Keep playlist order, repeated IDs and every matching library entry.
    tracks = (playlist?.trackIds || []).flatMap((id) =>
      library.filter((t) => t.id === id),
    );
  }
  if (view.category === "albums" && view.group)
    tracks = tracks.filter((t) => (t.album || "Без альбома") === view.group);
  if (view.category === "artists" && view.group)
    tracks = tracks.filter(
      (t) => (t.artist || "Неизвестный исполнитель") === view.group,
    );
  return filterTracks(tracks, query);
}

export function isGroupedView(page: Page, view: View) {
  return (
    page === "library" &&
    !view.group &&
    ["playlists", "albums", "artists"].includes(view.category)
  );
}

export function selectGroups(
  library: Track[],
  playlists: Playlist[],
  category: Category,
  grouped: boolean,
): LibraryGroup[] {
  if (!grouped) return [];
  if (category === "playlists") {
    // Group previews intentionally retain the original last-match lookup.
    const byId = new Map(library.map((track) => [track.id, track]));
    return playlists.map((p) => ({
      id: p.id,
      name: p.name,
      tracks: p.trackIds.flatMap((id) => {
        const track = byId.get(id);
        return track ? [track] : [];
      }),
    }));
  }
  const byName = new Map<string, Track[]>();
  for (const track of library) {
    const name =
      category === "albums"
        ? track.album || "Без альбома"
        : track.artist || "Неизвестный исполнитель";
    const items = byName.get(name) || [];
    items.push(track);
    byName.set(name, items);
  }
  return [...byName.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "ru"))
    .map(([name, tracks]) => ({ id: name, name, tracks }));
}

export function filterGroups(groups: LibraryGroup[], query: string) {
  return groups.filter((g) =>
    g.name.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()),
  );
}

export function getViewTitle(view: View, playlists: Playlist[]) {
  const playlist = playlists.find((item) => item.id === view.group);
  return view.group
    ? view.category === "playlists"
      ? playlist?.name || "Плейлист"
      : view.group
    : categories.find((c) => c.id === view.category)?.label || "Медиатека";
}

export function countCategory(tracks: Track[], collections: Collections) {
  return {
    favorites: tracks.filter((t) => collections.favorites.includes(t.id))
      .length,
    playlists: collections.playlists.length,
    albums: new Set(tracks.map((t) => t.album || "Без альбома")).size,
    artists: new Set(tracks.map((t) => t.artist || "Неизвестный исполнитель"))
      .size,
  };
}
