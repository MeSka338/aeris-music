import { useEffect, useState } from "react";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
export function useAudioState() {
  const [state, setState] = useState(() => audioEngine.getState());
  useEffect(() => audioEngine.subscribe(setState), []);
  return state;
}
