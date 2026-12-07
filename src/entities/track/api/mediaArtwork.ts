import type { AudioTrack } from "../model/playback/types";
import { getCoverUrl } from "./library";

/** Use a self-contained, full-size image for the iOS lock screen. */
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
    const size = Math.min(1024, image.naturalWidth, image.naturalHeight);
    canvas.width = canvas.height = size;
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
      size,
      size,
    );
    return [
      {
        src: canvas.toDataURL("image/png"),
        sizes: `${size}x${size}`,
        type: "image/png",
      },
    ];
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
