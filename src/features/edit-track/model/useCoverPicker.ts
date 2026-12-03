import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { readImageBlob } from "@/shared/lib/files/readImage";
export function useCoverPicker() {
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  const selectCover = async () => {
    try {
      const path = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png"] }],
      });
      if (!path) return;
      const blob = await readImageBlob(path);
      setPreviewUrl(URL.createObjectURL(blob));
      setCoverPath(path);
      setError(null);
    } catch (error) {
      setError(String(error));
    }
  };
  return { coverPath, previewUrl, error, selectCover };
}
