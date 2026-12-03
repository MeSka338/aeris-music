import { audioEngine } from "./audioEngineInstance";
export async function togglePlayback() {
  if (audioEngine.getState().isPlaying) audioEngine.pause();
  else await audioEngine.play();
}
