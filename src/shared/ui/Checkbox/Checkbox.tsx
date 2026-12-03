import type { ComponentPropsWithRef } from "react";
import clsx from "clsx";

import s from "./Checkbox.module.scss";

type CheckboxProps = Omit<ComponentPropsWithRef<"input">, "type">;

export function Checkbox({ className, ...props }: CheckboxProps) {
  return (
    <input
      {...props}
      type="checkbox"
      className={clsx(s.root, className)}
    />
  );
}
