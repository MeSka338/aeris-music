import { Close } from "./Icons/Close";
import { Clock } from "./Icons/Clock";
import { Music } from "./Icons/Music";
import { More } from "./Icons/More";
import { Next } from "./Icons/Next";
import { Pause } from "./Icons/Pause";
import { Play } from "./Icons/Play";
import { Plus } from "./Icons/Plus";
import { Prev } from "./Icons/Prev";
import { Question } from "./Icons/Question";
import { Repeat } from "./Icons/Repeat";
import { Shuffle } from "./Icons/Shuffle";
import { Search } from "./Icons/Search";
import { Upload } from "./Icons/Upload";
import { Volume } from "./Icons/Volume";
import { VolumeLow } from "./Icons/VolumeLow";
import { VolumeMuted } from "./Icons/VolumeMuted";
import type { IconType } from "./model/type";

const icons = {
  close: Close,
  clock: Clock,
  next: Next,
  more: More,
  pause: Pause,
  play: Play,
  plus: Plus,
  prev: Prev,
  question: Question,
  music: Music,
  repeat: Repeat,
  shuffle: Shuffle,
  search: Search,
  upload: Upload,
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
