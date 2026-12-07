import type { AppIconName } from "@/shared/ui/AppIcon";
export type Page = "home" | "library" | "downloads";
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
export const pages: { id: Page; label: string; icon: AppIconName }[] = [
  { id: "home", label: "Главная", icon: "home" },
  { id: "library", label: "Медиатека", icon: "music" },
  { id: "downloads", label: "Загрузки", icon: "download" },
];
