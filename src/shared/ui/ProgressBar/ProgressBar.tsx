import s from "./ProgressBar.module.scss";
export function ProgressBar({
  value,
  max = 100,
  label,
}: {
  value: number;
  max?: number;
  label: string;
}) {
  return (
    <progress
      className={s.progress}
      value={value}
      max={max || 1}
      aria-label={label}
    />
  );
}
