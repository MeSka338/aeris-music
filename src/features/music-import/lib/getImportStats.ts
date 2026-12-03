import type { ImportFile, ImportPhase } from "../model/types";
import { pluralize } from "./pluralize";
export function getImportStats(files: ImportFile[]) {
  const completedCount = files.filter(
    (file) =>
      file.status === "added" ||
      file.status === "duplicate" ||
      file.status === "error",
  ).length;

  const isProcessing = files.some(
    (file) => file.status === "copying" || file.status === "waiting",
  );

  const addedCount = files.filter((file) => file.status === "added").length;

  const duplicateCount = files.filter(
    (file) => file.status === "duplicate",
  ).length;

  const errorCount = files.filter((file) => file.status === "error").length;

  const summary = [
    addedCount > 0 ? `${addedCount} добавлено` : null,
    duplicateCount > 0
      ? `${duplicateCount} ${pluralize(duplicateCount, "дубликат", "дубликата", "дубликатов")}`
      : null,
    errorCount > 0
      ? `${errorCount} ${pluralize(errorCount, "ошибка", "ошибки", "ошибок")}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const issueFiles = files.filter(
    (file) => file.status === "duplicate" || file.status === "error",
  );

  const phase: ImportPhase =
    files.length === 0 ? "selecting" : isProcessing ? "importing" : "completed";
  return { completedCount, addedCount, summary, issueFiles, phase };
}
