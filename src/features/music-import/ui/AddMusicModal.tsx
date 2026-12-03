import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { importTrack } from "@/entities/track/api/library";
import type { Track } from "@/entities/track/model/types";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";
import { IconButton } from "@/shared/ui/IconButton";

import s from "./AddMusicModal.module.scss";

type ImportFileStatus = "waiting" | "copying" | "added" | "duplicate" | "error";

type ImportFile = {
  path: string;
  name: string;
  status: ImportFileStatus;
  error?: string;
};

type AddMusicModalProps = {
  onClose: () => void;
  onImported: (tracks: Track[]) => void;
};

const getFileName = (path: string) => path.split(/[\\/]/).pop() || path;

const pluralize = (count: number, one: string, few: string, many: string) => {
  const lastTwoDigits = count % 100;
  const lastDigit = count % 10;

  if (lastTwoDigits >= 11 && lastTwoDigits <= 14) return many;
  if (lastDigit === 1) return one;
  if (lastDigit >= 2 && lastDigit <= 4) return few;
  return many;
};

const getImportErrorLabel = (file: ImportFile) => {
  if (file.status === "duplicate") return "Уже есть в библиотеке — пропущен";
  if (file.error?.includes("Unsupported audio format")) {
    return "Формат не поддерживается. Выберите аудиофайл.";
  }
  return file.error || "Не удалось добавить файл.";
};

export const AddMusicModal = ({ onClose, onImported }: AddMusicModalProps) => {
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const processingRef = useRef(false);
  const dropZoneRef = useRef<HTMLDivElement>(null);

  const startImport = useCallback(
    async (paths: string[]) => {
      if (processingRef.current || paths.length === 0) return;

      processingRef.current = true;
      setDialogError(null);
      setIsDragging(false);
      setFiles(
        paths.map(
          (path): ImportFile => ({
            path,
            name: getFileName(path),
            status: "waiting",
          }),
        ),
      );
      const importedTracks: Track[] = [];

      for (const [index, path] of paths.entries()) {
        setFiles((previous) =>
          previous.map((file, fileIndex) =>
            fileIndex === index ? { ...file, status: "copying" } : file,
          ),
        );

        try {
          const track = await importTrack(path);
          importedTracks.push(track);
          setFiles((previous) =>
            previous.map((file, fileIndex) =>
              fileIndex === index ? { ...file, status: "added" } : file,
            ),
          );
        } catch (importError) {
          const errorMessage = String(importError);
          const status: ImportFileStatus = errorMessage.includes(
            "Track already exists",
          )
            ? "duplicate"
            : "error";

          setFiles((previous) =>
            previous.map((file, fileIndex) =>
              fileIndex === index
                ? { ...file, status, error: errorMessage }
                : file,
            ),
          );
        }
      }

      if (importedTracks.length > 0) onImported(importedTracks);

      processingRef.current = false;
    },
    [onImported],
  );

  useEffect(() => {
    let active = true;
    const listener = getCurrentWebview().onDragDropEvent((event) => {
      if (!active) return;

      const payload = event.payload;

      if (payload.type === "leave") {
        setIsDragging(false);
        return;
      }

      const bounds = dropZoneRef.current?.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      const x = payload.position.x / scale;
      const y = payload.position.y / scale;
      const isInsideDropZone = Boolean(
        bounds &&
        x >= bounds.left &&
        x <= bounds.right &&
        y >= bounds.top &&
        y <= bounds.bottom,
      );

      if (payload.type === "enter" || payload.type === "over") {
        setIsDragging(isInsideDropZone);
      }

      if (payload.type === "drop") {
        setIsDragging(false);
        if (isInsideDropZone) void startImport(payload.paths);
      }
    });

    return () => {
      active = false;
      listener.then((unlisten) => unlisten());
    };
  }, [startImport]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleChooseFiles = async () => {
    try {
      const selection = await open({
        multiple: true,
        directory: false,
        filters: [
          {
            name: "Audio files",
            extensions: ["mp3", "wav", "flac", "m4a", "ogg"],
          },
        ],
      });

      if (!selection) return;
      void startImport(Array.isArray(selection) ? selection : [selection]);
    } catch (error) {
      setDialogError(String(error));
    }
  };

  const completedCount = files.filter(
    (file) =>
      file.status === "added" ||
      file.status === "duplicate" ||
      file.status === "error",
  ).length;
  const progress = files.length ? (completedCount / files.length) * 100 : 0;
  const isProcessing = files.some(
    (file) => file.status === "copying" || file.status === "waiting",
  );
  const isComplete = files.length > 0 && !isProcessing;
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

  const handleChooseOtherFiles = () => {
    setFiles([]);
    setDialogError(null);
  };

  return (
    <div className={s.backdrop} onMouseDown={onClose}>
      <section
        className={[
          s.modal,
          files.length > 0 && s.processingModal,
          isComplete && s.resultModal,
        ]
          .filter(Boolean)
          .join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-music-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className={s.header}>
          <div>
            <h2 id="add-music-title">
              {!files.length
                ? "Добавить музыку"
                : isProcessing
                  ? "Добавляем музыку"
                  : addedCount > 0
                    ? "Музыка добавлена"
                    : "Обработка завершена"}
            </h2>
            <p>
              {!files.length
                ? "Ваша коллекция хранится на этом устройстве"
                : isProcessing
                  ? "Обрабатываем файлы по очереди"
                  : summary}
            </p>
          </div>
          <IconButton name="close" aria-label="Закрыть" onClick={onClose} />
        </header>

        {files.length === 0 ? (
          <>
            <div
              ref={dropZoneRef}
              className={`${s.dropZone} ${isDragging ? s.dragging : ""}`}
            >
              <Icon name="upload" className={s.uploadIcon} />
              <strong>Перетащите аудиофайлы сюда</strong>
              <span>или выберите их на устройстве</span>
              <Button
                variant="primary"
                icon="plus"
                onClick={() => void handleChooseFiles()}
              >
                Выбрать файлы
              </Button>
            </div>
            <p className={s.formats}>MP3 · WAV · FLAC · M4A · OGG</p>
            <p className={s.note}>
              Файлы копируются в библиотеку. Оригиналы сохраняются.
            </p>
            {dialogError && (
              <p className={s.error} role="alert">
                {dialogError}
              </p>
            )}
            <footer className={s.actions}>
              <Button
                variant="default"
                onClick={onClose}
                className={s.closeButton}
              >
                Отмена
              </Button>
            </footer>
          </>
        ) : isProcessing ? (
          <>
            <ul className={s.fileList} aria-live="polite">
              {files.map((file, index) => (
                <li className={s.fileRow} key={`${file.path}-${index}`}>
                  <span className={s.fileName} title={file.name}>
                    {file.name}
                  </span>
                  <span className={s.fileStatus}>
                    {file.status === "added" && "Добавлен"}
                    {file.status === "copying" && "Копирование..."}
                    {file.status === "waiting" && "В очереди"}
                    {file.status === "duplicate" && "Пропущен"}
                    {file.status === "error" && (
                      <span className={s.error} title={file.error}>
                        Ошибка
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div
              className={s.progressTrack}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={files.length}
              aria-valuenow={completedCount}
              aria-label="Загрузка файлов"
            >
              <span
                className={s.progressValue}
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className={s.progressText}>
              {completedCount} из {files.length} файлов
            </p>
            <p className={s.note}>
              {isProcessing
                ? "Не закрывайте приложение до завершения"
                : "Обработка файлов завершена"}
            </p>
          </>
        ) : (
          <>
            <div
              className={`${s.resultBanner} ${addedCount === 0 ? s.resultBannerEmpty : ""}`}
            >
              <span className={s.successIcon} aria-hidden="true">
                ✓
              </span>
              <div>
                <strong>
                  {addedCount > 0
                    ? `${addedCount} ${pluralize(addedCount, "новый трек", "новых трека", "новых треков")} в вашей библиотеке`
                    : "Новых треков нет"}
                </strong>
                <span>
                  {addedCount > 0
                    ? "Можно начинать слушать"
                    : "Проверьте дубликаты и неподдерживаемые файлы ниже"}
                </span>
              </div>
            </div>

            {issueFiles.length > 0 && (
              <ul className={s.resultList}>
                {issueFiles.map((file, index) => (
                  <li className={s.resultFile} key={`${file.path}-${index}`}>
                    <strong>{file.name}</strong>
                    <span
                      className={
                        file.status === "duplicate" ? s.duplicateText : s.error
                      }
                    >
                      {getImportErrorLabel(file)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <footer className={s.resultActions}>
              <Button variant="default" onClick={handleChooseOtherFiles}>
                Выбрать другие
              </Button>
              <Button variant="primary" onClick={onClose}>
                В библиотеку
              </Button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
};
