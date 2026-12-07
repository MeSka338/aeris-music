import { Icon } from "@/shared/ui/Icon";

import s from "./TrackInfo.module.scss";

type TrackInfoProps = {
  coverUrl: string | null;
  trackTitle: string;
  album: string;
};

export const TrackInfo = ({ coverUrl, trackTitle, album }: TrackInfoProps) => (
  <div className={s.root}>
    {coverUrl ? (
      <img src={coverUrl} alt={`${trackTitle} cover`} className={s.cover} />
    ) : (
      <div className={s.coverFallback} aria-label="No cover">
        <Icon name="music" />
      </div>
    )}
    <div className={s.title}>
      <p className={s.name}>{trackTitle}</p>
      <p className={s.album}>{album}</p>
    </div>
  </div>
);
