import type { ChangeEvent } from "react";
import { formatTime } from "@/shared/utils/formatTime";
import type { AudioState } from "@/shared/lib/audio/AudioEngine";
import { IconButton } from "@/shared/ui/IconButton";
import { RangeSlider } from "@/shared/ui/RangeSlider";

import s from "./ControlsWrapper.module.scss";

type ControlsWrapperProps = {
  audioState: AudioState;
  onPlayPause: () => void;
  onRepeat: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onShuffle: () => void;
  onSeek: (event: ChangeEvent<HTMLInputElement>) => void;
};

export const ControlsWrapper = ({
  audioState,
  onPlayPause,
  onRepeat,
  onPrevious,
  onNext,
  onShuffle,
  onSeek,
}: ControlsWrapperProps) => (
  <div className={s.root}>
    <div className={s.controls}>
      <IconButton
        name="shuffle"
        onClick={onShuffle}
        aria-label="Shuffle"
        active={audioState.isShuffle}
      />
      <IconButton
        name="prev"
        onClick={onPrevious}
        aria-label="Previous track"
      />
      <IconButton
        name={audioState.isPlaying ? "pause" : "play"}
        variant="accent"
        onClick={onPlayPause}
        disabled={!audioState.trackName}
        aria-label={audioState.isPlaying ? "Pause" : "Play"}
      />
      <IconButton name="next" onClick={onNext} aria-label="Next track" />
      <IconButton
        name="repeat"
        onClick={onRepeat}
        active={audioState.repeatMode === "one"}
        aria-label="Repeat current track"
        aria-pressed={audioState.repeatMode === "one"}
      />
    </div>

    <div className={s.trackTime}>
      <span>{formatTime(audioState.currentTime)}</span>
      <RangeSlider
        min={0}
        max={audioState.duration || 0}
        step={0.1}
        value={audioState.currentTime}
        disabled={!audioState.duration}
        onChange={onSeek}
        className={s.progressBar}
      />
      <span>{formatTime(audioState.duration)}</span>
    </div>
  </div>
);
