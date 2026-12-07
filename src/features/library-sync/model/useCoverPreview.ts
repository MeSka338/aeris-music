import { useEffect, useState } from "react";
import { syncApi } from "@/entities/sync-session";

export function useCoverPreview(hash: string | null, side: "local" | "remote") {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (!hash) return;
    let disposed = false;
    void syncApi
      .previewCover(side, hash)
      .then((url) => {
        if (!disposed) setUrl(url);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
    };
  }, [hash, side]);
  return { url, failed };
}
