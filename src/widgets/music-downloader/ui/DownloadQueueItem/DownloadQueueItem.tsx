import { Button } from "@/shared/ui/Button";
import { ProgressBar } from "@/shared/ui/ProgressBar";
import type { DownloadItem } from "@/entities/track/api/downloader";
import type { DownloadDraft } from "../../model/types";
import s from "./DownloadQueueItem.module.scss";
const statusLabels: Record<DownloadItem["status"], string> = {
  queued: "В очереди",
  downloading: "Скачивание",
  processing: "Обработка аудио и обложки…",
  ready: "Готов к сохранению",
  failed: "Не удалось скачать",
  saved: "Сохранён",
  removed: "Удалён",
};

export function DownloadQueueItem({
  item,
  index,
  busy,
  onEdit,
  onRemove,
}: {
  item: DownloadDraft;
  index: number;
  busy: boolean;
  onEdit: (id: string) => void;
  onRemove: (id: string) => Promise<void>;
}) {
  return (
    <li className={s.queueItem} key={item.id}>
      <div className={s.queueTrackHeader}>
        <span className={s.queueIndex}>{index + 1}</span>
        <div className={s.queueTrackInfo}>
          <strong>{item.track?.title || item.title}</strong>
          {item.track?.artist && <span>{item.track.artist}</span>}
        </div>
        <span
          className={item.status === "failed" ? s.queueFailure : s.queueStatus}
        >
          {statusLabels[item.status]}
        </span>
      </div>
      <ProgressBar value={item.percent} label={`Скачивание: ${item.title}`} />
      <div className={s.queueTrackFooter}>
        <span>{Math.round(item.percent)}%</span>
        {item.status === "ready" && (
          <div className={s.queueTrackActions}>
            <Button disabled={busy} onClick={() => onEdit(item.id)}>
              Изменить
            </Button>
            <Button
              error
              disabled={busy}
              onClick={() => void onRemove(item.id)}
            >
              Удалить
            </Button>
          </div>
        )}
      </div>
      {item.error && <p className={s.queueFailure}>{item.error}</p>}
    </li>
  );
}
