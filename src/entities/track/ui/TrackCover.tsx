import { useTrackCoverUrl } from "../model/useTrackCoverUrl";
import type { Track } from "../model/types";

type TrackCoverProps = {
  track: Track;
};

export function TrackCover({ track }: TrackCoverProps) {
  const coverUrl = useTrackCoverUrl(track);

  if (!coverUrl) {
    return <span>No cover</span>;
  }

  return (
    <img
      src={coverUrl}
      alt={`${track.title} cover`}
      width={48}
      height={48}
    />
  );
}
