import type { ChangeEvent } from "react";
import type { IconName } from "@/shared/ui/Icon";
import { Icon } from "@/shared/ui/Icon";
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
}: VolumeControlsProps) => {
  const muteButton = (
      <IconButton
        name={icon}
        aria-label={isMuted ? "Unmute" : "Mute"}
        onClick={onToggleMute}
      />
  );
  const slider = (
    <RangeSlider
      min={0}
      max={100}
      step={1}
      value={volumePercent}
      onChange={onVolumeChange}
      aria-label="Громкость"
    />
  );

  return (
    <div className={s.root}>
      <div className={s.button}>{muteButton}</div>
      {slider}
      <details className={s.mobileVolume}>
        <summary aria-label="Настроить громкость" title="Громкость">
          <Icon name={icon} />
        </summary>
        <div className={s.volumePopup}>
          {muteButton}
          {slider}
        </div>
      </details>
    </div>
  );
};
