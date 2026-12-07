import type { ReactNode } from "react";
import clsx from "clsx";
import { IconButton } from "@/shared/ui/IconButton";
import s from "./ModalHeader.module.scss";

type ModalHeaderProps = {
  titleId: string;
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  headingLevel?: 1 | 2;
  onClose: () => void;
  closeDisabled?: boolean;
  closeLabel?: string;
  className?: string;
};
export function ModalHeader({
  titleId,
  title,
  description,
  eyebrow,
  headingLevel = 2,
  onClose,
  closeDisabled,
  closeLabel = "Закрыть",
  className,
}: ModalHeaderProps) {
  return (
    <header className={clsx(s.header, className)}>
      <div>
        {eyebrow && <span className={s.eyebrow}>{eyebrow}</span>}
        {headingLevel === 1 ? (
          <h1 id={titleId}>{title}</h1>
        ) : (
          <h2 id={titleId}>{title}</h2>
        )}
        {description && <p>{description}</p>}
      </div>
      <IconButton
        name="close"
        aria-label={closeLabel}
        onClick={onClose}
        disabled={closeDisabled}
      />
    </header>
  );
}
