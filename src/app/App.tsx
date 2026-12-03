import { useState } from "react";
import { MusicLibrary } from "@/widgets/music-library/ui/MusicLibrary";
import { MusicDownloader } from "@/widgets/music-downloader/ui/MusicDownloader";
import { MusicPlayer } from "@/widgets/music-player";
import { Icon } from "@/shared/ui/Icon";
import s from "./App.module.scss";
import "./styles/reset.scss";

export function App() {
  const [activePage, setActivePage] = useState<"library" | "downloads">("library");

  return (
    <main className={s.root}>
      <aside className={s.sidebar} aria-label="Главная навигация">
        <div className={s.brand}>
          <Icon name="music" />
          <div>
            <strong>aero</strong>
            <span>MUSIC</span>
          </div>
        </div>

        <div className={s.sectionLabel}>ВАША КОЛЛЕКЦИЯ</div>
        <nav className={s.nav}>
          <button
            className={`${s.navItem} ${activePage === "library" ? s.activeNavItem : ""}`}
            type="button"
            onClick={() => setActivePage("library")}
            aria-current={activePage === "library" ? "page" : undefined}
          >
            <Icon name="music" />
            <span>Библиотека</span>
          </button>
          <button
            className={`${s.navItem} ${activePage === "downloads" ? s.activeNavItem : ""}`}
            type="button"
            onClick={() => setActivePage("downloads")}
            aria-current={activePage === "downloads" ? "page" : undefined}
          >
            <Icon name="upload" />
            <span>Скачать музыку</span>
          </button>
        </nav>

        <div className={s.sidebarFooter}>Локально. Только ваша музыка.</div>
      </aside>
      {activePage === "library" && <MusicLibrary />}
      <MusicDownloader isActive={activePage === "downloads"} />
      <div className={s.musicPlayer}>
        <MusicPlayer />
      </div>
    </main>
  );
}
