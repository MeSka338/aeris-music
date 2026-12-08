import { audioEngine } from "./audioEngineInstance";
export async function togglePlayback() {
  if (audioEngine.getState().isPlaying) await audioEngine.pause();
  else await audioEngine.play();
}
