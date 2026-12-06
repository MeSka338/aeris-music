import type { AudioTrack } from "@/shared/lib/audio/types";
import { getCoverUrl } from "./library";

/** Give iOS a small, self-contained image instead of an app-only asset URL. */
export async function resolveMediaArtwork(
  track: AudioTrack,
): Promise<MediaImage[]> {
  const coverUrl = await getCoverUrl(track);
  if (!coverUrl) return [];
  const response = await fetch(coverUrl);
  if (!response.ok) throw new Error("Не удалось загрузить обложку");
  const objectUrl = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Не удалось прочитать обложку"));
      image.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Не удалось подготовить обложку");
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      128,
      128,
    );
    return [
      {
        src: canvas.toDataURL("image/png"),
        sizes: "128x128",
        type: "image/png",
      },
    ];
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
