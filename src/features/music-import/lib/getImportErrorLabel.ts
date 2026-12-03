import type { ImportFile } from "../model/types";

export const getImportErrorLabel = (file: ImportFile) => {
  if (file.status === "duplicate") return "Уже есть в библиотеке — пропущен";
  if (file.error?.includes("Unsupported audio format")) {
    return "Формат не поддерживается. Выберите аудиофайл.";
  }
  return file.error || "Не удалось добавить файл.";
};

