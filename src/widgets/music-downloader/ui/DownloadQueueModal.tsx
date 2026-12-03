import { useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { readFile } from "@tauri-apps/plugin-fs";
import { EditTrackModal } from "@/features/edit-track";
import type { DownloadItem, DownloadDestination } from "@/entities/track/api/downloader";
import { Button } from "@/shared/ui/Button";
import { IconButton } from "@/shared/ui/IconButton";
import s from "./MusicDownloader.module.scss";

export type DownloadDraft = DownloadItem & { customCoverPath?: string; customCoverUrl?: string };

const statusLabels: Record<DownloadItem["status"], string> = {
  queued: "В очереди", downloading: "Скачивание", processing: "Обработка аудио и обложки…",
  ready: "Готов к сохранению", failed: "Не удалось скачать", saved: "Сохранён", removed: "Удалён",
};

type Props = {
  items: DownloadDraft[];
  isDownloading: boolean;
  isSaving: boolean;
  destination: DownloadDestination;
  error: string | null;
  onChange: (item: DownloadDraft) => void;
  onRemove: (id: string) => Promise<void>;
  onSave: () => void;
  onClose: () => void;
};

export function DownloadQueueModal({ items, isDownloading, isSaving, destination, error, onChange, onRemove, onSave, onClose }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = items.find((item) => item.id === editingId);
  const busy = isDownloading || isSaving;
  const ready = items.filter((item) => item.status === "ready").length;
  const failed = items.filter((item) => item.status === "failed").length;
  const finished = items.filter((item) => !["queued", "downloading", "processing"].includes(item.status)).length;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !editingId && !isSaving) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editingId, isSaving, onClose]);

  if (editing?.track) {
    return <EditTrackModal
      key={editing.id}
      track={editing.track}
      initialCoverUrl={editing.customCoverUrl || (editing.coverPath ? convertFileSrc(editing.coverPath) : null)}
      saveLabel="Применить изменения"
      onClose={() => setEditingId(null)}
      onSave={async (metadata, coverPath) => {
        let customCoverUrl = editing.customCoverUrl;
        if (coverPath) {
          const bytes = await readFile(coverPath);
          // Keep the draft preview after the editor revokes its temporary object URL.
          const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("Не удалось прочитать обложку"));
            reader.readAsDataURL(new Blob([bytes], { type: coverPath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg" }));
          });
          customCoverUrl = data;
        }
        const track = { ...editing.track!, ...metadata };
        onChange({ ...editing, track, title: track.title, customCoverPath: coverPath || editing.customCoverPath, customCoverUrl, error: null });
        return track;
      }}
      onUpdated={() => setEditingId(null)}
    />;
  }

  return (
    <div className={s.modalBackdrop} onMouseDown={() => { if (!isSaving) onClose(); }}>
      <section className={s.queueModal} role="dialog" aria-modal="true" aria-labelledby="download-queue-title" onMouseDown={(event) => event.stopPropagation()}>
        <header className={s.queueHeader}>
          <div>
            <h2 id="download-queue-title">{isDownloading ? "Скачивание треков" : "Проверьте скачанные треки"}</h2>
            <p>{items.length ? `Обработано ${finished} из ${items.length}${failed ? ` · Ошибок: ${failed}` : ""}` : "Получаем список треков…"}</p>
          </div>
          <IconButton name="close" aria-label={isDownloading ? "Свернуть загрузку" : "Закрыть и удалить несохранённые треки"} onClick={onClose} disabled={isSaving} />
        </header>
        <p className={s.queueHint}>Треки хранятся временно. Измените данные или удалите лишнее перед сохранением. Закрытие окна после загрузки удалит несохранённые треки.</p>
        <ol className={s.queueList}>
          {items.map((item, index) => (
            <li className={s.queueItem} key={item.id}>
              <div className={s.queueTrackHeader}>
                <span className={s.queueIndex}>{index + 1}</span>
                <div className={s.queueTrackInfo}>
                  <strong>{item.track?.title || item.title}</strong>
                  {item.track?.artist && <span>{item.track.artist}</span>}
                </div>
                <span className={item.status === "failed" ? s.queueFailure : s.queueStatus}>{statusLabels[item.status]}</span>
              </div>
              <progress max={100} value={item.percent} aria-label={`Скачивание: ${item.title}`} />
              <div className={s.queueTrackFooter}>
                <span>{Math.round(item.percent)}%</span>
                {item.status === "ready" && <div className={s.queueTrackActions}>
                  <Button disabled={busy} onClick={() => setEditingId(item.id)}>Изменить</Button>
                  <Button error disabled={busy} onClick={() => void onRemove(item.id)}>Удалить</Button>
                </div>}
              </div>
              {item.error && <p className={s.queueFailure}>{item.error}</p>}
            </li>
          ))}
        </ol>
        {error && <p className={s.error} role="alert">{error}</p>}
        <footer className={s.queueActions}>
          <Button onClick={onClose} disabled={isSaving}>{isDownloading ? "Свернуть" : "Закрыть"}</Button>
          <Button variant="primary" disabled={busy || ready === 0} onClick={onSave}>
            {isSaving ? "Сохранение…" : `${destination === "folder" ? "Сохранить в папку" : destination === "both" ? "Сохранить в библиотеку и папку" : "Сохранить в библиотеку"} (${ready})`}
          </Button>
        </footer>
      </section>
    </div>
  );
}
