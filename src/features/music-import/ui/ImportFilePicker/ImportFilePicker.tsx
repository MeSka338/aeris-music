import { ErrorMessage } from "@/shared/ui/ErrorMessage";
import { ModalActions } from "@/shared/ui/ModalActions";
import { Button } from "@/shared/ui/Button";
import { DropZone } from "@/shared/ui/DropZone";
import { useImportDropZone } from "@/shared/hooks/useImportDropZone";

import s from "./ImportFilePicker.module.scss";

type ImportFilePickerProps = {
  startImport: (paths: string[]) => Promise<void>;
  onChooseFiles: () => Promise<void>;
  dialogError: string | null;
  onClose: () => void;
};

export function ImportFilePicker({
  startImport,
  onChooseFiles,
  dialogError,
  onClose,
}: ImportFilePickerProps) {
  const { dropZoneRef, isDragging } = useImportDropZone(startImport);

  return (
    <>
      <DropZone
        ref={dropZoneRef}
        isDragging={isDragging}
        title="Перетащите аудиофайлы сюда"
        description="или выберите их на устройстве"
        buttonLabel="Выбрать файлы"
        onChooseFiles={onChooseFiles}
      />
      <p className={s.formats}>MP3 · WAV · FLAC · M4A · OGG</p>
      <p className={s.note}>
        Файлы копируются в библиотеку. Оригиналы сохраняются.
      </p>
      <ErrorMessage message={dialogError} />
      <ModalActions className={s.actions}>
        <Button
          variant="default"
          onClick={onClose}
          className={s.closeButton}
        >
          Отмена
        </Button>
      </ModalActions>
    </>
  );
}
