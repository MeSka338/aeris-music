import { ModalHeader } from "@/shared/ui/ModalHeader";
import type { ImportPhase } from "../../model/types";

type ImportHeaderProps = {
  phase: ImportPhase;
  addedCount: number;
  summary: string;
  onClose: () => void;
};

export function ImportHeader({
  phase,
  addedCount,
  summary,
  onClose,
}: ImportHeaderProps) {
  const title =
    phase === "selecting"
      ? "Добавить музыку"
      : phase === "importing"
        ? "Добавляем музыку"
        : addedCount > 0
          ? "Музыка добавлена"
          : "Обработка завершена";
  const description =
    phase === "selecting"
      ? "Ваша коллекция хранится на этом устройстве"
      : phase === "importing"
        ? "Обрабатываем файлы по очереди"
        : summary;

  return (
    <ModalHeader
      titleId="add-music-title"
      title={title}
      description={description}
      onClose={onClose}
    />
  );
}
