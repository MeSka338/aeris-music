import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "@/shared/ui/Icon";

import s from "./IconButton.module.scss";

type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children"
> & {
  name: IconName;
  variant?: "default" | "accent";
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
  const buttonClassName = [s.root, s[`variant_${variant}`], className]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type={type}
      className={buttonClassName}
      {...props}
      aria-pressed={active}
    >
      <Icon name={name} className={s.icon} />
    </button>
  );
};
