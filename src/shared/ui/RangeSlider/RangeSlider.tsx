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
      className={className || s.root}
      type="range"
      min={min}
      max={max}
      value={value}
      style={{ ...style, "--range-progress": `${progress}%` } as CSSProperties}
    />
  );
};
