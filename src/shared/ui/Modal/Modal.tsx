import type { ReactNode } from "react";
import clsx from "clsx";
import { useKeyDown } from "@/shared/hooks/useKeyDown";
import s from "./Modal.module.scss";

type ModalProps = {
  children: ReactNode;
  onClose: () => void;
  labelledBy: string;
  closeDisabled?: boolean;
  className?: string;
};

export function Modal({
  children,
  onClose,
  labelledBy,
  closeDisabled = false,
  className,
}: ModalProps) {
  const close = () => {
    if (!closeDisabled) onClose();
  };
  useKeyDown("Escape", close, !closeDisabled);
  return (
    <div className={s.backdrop} onMouseDown={close}>
      <section
        className={clsx(s.modal, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {children}
      </section>
    </div>
  );
}
