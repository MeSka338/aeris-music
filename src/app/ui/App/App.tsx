import { MusicPage } from "@/pages/music";
import "../../styles/reset.scss";
import { SyncProvider } from "@/entities/sync-session";

export function App() {
  return (
    <SyncProvider>
      <MusicPage />
    </SyncProvider>
  );
}
