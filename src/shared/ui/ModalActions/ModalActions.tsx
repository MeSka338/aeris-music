import type { ReactNode } from "react";
import clsx from "clsx";
import s from "./ModalActions.module.scss";
export function ModalActions({
  children,
  align = "end",
  className,
}: {
  children: ReactNode;
  align?: "end" | "between";
  className?: string;
}) {
  return (
    <footer
      className={clsx(s.actions, align === "between" && s.between, className)}
    >
      {children}
    </footer>
  );
}
