import {
  updateTrackCover,
  updateTrackMetadata,
  type UpdateTrackMetadata,
} from "@/entities/track";

export async function saveTrackChanges(
  id: string,
  metadata: UpdateTrackMetadata,
  coverPath: string | null,
) {
  const track = await updateTrackMetadata(id, metadata);
  return coverPath ? updateTrackCover(id, coverPath) : track;
}
