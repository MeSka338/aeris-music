import { useRef, useState } from "react";
import { DownloadQueueModal, type DownloadDraft } from "./DownloadQueueModal";
import { open } from "@tauri-apps/plugin-dialog";
import {
  downloadYoutube,
  type CookiesBrowser,
  type DownloadDestination,
  discardYoutubeDownload,
  saveYoutubeTrack,
  listenYoutubeDownloadProgress,
} from "@/entities/track/api/downloader";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";
import { TextField } from "@/shared/ui/TextField";
import s from "./MusicDownloader.module.scss";

const destinationOptions: {
  value: DownloadDestination;
  title: string;
  description: string;
}[] = [
  {
    value: "library",
    title: "В библиотеку приложения",
    description: "Треки появятся в вашей коллекции.",
  },
  {
    value: "folder",
    title: "В выбранную папку",
    description: "Сохранить файлы на устройстве.",
  },
  {
    value: "both",
    title: "В библиотеку и папку",
    description: "Сохранить файлы и добавить их в коллекцию.",
  },
];

export function MusicDownloader({ isActive = true }: { isActive?: boolean }) {
  const [url, setUrl] = useState("");
  const [destination, setDestination] = useState<DownloadDestination>("library");
  const [folderPath, setFolderPath] = useState("");
  const [cookiesBrowser, setCookiesBrowser] = useState<CookiesBrowser | "">("");
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<DownloadDraft[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const operationInProgress = useRef(false);
  const downloading = useRef(false);
  const updateItem = (item: DownloadDraft) => setItems((list) => list.map((current) => current.id === item.id ? item : current));

  const chooseFolder = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (typeof selected === "string") setFolderPath(selected);
    } catch (selectionError) {
      setError(String(selectionError));
    }
  };

  const handleDownload = async () => {
    if (operationInProgress.current || downloading.current || sessionId) return;
    downloading.current = true;
    setError(null);
    setSummary(null);
    setItems([]);
    setIsQueueOpen(true);
    setIsDownloading(true);
    const id = crypto.randomUUID();
    setSessionId(id);
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listenYoutubeDownloadProgress((progress) => {
        if (progress.sessionId !== id) return;
        if (progress.items) setItems(progress.items);
        if (progress.item) updateItem(progress.item);
      });
      const result = await downloadYoutube(id, url.trim(), cookiesBrowser || undefined);
      setItems(result.items);
      setSummary(`Скачано: ${result.items.filter((item) => item.status === "ready").length}. Ошибок: ${result.items.filter((item) => item.status === "failed").length}.`);
    } catch (downloadError) {
      const message = String(downloadError).replace(/^Error: /, "");
      setError(message.includes("Sign in to confirm")
        ? "YouTube просит подтвердить вход. Выберите браузер, где вы вошли в YouTube, и повторите загрузку."
        : message);
    } finally {
      unlisten?.();
      downloading.current = false;
      setIsDownloading(false);
    }
  };

  const handleRemove = async (itemId: string) => {
    if (!sessionId || operationInProgress.current || downloading.current) return;
    operationInProgress.current = true;
    setIsSaving(true);
    setError(null);
    try {
      await discardYoutubeDownload(sessionId, itemId);
      setItems((list) => list.map((item) => item.id === itemId ? { ...item, status: "removed", error: null, track: null, coverPath: null, customCoverPath: undefined, customCoverUrl: undefined } : item));
    } catch (error) {
      setError(String(error));
    } finally {
      operationInProgress.current = false;
      setIsSaving(false);
    }
  };

  const handleSave = async () => {
    if (!sessionId || operationInProgress.current || downloading.current) return;
    operationInProgress.current = true;
    setIsSaving(true);
    setError(null);
    // The library prepends each track, so save from last to first to preserve playlist order.
    for (const item of items.filter((item) => item.status === "ready" && item.track).reverse()) {
      try {
        const track = item.track!;
        await saveYoutubeTrack(sessionId, item.id, {
          title: track.title, artist: track.artist, album: track.album, genre: track.genre,
        }, item.customCoverPath || null, destination, folderPath);
        updateItem({ ...item, status: "saved", error: null });
      } catch (error) {
        updateItem({ ...item, error: `Не удалось сохранить: ${String(error)}` });
      }
    }
    operationInProgress.current = false;
    setIsSaving(false);
  };

  const handleCloseQueue = async () => {
    if (operationInProgress.current || !sessionId) return;
    if (downloading.current) {
      setIsQueueOpen(false);
      return;
    }
    operationInProgress.current = true;
    setIsSaving(true);
    try {
      await discardYoutubeDownload(sessionId);
      setSummary(`Сохранено: ${items.filter((item) => item.status === "saved").length}. Несохранённые файлы удалены.`);
      setSessionId(null);
      setItems([]);
      setIsQueueOpen(false);
    } catch (error) {
      setError(`Не удалось удалить временные файлы: ${String(error)}`);
    } finally {
      operationInProgress.current = false;
      setIsSaving(false);
    }
  };

  const needsFolder = destination !== "library";

  return (
    <section className={s.root} hidden={!isActive}>
      <header className={s.pageHeader}>
        <span className={s.eyebrow}>МУЗЫКА</span>
        <h1>Скачать музыку</h1>
        <p>Добавьте аудио из YouTube в свою коллекцию или сохраните на устройстве.</p>
      </header>

      <div className={s.form}>

        <fieldset className={s.platformFieldset}>
          <legend>Платформа</legend>
          <div className={`${s.platformCard} ${s.platformActive}`}>
            <span className={s.youtubeMark} aria-hidden="true">▶</span>
            <span>
              <strong>YouTube</strong>
              <small>Видео и плейлисты</small>
            </span>
            <span className={s.available}>Доступно</span>
          </div>
        </fieldset>

        <TextField
          label="Ссылка на трек или плейлист"
          type="url"
          placeholder="https://www.youtube.com/watch?v=..."
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          disabled={Boolean(sessionId)}
          required
        />
        <p className={s.hint}>Можно вставить ссылку на отдельное видео или плейлист.</p>

        <label className={s.browserField}>
          <span>Авторизация YouTube (необязательно)</span>
          <select
            className={s.browserSelect}
            value={cookiesBrowser}
            onChange={(event) =>
              setCookiesBrowser(event.target.value as CookiesBrowser | "")
            }
            disabled={Boolean(sessionId)}
          >
            <option value="">Не использовать cookies браузера</option>
            <option value="safari">Safari</option>
            <option value="chrome">Google Chrome</option>
            <option value="firefox">Firefox</option>
            <option value="edge">Microsoft Edge</option>
            <option value="brave">Brave</option>
            <option value="chromium">Chromium</option>
            <option value="opera">Opera</option>
            <option value="vivaldi">Vivaldi</option>
            <option value="whale">Whale</option>
          </select>
          <small>
            Cookies будут прочитаны из выбранного браузера только при запуске загрузки.
          </small>
        </label>

        <fieldset className={s.destinationFieldset}>
          <legend>Куда сохранить</legend>
          <div className={s.destinationOptions}>
            {destinationOptions.map((option) => (
              <label
                className={`${s.destinationCard} ${destination === option.value ? s.destinationSelected : ""}`}
                key={option.value}
              >
                <input
                  type="radio"
                  name="download-destination"
                  value={option.value}
                  checked={destination === option.value}
                  onChange={() => setDestination(option.value)}
                  disabled={Boolean(sessionId)}
                />
                <span className={s.radioMark} />
                <span className={s.destinationText}>
                  <strong>{option.title}</strong>
                  <small>{option.description}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {needsFolder && (
          <div className={s.folderPicker}>
            <div className={s.folderPath} title={folderPath || undefined}>
              <Icon name="upload" />
              <span>{folderPath || "Папка не выбрана"}</span>
            </div>
            <Button onClick={() => void chooseFolder()} disabled={Boolean(sessionId)}>
              Выбрать папку
            </Button>
          </div>
        )}

        {error && <p className={s.error} role="alert">{error}</p>}
        {summary && <p className={s.result} role="status">{summary}</p>}
        {sessionId && <Button onClick={() => setIsQueueOpen(true)}>
          {isDownloading ? "Показать ход скачивания" : "Открыть скачанные треки"}
        </Button>}

        <Button
          className={s.submitButton}
          variant="primary"
          icon="upload"
          onClick={() => void handleDownload()}
          disabled={Boolean(sessionId) || !url.trim() || (needsFolder && !folderPath)}
        >
          {isDownloading ? "Скачиваем…" : "Скачать музыку"}
        </Button>
        <p className={s.disclaimer}>
          Скачивайте только материалы, на которые у вас есть права или разрешение автора.
        </p>
      </div>
      {isQueueOpen && isActive && sessionId && <DownloadQueueModal
        items={items}
        isDownloading={isDownloading}
        isSaving={isSaving}
        destination={destination}
        error={error}
        onChange={updateItem}
        onRemove={handleRemove}
        onSave={() => void handleSave()}
        onClose={() => void handleCloseQueue()}
      />}
    </section>
  );
}
