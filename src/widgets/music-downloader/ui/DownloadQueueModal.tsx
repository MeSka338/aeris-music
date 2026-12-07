import type { DownloadDestination } from "@/entities/track/api/downloader";
import { Modal } from "@/shared/ui/Modal";
import { ModalHeader } from "@/shared/ui/ModalHeader";
import { ModalActions } from "@/shared/ui/ModalActions";
import { Button } from "@/shared/ui/Button";
import { ErrorMessage } from "@/shared/ui/ErrorMessage";
import type { DownloadDraft } from "../model/types";
import { getDownloadStats } from "../lib/getDownloadStats";
import { useDownloadDraftEditor } from "../model/useDownloadDraftEditor";
import { DownloadQueueItem } from "./DownloadQueueItem";
import { DownloadDraftEditor } from "./DownloadDraftEditor";
import s from "./DownloadQueueModal.module.scss";
type Props = {
  items: DownloadDraft[];
  isDownloading: boolean;
  isSaving: boolean;
  saveBlocked?: boolean;
  destination: DownloadDestination;
  error: string | null;
  onChange: (item: DownloadDraft) => void;
  onRemove: (id: string) => Promise<void>;
  onSave: () => void;
  onClose: () => void;
};
const saveLabels: Record<DownloadDestination, string> = {
  folder: "Сохранить в папку",
  both: "Сохранить в библиотеку и папку",
  library: "Сохранить в библиотеку",
};
export function DownloadQueueModal({
  items,
  isDownloading,
  isSaving,
  saveBlocked = false,
  destination,
  error,
  onChange,
  onRemove,
  onSave,
  onClose,
}: Props) {
  const editor = useDownloadDraftEditor(items, onChange);
  const { ready, failed, finished } = getDownloadStats(items);
  const busy = isDownloading || isSaving;
  if (editor.editing?.track)
    return (
      <DownloadDraftEditor
        item={editor.editing}
        onSave={editor.apply}
        onClose={editor.close}
      />
    );
  return (
    <Modal
      onClose={onClose}
      closeDisabled={isSaving}
      labelledBy="download-queue-title"
      className={s.queueModal}
    >
      <ModalHeader
        titleId="download-queue-title"
        title={
          isDownloading ? "Скачивание треков" : "Проверьте скачанные треки"
        }
        description={
          items.length
            ? `Обработано ${finished} из ${items.length}${failed ? ` · Ошибок: ${failed}` : ""}`
            : "Получаем список треков…"
        }
        onClose={onClose}
        closeDisabled={isSaving}
        closeLabel={
          isDownloading
            ? "Свернуть загрузку"
            : "Закрыть и удалить несохранённые треки"
        }
      />
      <p className={s.queueHint}>
        Треки хранятся временно. Измените данные или удалите лишнее перед
        сохранением. Закрытие окна после загрузки удалит несохранённые треки.
      </p>
      <ol className={s.queueList}>
        {items.map((item, index) => (
          <DownloadQueueItem
            key={item.id}
            item={item}
            index={index}
            busy={busy}
            onEdit={editor.edit}
            onRemove={onRemove}
          />
        ))}
      </ol>
      {saveBlocked && (
        <p className={s.queueHint} role="status">
          Сохранение в медиатеку будет доступно после синхронизации.
        </p>
      )}
      <ErrorMessage message={error} />
      <ModalActions>
        <Button onClick={onClose} disabled={isSaving}>
          {isDownloading ? "Свернуть" : "Закрыть"}
        </Button>
        <Button
          variant="primary"
          disabled={busy || saveBlocked || ready === 0}
          onClick={onSave}
        >
          {isSaving ? "Сохранение…" : `${saveLabels[destination]} (${ready})`}
        </Button>
      </ModalActions>
    </Modal>
  );
}
