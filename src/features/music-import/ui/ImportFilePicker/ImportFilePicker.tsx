import { ErrorMessage } from "@/shared/ui/ErrorMessage";
import { ModalActions } from "@/shared/ui/ModalActions";
import { Button } from "@/shared/ui/Button";

import s from "./ImportFilePicker.module.scss";

type ImportFilePickerProps = {
  startImport: (paths: string[]) => Promise<void>;
  onChooseFiles: () => Promise<void>;
  dialogError: string | null;
  onClose: () => void;
};

export function ImportFilePicker({
  onChooseFiles,
  dialogError,
  onClose,
}: ImportFilePickerProps) {
  return (
    <>
      <Button onClick={() => void onChooseFiles()}>Выбрать аудиофайлы</Button>
      <p className={s.formats}>MP3 · WAV · FLAC · M4A · OGG</p>
      <p className={s.note}>
        Файлы копируются в библиотеку. Оригиналы сохраняются.
      </p>
      <ErrorMessage message={dialogError} />
      <ModalActions className={s.actions}>
        <Button variant="default" onClick={onClose} className={s.closeButton}>
          Отмена
        </Button>
      </ModalActions>
    </>
  );
}
