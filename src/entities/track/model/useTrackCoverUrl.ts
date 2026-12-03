import { useEffect, useState } from "react";
import { getCoverUrl } from "../api/library";
import type { Track } from "./types";
export function useTrackCoverUrl(track: Track | null) {
  const coverFileName = track?.coverFileName ?? null;
  const [resolved, setResolved] = useState<{
    fileName: string | null;
    url: string | null;
  }>({ fileName: null, url: null });
  useEffect(() => {
    let active = true;
    if (!coverFileName) return;
    getCoverUrl({ coverFileName })
      .then((url) => {
        if (active) setResolved({ fileName: coverFileName, url });
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [coverFileName]);
  return resolved.fileName === coverFileName ? resolved.url : null;
}
