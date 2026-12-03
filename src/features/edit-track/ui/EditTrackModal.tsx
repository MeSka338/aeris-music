import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { open } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import type { Track, UpdateTrackMetadata } from "@/entities/track/model/types";
import {
  updateTrackCover,
  updateTrackMetadata,
} from "@/entities/track/api/library";
import { TrackCover } from "@/entities/track/ui/TrackCover";
import { Button } from "@/shared/ui/Button";
import { IconButton } from "@/shared/ui/IconButton";
import { TextField } from "@/shared/ui/TextField";

import s from "./EditTrackModal.module.scss";

type EditTrackModalProps = {
  track: Track;
  onUpdated: (track: Track) => void;
  onClose: () => void;
  onSave?: (metadata: UpdateTrackMetadata, coverPath: string | null) => Promise<Track>;
  initialCoverUrl?: string | null;
  saveLabel?: string;
};

type EditTrackValues = {
  title: string;
  artist: string;
  album: string;
  genre: string;
};

export function EditTrackModal({
  track,
  onUpdated,
  onClose,
  onSave,
  initialCoverUrl,
  saveLabel = "Сохранить",
}: EditTrackModalProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditTrackValues>({
    defaultValues: {
      title: track.title,
      artist: track.artist ?? "",
      album: track.album ?? "",
      genre: track.genre ?? "",
    },
  });

  useEffect(() => {
    reset({
      title: track.title,
      artist: track.artist ?? "",
      album: track.album ?? "",
      genre: track.genre ?? "",
    });
  }, [track, reset]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleSelectCover = async () => {
    try {
      const path = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png"] }],
      });

      if (!path) return;

      const data = await readFile(path);
      const mimeType = path.toLowerCase().endsWith(".png")
        ? "image/png"
        : "image/jpeg";
      const url = URL.createObjectURL(new Blob([data], { type: mimeType }));

      setPreviewUrl(url);
      setCoverPath(path);
      setError(null);
    } catch (selectError) {
      setError(String(selectError));
    }
  };

  const submitForm = handleSubmit(async (values) => {
    if (isSaving) return;

    setIsSaving(true);
    setError(null);

    try {
      const metadata = {
        title: values.title.trim(),
        artist: values.artist.trim() || null,
        album: values.album.trim() || null,
        genre: values.genre.trim() || null,
      };

      if (onSave) {
        onUpdated(await onSave(metadata, coverPath));
        return;
      }

      let updatedTrack = await updateTrackMetadata(track.id, metadata);

      if (coverPath) {
        updatedTrack = await updateTrackCover(track.id, coverPath);
      }

      onUpdated(updatedTrack);
    } catch (submitError) {
      setError(String(submitError));
    } finally {
      setIsSaving(false);
    }
  });

  return (
    <div className={s.backdrop} onMouseDown={onClose}>
      <section
        className={s.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-track-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className={s.header}>
          <h2 id="edit-track-title">Редактировать трек</h2>
          <IconButton
            name="close"
            className={s.closeButton}
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
          />
        </header>

        <form className={s.form} onSubmit={submitForm}>
          <div className={s.coverSection}>
            <div className={s.coverPreview}>
              {previewUrl || initialCoverUrl ? (
                <img src={previewUrl || initialCoverUrl!} alt="Предпросмотр обложки" />
              ) : (
                <TrackCover track={track} />
              )}
            </div>
            <div className={s.coverControls}>
              <span className={s.fieldLabel}>Обложка трека</span>
              <Button
                className={s.replaceButton}
                type="button"
                variant="default"
                icon="upload"
                onClick={handleSelectCover}
              >
                Заменить обложку
              </Button>
              <span className={s.hint}>JPG или PNG</span>
            </div>
          </div>

          <TextField
            label="Название"
            required
            {...register("title", {
              required: "Введите название трека",
              validate: (value) =>
                Boolean(value.trim()) || "Введите название трека",
            })}
            error={errors.title?.message}
          />

          <TextField label="Исполнитель" {...register("artist")} />
          <TextField label="Альбом" {...register("album")} />
          <TextField label="Жанр" {...register("genre")} />

          {error && <p className={s.error} role="alert">{error}</p>}

          <footer className={s.actions}>
            <Button
              type="button"
              className={s.cancelButton}
              variant="default"
              onClick={onClose}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              className={s.saveButton}
              variant="primary"
              disabled={isSaving}
            >
              {isSaving ? "Сохранение..." : saveLabel}
            </Button>
          </footer>
        </form>
      </section>
    </div>
  );
}
