import {
  updateTrackCover,
  updateTrackMetadata,
} from "@/entities/track/api/library";
import type { UpdateTrackMetadata } from "@/entities/track/model/types";
export async function saveTrackChanges(
  id: string,
  metadata: UpdateTrackMetadata,
  coverPath: string | null,
) {
  const track = await updateTrackMetadata(id, metadata);
  return coverPath ? updateTrackCover(id, coverPath) : track;
}
