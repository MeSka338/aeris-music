import { useRef, useState } from "react";
import {
  downloadYoutube,
  discardYoutubeDownload,
  saveYoutubeTrack,
  listenYoutubeDownloadProgress,
} from "@/entities/track/api/downloader";
import { getDownloadStats } from "../lib/getDownloadStats";
import type { DownloadDraft, DownloadSettings } from "./types";
export function useDownloadSession(
  { url, destination, folderPath, cookiesBrowser }: DownloadSettings,
  onLibraryChange?: () => void | Promise<void>,
) {
  const [items, setItems] = useState<DownloadDraft[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const operationInProgress = useRef(false);
  const downloading = useRef(false);
  const updateItem = (item: DownloadDraft) =>
    setItems((items) =>
      items.map((current) => (current.id === item.id ? item : current)),
    );
  const runSessionOperation = async (action: () => Promise<void>) => {
    if (!sessionId || operationInProgress.current || downloading.current)
      return;
    operationInProgress.current = true;
    setIsSaving(true);
    setError(null);
    try {
      await action();
    } catch (error) {
      setError(String(error));
    } finally {
      operationInProgress.current = false;
      setIsSaving(false);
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
      const result = await downloadYoutube(
        id,
        url.trim(),
        cookiesBrowser || undefined,
      );
      setItems(result.items);
      setSummary(
        `Скачано: ${getDownloadStats(result.items).ready}. Ошибок: ${getDownloadStats(result.items).failed}.`,
      );
    } catch (downloadError) {
      const message = String(downloadError).replace(/^Error: /, "");
      setError(
        message.includes("Sign in to confirm")
          ? "Сервис просит подтвердить вход. Выберите браузер, где вы авторизованы, и повторите загрузку."
          : message,
      );
    } finally {
      unlisten?.();
      downloading.current = false;
      setIsDownloading(false);
    }
  };

  const handleRemove = (id: string) =>
    runSessionOperation(async () => {
      await discardYoutubeDownload(sessionId!, id);
      setItems((items) =>
        items.map((item) =>
          item.id === id
            ? {
                ...item,
                status: "removed",
                track: null,
                error: null,
                coverPath: null,
                customCoverPath: undefined,
                customCoverUrl: undefined,
              }
            : item,
        ),
      );
    });
  const handleSave = () =>
    runSessionOperation(async () => {
      // The library prepends tracks, so commit drafts in reverse playlist order.
      for (const item of items
        .filter((item) => item.status === "ready" && item.track)
        .reverse()) {
        try {
          const { title, artist, album, genre } = item.track!;
          await saveYoutubeTrack(
            sessionId!,
            item.id,
            { title, artist, album, genre },
            item.customCoverPath || null,
            destination,
            folderPath,
          );
          updateItem({ ...item, status: "saved", error: null });
        } catch (error) {
          updateItem({
            ...item,
            error: `Не удалось сохранить: ${String(error)}`,
          });
        }
      }
      if (destination !== "folder") await onLibraryChange?.();
    });
  const handleCloseQueue = async () => {
    if (operationInProgress.current || !sessionId) return;
    if (downloading.current) {
      setIsQueueOpen(false);
      return;
    }
    await runSessionOperation(async () => {
      await discardYoutubeDownload(sessionId);
      setSummary(
        `Сохранено: ${getDownloadStats(items).saved}. Несохранённые файлы удалены.`,
      );
      setSessionId(null);
      setItems([]);
      setIsQueueOpen(false);
    });
  };
  return {
    items,
    sessionId,
    isQueueOpen,
    isDownloading,
    isSaving,
    error,
    summary,
    updateItem,
    handleDownload,
    handleRemove,
    handleSave,
    handleCloseQueue,
    openQueue: () => setIsQueueOpen(true),
  };
}
