import { useState } from "react";
import type { UpdateTrackMetadata } from "@/entities/track/model/types";
import { readImageAsDataUrl } from "@/shared/lib/files/readImage";
import type { DownloadDraft } from "./types";
export function useDownloadDraftEditor(
  items: DownloadDraft[],
  onChange: (item: DownloadDraft) => void,
) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = items.find((item) => item.id === editingId);
  const apply = async (
    metadata: UpdateTrackMetadata,
    coverPath: string | null,
  ) => {
    if (!editing?.track) throw new Error("Трек не найден");
    const customCoverUrl = coverPath
      ? await readImageAsDataUrl(coverPath)
      : editing.customCoverUrl;
    const track = { ...editing.track, ...metadata };
    onChange({
      ...editing,
      track,
      title: track.title,
      customCoverPath: coverPath || editing.customCoverPath,
      customCoverUrl,
      error: null,
    });
    return track;
  };
  return {
    editing,
    edit: setEditingId,
    close: () => setEditingId(null),
    apply,
  };
}
