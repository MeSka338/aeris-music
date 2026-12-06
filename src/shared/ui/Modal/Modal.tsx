import { useEffect, useRef, type ReactNode } from "react";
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
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = ref.current!;
    const focusable = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
        ),
      ).filter((element) => element.getClientRects().length > 0);
    (focusable()[0] || panel).focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const elements = focusable();
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (!first) {
        event.preventDefault();
        panel.focus();
      } else if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === panel)
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    panel.addEventListener("keydown", trap);
    return () => {
      panel.removeEventListener("keydown", trap);
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  const close = () => {
    if (!closeDisabled) onClose();
  };
  useKeyDown("Escape", close, !closeDisabled);
  return (
    <div className={s.backdrop} onMouseDown={close}>
      <section
        ref={ref}
        tabIndex={-1}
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
