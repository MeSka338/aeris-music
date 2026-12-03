import type { Track } from "@/entities/track/model/types";
import { Button } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";
import { ModalHeader } from "@/shared/ui/ModalHeader";
import { ModalActions } from "@/shared/ui/ModalActions";
import { ErrorMessage } from "@/shared/ui/ErrorMessage";
import { useCoverPicker } from "../model/useCoverPicker";
import { useEditTrackForm, type SaveTrack } from "../model/useEditTrackForm";
import { saveTrackChanges } from "../model/saveTrackChanges";
import { TrackCoverEditor } from "./TrackCoverEditor";
import { TrackMetadataFields } from "./TrackMetadataFields";
import s from "./EditTrackModal.module.scss";

type EditTrackModalProps = {
  track: Track;
  onUpdated: (track: Track) => void;
  onClose: () => void;
  onSave?: SaveTrack;
  initialCoverUrl?: string | null;
  saveLabel?: string;
};
export function EditTrackModal({
  track,
  onUpdated,
  onClose,
  onSave,
  initialCoverUrl,
  saveLabel = "Сохранить",
}: EditTrackModalProps) {
  const cover = useCoverPicker();
  const save =
    onSave ?? ((metadata, path) => saveTrackChanges(track.id, metadata, path));
  const { register, errors, submitForm, isSaving, error } = useEditTrackForm(
    track,
    cover.coverPath,
    save,
    onUpdated,
  );
  return (
    <Modal
      onClose={onClose}
      closeDisabled={isSaving}
      labelledBy="edit-track-title"
      className={s.modal}
    >
      <ModalHeader
        titleId="edit-track-title"
        title="Редактировать трек"
        onClose={onClose}
        closeDisabled={isSaving}
      />
      <form className={s.form} onSubmit={submitForm}>
        <TrackCoverEditor
          track={track}
          coverUrl={cover.previewUrl || initialCoverUrl}
          onSelectCover={cover.selectCover}
        />
        <TrackMetadataFields register={register} errors={errors} />
        <ErrorMessage message={error || cover.error} />
        <ModalActions>
          <Button
            className={s.cancelButton}
            onClick={onClose}
            disabled={isSaving}
          >
            Отмена
          </Button>
          <Button
            className={s.saveButton}
            type="submit"
            variant="primary"
            disabled={isSaving}
          >
            {isSaving ? "Сохранение..." : saveLabel}
          </Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
