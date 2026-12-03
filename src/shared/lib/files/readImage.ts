import { readFile } from "@tauri-apps/plugin-fs";
export async function readImageBlob(path: string) {
  const data = await readFile(path);
  return new Blob([data], {
    type: path.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg",
  });
}
export async function readImageAsDataUrl(path: string): Promise<string> {
  const blob = await readImageBlob(path);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Не удалось прочитать обложку"));
    reader.readAsDataURL(blob);
  });
}
