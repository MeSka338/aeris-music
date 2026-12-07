import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import type { Track, UpdateTrackMetadata } from "../model/types";

import { appLocalDataDir, join } from "@tauri-apps/api/path";

export function getTracks(): Promise<Track[]> {
  return invoke<Track[]>("get_tracks");
}

export async function getTrackUrl(track: Track): Promise<string> {
  return getLibraryFileUrl("music", track.fileName);
}

export function importTrack(sourcePath: string): Promise<Track> {
  return invoke<Track>("import_track", { sourcePath });
}

export function deleteTrack(id: string): Promise<void> {
  return invoke<void>("delete_track", { id });
}

export async function getCoverUrl(
  track: Pick<Track, "coverFileName">,
): Promise<string | null> {
  if (!track.coverFileName) return null;

  return getLibraryFileUrl("covers", track.coverFileName);
}

export function updateTrackMetadata(
  id: string,
  metadata: UpdateTrackMetadata,
): Promise<Track> {
  return invoke<Track>("update_track_metadata", {
    id,
    metadata,
  });
}

export function updateTrackCover(
  id: string,
  sourcePath: string,
): Promise<Track> {
  return invoke<Track>("update_track_cover", {
    id,
    sourcePath,
  });
}

const libraryUrls = new Map<string, Promise<string>>();
let libraryDirectory: Promise<string> | undefined;

function getLibraryFileUrl(directory: "music" | "covers", fileName: string) {
  const key = `${directory}/${fileName}`;
  let url = libraryUrls.get(key);
  if (!url) {
    libraryDirectory ??= appLocalDataDir().catch((error) => {
      libraryDirectory = undefined;
      throw error;
    });
    url = libraryDirectory
      .then((dir) => join(dir, directory, fileName))
      .then(convertFileSrc);
    libraryUrls.set(key, url);
    void url.catch(() => libraryUrls.delete(key));
  }
  return url;
}
