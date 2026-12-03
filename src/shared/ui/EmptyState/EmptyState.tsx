import type { ReactNode } from "react";
import clsx from "clsx";
import { Icon, type IconName } from "@/shared/ui/Icon";
import s from "./EmptyState.module.scss";
export function EmptyState({
  title,
  description,
  action,
  children,
  icon = "music",
  className,
}: {
  title: string;
  description: ReactNode;
  action: ReactNode;
  children?: ReactNode;
  icon?: IconName;
  className?: string;
}) {
  return (
    <div className={clsx(s.root, className)}>
      <Icon name={icon} className={s.icon} />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
      {children}
    </div>
  );
}
