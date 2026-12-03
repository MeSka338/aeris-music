import type { IconName } from "@/shared/ui/Icon";
import { togglePlayback } from "@/shared/lib/audio/togglePlayback";
import type { ChangeEvent } from "react";
import type { AudioState } from "@/shared/lib/audio/AudioEngine";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";

export const useMusicPlayerControls = (audioState: AudioState) => {
  const handlePlayPause = async () => {
    try {
      await togglePlayback();
    } catch (error) {
      console.error("Playback failed:", error);
    }
  };

  const handleRepeat = () => {
    audioEngine.setRepeatMode(audioState.repeatMode === "one" ? "off" : "one");
  };

  const handlePrev = async () => {
    await audioEngine.previous();
  };

  const handleNext = async () => {
    await audioEngine.next();
  };

  const handleShuffle = () => {
    audioEngine.toggleShuffle();
  };

  const handleSeek = (event: ChangeEvent<HTMLInputElement>) => {
    audioEngine.seek(Number(event.target.value));
  };

  const handleVolumeChange = (volume: number) => {
    audioEngine.setVolume(volume);

    if (audioState.isMuted && volume > 0) {
      audioEngine.toggleMute();
    }
  };

  const handleVolumeInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleVolumeChange(Number(event.target.value) / 100);
  };

  const handleToggleMute = () => {
    audioEngine.toggleMute();
  };

  const isSilent = audioState.isMuted || audioState.volume === 0;
  const volumeIcon: IconName = isSilent
    ? "volumeMuted"
    : audioState.volume < 0.5
      ? "volumeLow"
      : "volume";
  const volumePercent = Math.round(
    (audioState.isMuted ? 0 : audioState.volume) * 100,
  );

  return {
    handlePlayPause,
    handleRepeat,
    handlePrev,
    handleNext,
    handleShuffle,
    handleSeek,
    handleVolumeInputChange,
    handleToggleMute,
    volumeIcon,
    volumePercent,
  };
};
