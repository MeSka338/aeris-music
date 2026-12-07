import clsx from "clsx";
import s from "./ProgressBar.module.scss";
export function ProgressBar({
  value,
  max = 100,
  label,
  className,
}: {
  value?: number;
  max?: number;
  label: string;
  className?: string;
}) {
  return (
    <progress
      className={clsx(s.progress, className)}
      value={value}
      max={max || 1}
      aria-label={label}
    />
  );
}
