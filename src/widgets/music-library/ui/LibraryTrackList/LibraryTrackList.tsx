import type { Track } from "@/entities/track/model/types";
import { TrackListItem } from "@/entities/track/ui/TrackListItem";
import { TrackListHeader } from "@/entities/track/ui/TrackListHeader";
import { formatTime } from "@/shared/utils/formatTime";
import s from "./LibraryTrackList.module.scss";
type Props = {
  tracks: Track[];
  currentTrackId?: string;
  isPlaying: boolean;
  selectedIds: Set<string>;
  isSelectionMode: boolean;
  onPlay: (track: Track) => void;
  onEdit: (track: Track) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string, shiftKey: boolean) => void;
};
export function LibraryTrackList({
  tracks,
  currentTrackId,
  isPlaying,
  selectedIds,
  isSelectionMode,
  onPlay,
  onEdit,
  onDelete,
  onSelect,
}: Props) {
  return (
    <ul className={s.trackList}>
      <TrackListHeader />
      {tracks.map((track, index) => (
        <TrackListItem
          key={track.id}
          track={track}
          index={index}
          duration={formatTime(track.duration)}
          isActive={currentTrackId === track.id}
          isPlaying={isPlaying}
          isSelected={selectedIds.has(track.id)}
          isSelectionMode={isSelectionMode}
          onPlay={() => onPlay(track)}
          onEdit={() => onEdit(track)}
          onDelete={() => onDelete(track.id)}
          onSelectionChange={(shift) => onSelect(track.id, shift)}
        />
      ))}
    </ul>
  );
}
