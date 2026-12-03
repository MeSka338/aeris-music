import { EmptyState } from "@/shared/ui/EmptyState";
import { Button } from "@/shared/ui/Button";
import s from "./LibraryEmptyState.module.scss";
export function LibraryEmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <EmptyState
      title="Ваша музыка начинается здесь"
      description={
        <>
          Перетащите аудиофайлы в окно приложения
          <br />
          или выберите файлы на устройстве.
        </>
      }
      action={
        <Button variant="primary" icon="plus" onClick={onAdd}>
          Добавить музыку
        </Button>
      }
    >
      <span className={s.formats}>MP3 · WAV · FLAC · M4A · OGG</span>
    </EmptyState>
  );
}
