import { useCallback, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { importTrack } from "@/entities/track/api/library";
import type { Track } from "@/entities/track/model/types";
import type { ImportFile, ImportFileStatus } from "./types";
import { getImportStats } from "../lib/getImportStats";

const getFileName = (path: string) => {
  if (path.startsWith("file://")) {
    try {
      return decodeURIComponent(new URL(path).pathname.split("/").pop() || path);
    } catch {
      // Keep the original name if the picker returns a malformed URL.
    }
  }
  return path.split(/[\\/]/).pop() || path;
};

export function useMusicImport(onImported: (tracks: Track[]) => void) {
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const processingRef = useRef(false);

  const updateFile = (index: number, patch: Partial<ImportFile>) => {
    setFiles((previous) =>
      previous.map((file, fileIndex) =>
        fileIndex === index ? { ...file, ...patch } : file,
      ),
    );
  };

  const startImport = useCallback(
    async (paths: string[]) => {
      if (processingRef.current || paths.length === 0) return;
      processingRef.current = true;
      setDialogError(null);
      setFiles(
        paths.map((path): ImportFile => ({
          path,
          name: getFileName(path),
          status: "waiting",
        })),
      );
      const importedTracks: Track[] = [];
      for (const [index, path] of paths.entries()) {
        updateFile(index, { status: "copying" });
        try {
          const track = await importTrack(path);
          importedTracks.push(track);
          updateFile(index, { status: "added" });
        } catch (importError) {
          const errorMessage = String(importError);
          const status: ImportFileStatus = errorMessage.includes(
            "Track already exists",
          )
            ? "duplicate"
            : "error";
          updateFile(index, { status, error: errorMessage });
        }
      }
      try {
        if (importedTracks.length > 0) onImported(importedTracks);
      } finally {
        processingRef.current = false;
      }
    },
    [onImported],
  );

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

  const handleChooseOtherFiles = () => {
    setFiles([]);
    setDialogError(null);
  };

  return {
    files,
    dialogError,
    startImport,
    handleChooseFiles,
    handleChooseOtherFiles,
    ...getImportStats(files),
  };
}
