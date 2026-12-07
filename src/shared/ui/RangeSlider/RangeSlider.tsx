import type { CSSProperties, InputHTMLAttributes } from "react";

import s from "./RangeSlider.module.scss";

type RangeSliderProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export const RangeSlider = ({
  max,
  min = 0,
  value,
  style,
  className,
  ...props
}: RangeSliderProps) => {
  const progress =
    Number(max) > Number(min)
      ? ((Number(value) - Number(min)) / (Number(max) - Number(min))) * 100
      : 0;

  return (
    <input
      {...props}
      className={`${s.root} ${className || ""}`}
      type="range"
      min={min}
      max={max}
      value={value}
      style={
        {
          ...style,
          "--range-progress": `${Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0))}%`,
        } as CSSProperties
      }
    />
  );
};
