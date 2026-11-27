import { useEffect, useState } from "react";
import { getCoverUrl } from "../api/library";
import type { Track } from "../model/types";

type TrackCoverProps = {
  track: Track;
};

export function TrackCover({ track }: TrackCoverProps) {
  const [coverUrl, setCoverUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    setCoverUrl(null);

    getCoverUrl(track)
      .then((url) => {
        if (active) setCoverUrl(url);
      })
      .catch(console.error);

    return () => {
      active = false;
    };
  }, [track]);

  if (!coverUrl) {
    return <span>No cover</span>;
  }

  return (
    <img src={coverUrl} alt={`${track.title} cover`} width={48} height={48} />
  );
}
