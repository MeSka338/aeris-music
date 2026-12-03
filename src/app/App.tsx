import { useState } from "react";
import { AppSidebar } from "@/widgets/app-sidebar";
import { MusicLibrary } from "@/widgets/music-library";
import { MusicDownloader } from "@/widgets/music-downloader";
import { MusicPlayer } from "@/widgets/music-player";

import s from "./App.module.scss";
import "./styles/reset.scss";

export function App() {
  const [activePage, setActivePage] = useState<"library" | "downloads">(
    "library",
  );

  return (
    <main className={s.root}>
      <AppSidebar activePage={activePage} onNavigate={setActivePage} />
      {activePage === "library" && <MusicLibrary />}
      <MusicDownloader isActive={activePage === "downloads"} />
      <div className={s.musicPlayer}>
        <MusicPlayer />
      </div>
    </main>
  );
}
