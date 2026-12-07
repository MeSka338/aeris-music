import {
  useAudioState,
  useTrackCoverUrl,
  audioEngine,
  resolveMediaArtwork,
  registerMediaControls,
} from "@/entities/track";

import { useMusicPlayerControls } from "../../model";
import { TrackInfo } from "../TrackInfo";
import { ControlsWrapper } from "../ControlsWrapper";
import { VolumeControls } from "../VolumeControls";

import s from "./MusicPlayer.module.scss";

export const MusicPlayer = () => {
  useEffect(
    () =>
      registerMediaControls(audioEngine, {
        resolveArtwork: resolveMediaArtwork,
      }),
    [],
  );
  const audioState = useAudioState();
  const currentTrack = audioEngine.getCurrentTrack();
  const coverUrl = useTrackCoverUrl(currentTrack);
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
        icon={volumeIcon}
        isMuted={audioState.isMuted}
        volumePercent={volumePercent}
        onToggleMute={handleToggleMute}
        onVolumeChange={handleVolumeInputChange}
      />
    </div>
  );
};
import { useEffect } from "react";
