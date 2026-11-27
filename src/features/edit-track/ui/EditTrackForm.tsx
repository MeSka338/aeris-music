import { useState, useEffect } from "react";
import type { Track } from "@/entities/track/model/types";
import {
  updateTrackMetadata,
  updateTrackCover,
} from "@/entities/track/api/library";
import { open } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import { TrackCover } from "@/entities/track/ui/TrackCover";

type EditTrackFormProps = {
  track: Track;
  onUpdated: (track: Track) => void;
  onCancel: () => void;
};

export function EditTrackForm({
  track,
  onUpdated,
  onCancel,
}: EditTrackFormProps) {
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist ?? "");
  const [album, setAlbum] = useState(track.album ?? "");
  const [genre, setGenre] = useState(track.genre ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (isSaving) return;

    setIsSaving(true);
    setError(null);

    try {
      let updatedTrack = await updateTrackMetadata(track.id, {
        title: title.trim(),
        artist: artist.trim() || null,
        album: album.trim() || null,
        genre: genre.trim() || null,
      });

      if (coverPath) {
        console.log("Selected image:", coverPath);
        console.log("Old cover:", updatedTrack.coverFileName);

        updatedTrack = await updateTrackCover(track.id, coverPath);

        console.log("New cover:", updatedTrack.coverFileName);
      }

      onUpdated(updatedTrack);
    } catch (error) {
      setError(String(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSelectCover = async () => {
    try {
      const path = await open({
        multiple: false,
        directory: false,
        filters: [
          {
            name: "Images",
            extensions: ["jpg", "jpeg", "png"],
          },
        ],
      });

      if (path) {
        const data = await readFile(path);

        const mimeType = path.toLowerCase().endsWith(".png")
          ? "image/png"
          : "image/jpeg";

        const blob = new Blob([data], { type: mimeType });
        const url = URL.createObjectURL(blob);

        if (previewUrl) {
          URL.revokeObjectURL(previewUrl);
        }

        setCoverPath(path);
        setPreviewUrl(url);
      }
    } catch (error) {
      setError(String(error));
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2>Edit track</h2>

      <label>
        Title
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
        />
      </label>

      <label>
        Artist
        <input
          value={artist}
          onChange={(event) => setArtist(event.target.value)}
        />
      </label>

      <label>
        Album
        <input
          value={album}
          onChange={(event) => setAlbum(event.target.value)}
        />
      </label>

      <label>
        Genre
        <input
          value={genre}
          onChange={(event) => setGenre(event.target.value)}
        />
      </label>

      {error && <p role="alert">{error}</p>}

      <button type="submit" disabled={isSaving}>
        {isSaving ? "Saving..." : "Save"}
      </button>
      {previewUrl ? (
        <img
          src={previewUrl}
          alt="New cover preview"
          width={120}
          height={120}
        />
      ) : (
        <TrackCover track={track} />
      )}
      <button type="button" onClick={handleSelectCover}>
        Change cover
      </button>

      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}
