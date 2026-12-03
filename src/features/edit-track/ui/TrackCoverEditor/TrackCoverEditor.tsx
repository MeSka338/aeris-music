import type { Track } from "@/entities/track/model/types";
import { TrackCover } from "@/entities/track/ui/TrackCover";
import { Button } from "@/shared/ui/Button";
import s from "./TrackCoverEditor.module.scss";
export function TrackCoverEditor({
  track,
  coverUrl,
  onSelectCover,
}: {
  track: Track;
  coverUrl?: string | null;
  onSelectCover: () => Promise<void>;
}) {
  return (
    <div className={s.coverSection}>
      <div className={s.coverPreview}>
        {coverUrl ? (
          <img src={coverUrl} alt="Предпросмотр обложки" />
        ) : (
          <TrackCover track={track} />
        )}
      </div>
      <div className={s.coverControls}>
        <span className={s.fieldLabel}>Обложка трека</span>
        <Button
          className={s.replaceButton}
          type="button"
          variant="default"
          icon="upload"
          onClick={onSelectCover}
        >
          Заменить обложку
        </Button>
        <span className={s.hint}>JPG или PNG</span>
      </div>
    </div>
  );
}
