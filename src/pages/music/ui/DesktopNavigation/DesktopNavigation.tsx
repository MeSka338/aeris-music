import { AppIcon } from "@/shared/ui/AppIcon";
import {
  categories,
  type PageLink,
  type Page,
  type View,
  type Category,
} from "../../model/navigation";
import type { Playlist } from "../../model/types";
import s from "./DesktopNavigation.module.scss";
type Props = {
  page: Page;
  pages: PageLink[];
  view: View;
  playlists: Playlist[];
  onNavigate: (page: Page) => void;
  onCategory: (category: Category, group?: string) => void;
  onCreatePlaylist: () => void;
};
export function DesktopNavigation({
  page,
  pages,
  view,
  playlists,
  onNavigate,
  onCategory,
  onCreatePlaylist,
}: Props) {
  return (
    <aside className={s.sidebar}>
      <button
        className={s.brand}
        aria-label="aeris music — Медиатека"
        onClick={() => onNavigate("library")}
      >
        <img src="/aeris-logo.svg" alt="" />
        aeris music
      </button>
      <nav className={s.sideNav} aria-label="Главная навигация">
        {pages.map((item) => (
          <button
            key={item.id}
            aria-current={page === item.id ? "page" : undefined}
            onClick={() => onNavigate(item.id)}
          >
            <AppIcon name={item.icon} />
            {item.label}
          </button>
        ))}
      </nav>
      <span className={s.sideLabel}>КОЛЛЕКЦИЯ</span>
      <nav className={s.sideNav} aria-label="Разделы медиатеки">
        {categories.map((item) => (
          <button
            key={item.id}
            aria-current={
              page === "library" && view.category === item.id && !view.group
                ? "page"
                : undefined
            }
            onClick={() => onCategory(item.id)}
          >
            <AppIcon name={item.icon} />
            {item.label}
          </button>
        ))}
      </nav>
      <div className={s.sidePlaylistHeading}>
        <span className={s.sideLabel}>ПЛЕЙЛИСТЫ</span>
        <button
          className={s.iconButton}
          aria-label="Создать плейлист"
          onClick={onCreatePlaylist}
        >
          <AppIcon name="plus" />
        </button>
      </div>
      <div className={s.sidePlaylists}>
        {playlists.length ? (
          playlists.map((playlist) => (
            <button
              key={playlist.id}
              aria-current={
                page === "library" &&
                view.category === "playlists" &&
                view.group === playlist.id
                  ? "page"
                  : undefined
              }
              onClick={() => onCategory("playlists", playlist.id)}
            >
              <AppIcon name="playlist" />
              <span>{playlist.name}</span>
            </button>
          ))
        ) : (
          <p>Соберите музыку под настроение.</p>
        )}
      </div>
      <div className={s.sidebarFooter}>
        <span />
        На этом устройстве<small>Только ваша музыка</small>
      </div>
    </aside>
  );
}
