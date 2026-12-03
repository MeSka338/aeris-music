import type {
  DownloadItem,
  DownloadDestination,
  CookiesBrowser,
} from "@/entities/track/api/downloader";
export type DownloadDraft = DownloadItem & {
  customCoverPath?: string;
  customCoverUrl?: string;
};
export type DownloadSettings = {
  url: string;
  destination: DownloadDestination;
  folderPath: string;
  cookiesBrowser: CookiesBrowser | "";
};
