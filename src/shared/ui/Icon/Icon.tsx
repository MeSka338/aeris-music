import { Music } from "./Icons/Music";
import { Next } from "./Icons/Next";
import { Pause } from "./Icons/Pause";
import { Play } from "./Icons/Play";
import { Prev } from "./Icons/Prev";
import { Question } from "./Icons/Question";
import { Repeat } from "./Icons/Repeat";
import { Shuffle } from "./Icons/Shuffle";
import { Volume } from "./Icons/Volume";
import { VolumeLow } from "./Icons/VolumeLow";
import { VolumeMuted } from "./Icons/VolumeMuted";
import type { IconType } from "./model/type";

const icons = {
  next: Next,
  pause: Pause,
  play: Play,
  prev: Prev,
  question: Question,
  music: Music,
  repeat: Repeat,
  shuffle: Shuffle,
  volume: Volume,
  volumeLow: VolumeLow,
  volumeMuted: VolumeMuted,
};

export type IconName = keyof typeof icons;

type IconProps = IconType & {
  name: IconName;
};

const Icon = ({ name, className }: IconProps) => {
  const Component = icons[name];

  return <Component className={className} />;
};

export default Icon;
