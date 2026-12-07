import type { ButtonHTMLAttributes } from "react";
import clsx from "clsx";
import { AppIcon, type AppIconName } from "@/shared/ui/AppIcon";

import s from "./IconButton.module.scss";

type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children"
> & {
  name: AppIconName;
  variant?: "default" | "accent" | "ghost";
  active?: boolean;
};

export const IconButton = ({
  name,
  variant = "default",
  active,
  className,
  type = "button",
  ...props
}: IconButtonProps) => {
  const buttonClassName = clsx(s.root, s[`variant_${variant}`], className);

  return (
    <button
      type={type}
      className={buttonClassName}
      {...props}
      aria-pressed={active}
    >
      <AppIcon name={name} className={s.icon} />
    </button>
  );
};
