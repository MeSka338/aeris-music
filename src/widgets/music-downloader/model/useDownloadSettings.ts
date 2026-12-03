import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { DownloadSettings } from "./types";
export function useDownloadSettings() {
  const [settings, setSettings] = useState<DownloadSettings>({
    url: "",
    destination: "library",
    folderPath: "",
    cookiesBrowser: "",
  });
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<DownloadSettings>) =>
    setSettings((current) => ({ ...current, ...patch }));
  const chooseFolder = async () => {
    try {
      const folderPath = await open({ directory: true, multiple: false });
      if (typeof folderPath === "string") {
        update({ folderPath });
        setError(null);
      }
    } catch (error) {
      setError(String(error));
    }
  };
  return { settings, update, chooseFolder, error };
}
