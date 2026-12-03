import clsx from "clsx";
import { TrackCover } from "@/entities/track/ui";
import type { Track } from "@/entities/track/model/types";
import { Icon } from "@/shared/ui/Icon";
import { TrackActionsMenu } from "../TrackActionsMenu";

import s from "./TrackListItem.module.scss";

type TrackListItemProps = {
  track: Track;
  duration: string;
  onPlay: () => void;
  onDelete: () => void;
  onEdit: () => void;
  index: number;
  isActive: boolean;
  isPlaying: boolean;
  isSelected: boolean;
  onSelectionChange: (shiftKey: boolean) => void;
  isSelectionMode: boolean;
};

export const TrackListItem = ({
  track,
  duration,
  onPlay,
  onDelete,
  onEdit,
  index,
  isActive,
  isPlaying,
  isSelected,
  onSelectionChange,
  isSelectionMode,
}: TrackListItemProps) => {

  return (
    <li className={clsx(s.root, isActive && s.active)}>
      <span className={s.trackNumber}>{index + 1}</span>
      <div className={s.cover}>
        <TrackCover track={track} />
        <button
          className={s.coverAction}
          type="button"
          onClick={onPlay}
          aria-label={isActive && isPlaying ? "Pause track" : "Play track"}
        >
          <Icon name={isActive && isPlaying ? "pause" : "play"} />
        </button>
      </div>
      <div className={s.trackInfo}>
        <button
          className={s.title}
          type="button"
          onClick={onPlay}
        >
          {track.title}
        </button>
        <span className={s.artist}>{track.artist ?? "Unknown artist"}</span>
      </div>
      <span className={s.album}>{track.album ?? "Unknown album"}</span>
      <span className={s.duration}>{duration}</span>
      <TrackActionsMenu
        key={String(isSelectionMode)}
        title={track.title}
        isSelectionMode={isSelectionMode}
        isSelected={isSelected}
        onSelectionChange={onSelectionChange}
        onEdit={onEdit}
        onDelete={onDelete}
        moreButtonClassName={s.moreButton}
      />
    </li>
  );
};
