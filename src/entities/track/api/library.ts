import { invoke } from "@tauri-apps/api/core";
import type { Track, UpdateTrackMetadata } from "../model/types";
import { convertFileSrc } from "@tauri-apps/api/core";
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

async function getLibraryFileUrl(
  directory: "music" | "covers",
  fileName: string,
) {
  const dir = await appLocalDataDir();
  return convertFileSrc(await join(dir, directory, fileName));
}
