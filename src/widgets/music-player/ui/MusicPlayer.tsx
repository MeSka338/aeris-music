import { useAudioState } from "@/shared/hooks/useAudioState";
import { useTrackCoverUrl } from "@/entities/track/model/useTrackCoverUrl";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { useMusicPlayerControls } from "@/widgets/music-player/model";
import { TrackInfo } from "./track-info";
import { ControlsWrapper } from "./controls-wrapper";
import { VolumeControls } from "./volume-controls";

import s from "./MusicPlayer.module.scss";
import { resolveMediaArtwork } from "@/entities/track/api/mediaArtwork";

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
import { registerMediaControls } from "@/shared/lib/audio/mediaControls";
