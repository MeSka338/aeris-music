import { Icon } from "@/shared/ui/Icon";

import s from "./TrackListHeader.module.scss";

export const TrackListHeader = () => (
  <li className={s.root}>
    <span className={s.number}>#</span>
    <span className={s.title}>Название</span>
    <span className={s.album}>Альбом</span>
    <Icon name="clock" className={s.duration} />
    <span aria-hidden="true" />
  </li>
);
