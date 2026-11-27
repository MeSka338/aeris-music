import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { importTrack } from "@/entities/track/api/library";
import type { Track } from "@/entities/track/model/types";

type MusicImportProps = {
  onImported: (track: Track) => void;
};

export function MusicImport({ onImported }: MusicImportProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [track, setTrack] = useState<Track | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const listener = getCurrentWebview().onDragDropEvent(async (event) => {
      if (!active) return;

      if (event.payload.type === "enter") {
        setIsDragging(true);
      }

      if (event.payload.type === "leave") {
        setIsDragging(false);
      }

      if (event.payload.type === "drop") {
        setIsDragging(false);
        setError(null);

        const paths = event.payload.paths;

        for (const path of paths) {
          if (!active) break;

          try {
            const track = await importTrack(path);

            if (active) {
              setTrack(track);
              onImported(track);
            }
          } catch (error) {
            if (active) {
              setError(String(error));
            }
          }
        }
      }
    });

    return () => {
      active = false;
      listener.then((unlisten) => unlisten());
    };
  }, [onImported]);

  return (
    <section>
      <h2>Import Music</h2>

      <div
        style={{
          padding: 40,
          border: "2px dashed #888",
          borderRadius: 12,
          textAlign: "center",
        }}
      >
        {isDragging ? "Drop your music here" : "Drag an MP3 file from Finder"}
      </div>

      {track && <p>Imported: {track.title}</p>}
      {error && <p>Error: {error}</p>}
    </section>
  );
}
