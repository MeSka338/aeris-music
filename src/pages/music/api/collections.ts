import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  Collections,
  CollectionsSnapshot,
  Playlist,
} from "../model/types";

// Preserve the existing storage key so mobile collections also appear on desktop.
const key = "aero.mobile.collections.v1";
function readLegacy(): Collections {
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

type NativeCollections = Collections & { revision: number };
function snapshot(value: NativeCollections): CollectionsSnapshot {
  if (!Number.isSafeInteger(value.revision) || value.revision < 0)
    throw new Error("Некорректная версия коллекций. Обновите приложение.");
  return {
    collections: { favorites: value.favorites, playlists: value.playlists },
    revision: value.revision,
  };
}

export const collectionsApi = {
  isNative: isTauri,
  read: readLegacy,
  initialize: async () =>
    snapshot(
      await invoke<NativeCollections>("initialize_collections", {
        legacy: readLegacy(),
      }),
    ),
  get: async () => snapshot(await invoke<NativeCollections>("get_collections")),
  save: async (
    collections: Collections,
    expectedRevision: number | null,
  ): Promise<CollectionsSnapshot> => {
    if (isTauri()) {
      if (
        expectedRevision === null ||
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0
      )
        throw new Error("Библиотека изменилась. Обновите коллекции.");
      return snapshot(
        await invoke<NativeCollections>("save_collections", {
          collections,
          expectedRevision,
        }),
      );
    }
    localStorage.setItem(key, JSON.stringify(collections));
    return { collections, revision: null };
  },
  listen: (refresh: () => void) => listen("library-changed", refresh),
};
