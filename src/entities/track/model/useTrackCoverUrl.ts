import { useEffect, useState } from "react";
import { getCoverUrl } from "../api/library";
import type { Track } from "./types";
const covers = new Map<string, string>();
const loading = new Map<string, Promise<string | null>>();

export function preloadTrackCover(track: Pick<Track, "coverFileName">) {
  const name = track.coverFileName;
  if (!name) return Promise.resolve(null);
  if (covers.has(name)) return Promise.resolve(covers.get(name)!);
  if (!loading.has(name)) {
    const request = getCoverUrl(track)
      .then(async (url) => {
        if (!url) return null;
        const image = new Image();
        image.src = url;
        await image.decode();
        covers.set(name, url);
        return url;
      })
      .finally(() => loading.delete(name));
    loading.set(name, request);
  }
  return loading.get(name)!;
}

export function useTrackCoverUrl(track: Track | null) {
  const name = track?.coverFileName ?? null;
  const [resolved, setResolved] = useState<{
    name: string | null;
    url: string | null;
  }>({ name: null, url: null });
  useEffect(() => {
    let active = true;
    if (name)
      void preloadTrackCover({ coverFileName: name })
        .then((url) => {
          if (active) setResolved({ name, url });
        })
        .catch((error) => {
          if (active) setResolved({ name, url: null });
          console.error(error);
        });
    return () => {
      active = false;
    };
  }, [name]);
  // Retain the previous artwork only while the next image decodes; never flash a placeholder.
  return name ? (covers.get(name) ?? resolved.url) : null;
}
