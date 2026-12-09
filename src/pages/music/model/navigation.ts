import type { AppIconName } from "@/shared/ui/AppIcon";
export type Page = "library" | "downloads";
export type Category = "all" | "favorites" | "playlists" | "albums" | "artists";
export type View = { category: Category; group?: string };
export const categories: {
  id: Exclude<Category, "all">;
  label: string;
  icon: AppIconName;
}[] = [
  { id: "favorites", label: "Избранное", icon: "heart" },
  { id: "playlists", label: "Плейлисты", icon: "playlist" },
  { id: "albums", label: "Альбомы", icon: "album" },
  { id: "artists", label: "Исполнители", icon: "artist" },
];
export type PageLink = { id: Page; label: string; icon: AppIconName };
const pages: PageLink[] = [
  { id: "library", label: "Медиатека", icon: "music" },
  { id: "downloads", label: "Скачать музыку", icon: "download" },
];

export function getPages(): PageLink[] {
  const ios =
    typeof navigator !== "undefined" &&
    (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  return ios ? pages.filter((page) => page.id !== "downloads") : pages;
}
