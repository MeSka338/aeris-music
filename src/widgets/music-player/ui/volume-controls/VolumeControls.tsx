import type { ChangeEvent } from "react";
import type { IconName } from "@/shared/ui/Icon";
import { IconButton } from "@/shared/ui/IconButton";
import { RangeSlider } from "@/shared/ui/RangeSlider";

import s from "./VolumeControls.module.scss";

type VolumeControlsProps = {
  icon: IconName;
  isMuted: boolean;
  volumePercent: number;
  onToggleMute: () => void;
  onVolumeChange: (event: ChangeEvent<HTMLInputElement>) => void;
};

export const VolumeControls = ({
  icon,
  isMuted,
  volumePercent,
  onToggleMute,
  onVolumeChange,
}: VolumeControlsProps) => (
  <div className={s.root}>
    <div className={s.button}>
      <IconButton
        name={icon}
        aria-label={isMuted ? "Unmute" : "Mute"}
        onClick={onToggleMute}
      />
    </div>
    <RangeSlider
      min={0}
      max={100}
      step={1}
      value={volumePercent}
      onChange={onVolumeChange}
    />
    <span className={s.value}>{volumePercent}%</span>
  </div>
);
