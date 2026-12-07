import { MusicApp } from "@/widgets/music-app/MusicApp";
import "./styles/reset.scss";
import { SyncProvider } from "@/features/library-sync/model/SyncContext";

export function App() {
  return (
    <SyncProvider>
      <MusicApp />
    </SyncProvider>
  );
}
