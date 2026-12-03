import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Track, UpdateTrackMetadata } from "../model/types";

export type DownloadDestination = "library" | "folder" | "both";
export type CookiesBrowser =
  | "brave"
  | "chrome"
  | "chromium"
  | "edge"
  | "firefox"
  | "opera"
  | "safari"
  | "vivaldi"
  | "whale";

export type DownloadItem = {
  id: string;
  title: string;
  percent: number;
  status:
    | "queued"
    | "downloading"
    | "processing"
    | "ready"
    | "failed"
    | "saved"
    | "removed";
  error: string | null;
  track: Track | null;
  coverPath: string | null;
};

export type YoutubeDownloadResult = { items: DownloadItem[] };
export type YoutubeDownloadProgress = {
  sessionId: string;
  items: DownloadItem[] | null;
  item: DownloadItem | null;
};

export const listenYoutubeDownloadProgress = (
  callback: (progress: YoutubeDownloadProgress) => void,
) =>
  listen<YoutubeDownloadProgress>("youtube-download-progress", (event) =>
    callback(event.payload),
  );

export function downloadYoutube(
  sessionId: string,
  url: string,
  cookiesBrowser?: CookiesBrowser,
) {
  return invoke<YoutubeDownloadResult>("download_youtube", {
    sessionId,
    url,
    cookiesBrowser: cookiesBrowser ?? null,
  });
}

export function saveYoutubeTrack(
  sessionId: string,
  itemId: string,
  metadata: UpdateTrackMetadata,
  coverPath: string | null,
  destination: DownloadDestination,
  folderPath: string,
) {
  return invoke<Track | null>("save_youtube_track", {
    sessionId,
    itemId,
    metadata,
    coverPath,
    destination,
    folderPath: folderPath || null,
  });
}

export function discardYoutubeDownload(sessionId: string, itemId?: string) {
  return invoke<void>("discard_youtube_download", {
    sessionId,
    itemId: itemId ?? null,
  });
}
