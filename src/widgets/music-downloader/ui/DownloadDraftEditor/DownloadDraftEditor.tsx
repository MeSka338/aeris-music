import { convertFileSrc } from "@tauri-apps/api/core";
import { EditTrackModal } from "@/features/edit-track";
import type { SaveTrack } from "@/features/edit-track/model/useEditTrackForm";
import type { DownloadDraft } from "../../model/types";
export function DownloadDraftEditor({
  item,
  onSave,
  onClose,
}: {
  item: DownloadDraft;
  onSave: SaveTrack;
  onClose: () => void;
}) {
  if (!item.track) return null;
  return (
    <EditTrackModal
      key={item.id}
      track={item.track}
      initialCoverUrl={
        item.customCoverUrl ||
        (item.coverPath ? convertFileSrc(item.coverPath) : null)
      }
      saveLabel="Применить изменения"
      onClose={onClose}
      onSave={onSave}
      onUpdated={onClose}
    />
  );
}
