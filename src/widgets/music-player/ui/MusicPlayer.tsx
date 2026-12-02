import { useEffect, useState } from "react";
import type { AudioState } from "@/shared/lib/audio/AudioEngine";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { getCoverUrl } from "@/entities/track/api/library";
import { useMusicPlayerControls } from "@/widgets/music-player/model";
import { TrackInfo } from "./track-info";
import { ControlsWrapper } from "./controls-wrapper";
import { VolumeControls } from "./volume-controls";

import s from "./MusicPlayer.module.scss";

const initialState: AudioState = {
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  isMuted: false,
  volume: 1,
  trackName: null,
  repeatMode: "off",
  isShuffle: false,
};

export const MusicPlayer = () => {
  const [audioState, setAudioState] = useState(initialState);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const currentTrack = audioEngine.getCurrentTrack();
  const trackTitle = currentTrack?.title || "Unknown";
  const {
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
  } = useMusicPlayerControls(audioState);

  useEffect(() => {
    return audioEngine.subscribe(setAudioState);
  }, []);

  useEffect(() => {
    let active = true;

    if (!currentTrack) {
      setCoverUrl(null);
      return;
    }

    getCoverUrl(currentTrack)
      .then((url) => {
        if (active) setCoverUrl(url);
      })
      .catch(console.error);

    return () => {
      active = false;
    };
  }, [audioState.trackName, currentTrack]);

  return (
    <div className={s.root}>
      <TrackInfo
        coverUrl={coverUrl}
        trackTitle={trackTitle}
        album={currentTrack?.album ?? ""}
      />
      <ControlsWrapper
        audioState={audioState}
        onPlayPause={handlePlayPause}
        onRepeat={handleRepeat}
        onPrevious={handlePrev}
        onNext={handleNext}
        onShuffle={handleShuffle}
        onSeek={handleSeek}
      />
      <VolumeControls
        icon={volumeIcon as "volumeMuted" | "volumeLow" | "volume"}
        isMuted={audioState.isMuted}
        volumePercent={volumePercent}
        onToggleMute={handleToggleMute}
        onVolumeChange={handleVolumeInputChange}
      />
    </div>
  );
};
