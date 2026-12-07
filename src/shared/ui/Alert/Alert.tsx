import type { ReactNode } from "react";
import clsx from "clsx";
import { AppIcon } from "@/shared/ui/AppIcon";
import s from "./Alert.module.scss";

type AlertProps = {
  children: ReactNode;
  variant?: "error" | "info";
  onDismiss?: () => void;
  className?: string;
};

export function Alert({
  children,
  variant = "error",
  onDismiss,
  className,
}: AlertProps) {
  return (
    <div
      className={clsx(s.root, s[variant], className)}
      role={variant === "error" ? "alert" : "status"}
    >
      <span className={s.content}>{children}</span>
      {onDismiss && (
        <button
          type="button"
          className={s.dismiss}
          onClick={onDismiss}
          aria-label="Скрыть сообщение"
        >
          <AppIcon name="close" />
        </button>
      )}
    </div>
  );
}
