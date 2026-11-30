import { useEffect, useState } from "react";
import { formatTime } from "@/shared/utils/formatTime";
import type { AudioState } from "@/shared/lib/audio/AudioEngine";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { getCoverUrl } from "@/entities/track/api/library";
import { Icon } from "@/shared/ui/Icon";
import { IconButton } from "@/shared/ui/IconButton";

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

  const handlePlayPause = async () => {
    if (audioState.isPlaying) {
      audioEngine.pause();
    } else {
      try {
        await audioEngine.play();
      } catch (error) {
        console.error("Playback failed:", error);
      }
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

  const handleShufle = () => {
    audioEngine.toggleShuffle();
  };

  const isSilent = audioState.isMuted || audioState.volume === 0;

  const volumeIcon = isSilent
    ? "volumeMuted"
    : audioState.volume < 0.5
      ? "volumeLow"
      : "volume";

  const handleVolumeChange = (volume: number) => {
    audioEngine.setVolume(volume);

    if (audioState.isMuted && volume > 0) {
      audioEngine.toggleMute();
    }
  };

  return (
    <div className={s.root}>
      <div className={s.trackInfo}>
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={`${trackTitle} cover`}
            className={s.trackCover}
          />
        ) : (
          <div className={s.trackCoverFallback} aria-label="No cover">
            <Icon name="question" />
          </div>
        )}
        <div className={s.trackTitle}>
          <p className={s.trackName}>{trackTitle}</p>
          <p className={s.trackAlbum}>{currentTrack?.album ?? ""}</p>
        </div>
      </div>
      <div className={s.controlsWrapper}>
        <div className={s.controls}>
          <IconButton
            name="shuffle"
            onClick={handleShufle}
            aria-label="Shuffle"
            aria-pressed={audioState.isShuffle}
          />
          <IconButton
            name="prev"
            onClick={handlePrev}
            aria-label="Previous track"
          />

          <IconButton
            name={audioState.isPlaying ? "pause" : "play"}
            variant="accent"
            onClick={handlePlayPause}
            disabled={!audioState.trackName}
            aria-label={audioState.isPlaying ? "Pause" : "Play"}
          />

          <IconButton
            name="next"
            onClick={handleNext}
            aria-label="Next track"
          />
          <IconButton
            name="repeat"
            onClick={handleRepeat}
            aria-label="Repeat current track"
            aria-pressed={audioState.repeatMode === "one"}
          />
        </div>

        <div className={s.trackTime}>
          <p>{formatTime(audioState.currentTime)}</p>
          <input
            type="range"
            min={0}
            max={audioState.duration || 0}
            step={0.1}
            value={audioState.currentTime}
            disabled={!audioState.duration}
            onChange={(event) => audioEngine.seek(Number(event.target.value))}
          />

          <p>{formatTime(audioState.duration)}</p>
        </div>
      </div>
      <div className={s.volumeControls}>
        <IconButton
          name={volumeIcon}
          aria-label={audioState.isMuted ? "Unmute" : "Mute"}
          onClick={() => {
            audioEngine.toggleMute();
          }}
        />

        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round((audioState.isMuted ? 0 : audioState.volume) * 100)}
          onChange={(event) => {
            handleVolumeChange(Number(event.target.value) / 100);
          }}
        />

        <span>
          {Math.round((audioState.isMuted ? 0 : audioState.volume) * 100)}%
        </span>
      </div>
    </div>
  );
};
