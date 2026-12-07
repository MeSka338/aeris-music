import { AudioEngine } from "./AudioEngine";

import { createNativeAudioBridge } from "./nativeAudio";

export const audioEngine = new AudioEngine(createNativeAudioBridge());
