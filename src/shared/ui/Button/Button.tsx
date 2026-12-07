import type { ButtonHTMLAttributes } from "react";
import clsx from "clsx";
import { Icon, type IconName } from "@/shared/ui/Icon";

import s from "./Button.module.scss";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "default" | "text";
  size?: "default" | "large";
  icon?: IconName;
  error?: boolean;
};

export const Button = ({
  variant = "default",
  size = "default",
  icon,
  error = false,
  className,
  type = "button",
  children,
  "aria-invalid": ariaInvalid,
  ...props
}: ButtonProps) => {
  const classes = clsx(
    s.root,
    s[`variant_${variant}`],
    size === "large" && s.size_large,
    error && s.error,
    className,
  );

  return (
    <button
      {...props}
      type={type}
      className={classes}
      aria-invalid={error || ariaInvalid}
    >
      {icon && <Icon name={icon} className={s.icon} />}
      {children}
    </button>
  );
};
