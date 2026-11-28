import { MusicLibrary } from "@/widgets/music-library/ui/MusicLibrary/MusicLibrary";
import { MusicPlayer } from "@/widgets/music-player";
import s from "./App.module.scss";
import "./styles/reset.scss";

export function App() {
  return (
    <main>
      <MusicLibrary />
      <div className={s.musicPlayer}>
        <MusicPlayer />
      </div>
    </main>
  );
}
