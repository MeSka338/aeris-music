import { type IconName, Icon } from "@/shared/ui/Icon";

export type AppIconName =
  | IconName
  | "sync"
  | "expand"
  | "home"
  | "heart"
  | "album"
  | "artist"
  | "playlist"
  | "down"
  | "back"
  | "sort"
  | "check"
  | "download";
const paths: Partial<Record<AppIconName, string>> = {
  sync: "M20 7a8 8 0 0 0-13-3L3 8m0-5v5h5m-4 9a8 8 0 0 0 13 3l4-4m0 5v-5h-5",
  expand: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5",
  home: "m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z",
  heart:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z",
  album:
    "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  artist: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a7 7 0 0 1 14 0v2",
  playlist: "M4 5h16M4 11h16M4 17h8m5-2 4 3-4 3Z",
  down: "m6 9 6 6 6-6",
  back: "m15 5-7 7 7 7",
  sort: "M4 6h16M7 12h10M10 18h4",
  check: "m5 12 4 4L19 6",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
};
export function AppIcon({
  name,
  className,
}: {
  name: AppIconName;
  className?: string;
}) {
  const path = paths[name];
  return path ? (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  ) : (
    <Icon name={name as IconName} className={className} />
  );
}
