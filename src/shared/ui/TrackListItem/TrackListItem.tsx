import { useState } from "react";
import { TrackCover } from "@/entities/track/ui";
import type { Track } from "@/entities/track/model/types";
import { Icon } from "@/shared/ui/Icon";
import { IconButton } from "@/shared/ui/IconButton";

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
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  return (
    <li className={`${s.root} ${isActive ? s.active : ""}`}>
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
        <button className={s.title} type="button" onClick={onPlay}>
          {track.title}
        </button>
        <span className={s.artist}>{track.artist ?? "Unknown artist"}</span>
      </div>
      <span className={s.album}>{track.album ?? "Unknown album"}</span>
      <span className={s.duration}>{duration}</span>
      <div className={s.actions}>
        {isSelectionMode ? (
          <input
            className={s.selectionCheckbox}
            type="checkbox"
            checked={isSelected}
            onChange={(event) =>
              onSelectionChange(
                "shiftKey" in event.nativeEvent && event.nativeEvent.shiftKey === true,
              )
            }
            aria-label={`Выбрать трек ${track.title} для удаления`}
          />
        ) : (
          <IconButton
            name="more"
            className={s.moreButton}
            aria-label="More track options"
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={() => setIsMenuOpen((isOpen) => !isOpen)}
          />
        )}
        {!isSelectionMode && isMenuOpen && (
          <div className={s.menu} role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                onEdit();
              }}
            >
              Edit
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                onDelete();
              }}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </li>
  );
};
