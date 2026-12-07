import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { AppIcon } from "@/shared/ui/AppIcon";
import s from "./AppDialog.module.scss";
export function AppDialog({
  title,
  onClose,
  children,
  full = false,
  anchor,
  className = "",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  full?: boolean;
  anchor?: HTMLElement | null;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [position, setPosition] = useState<CSSProperties>();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    const place = () => {
      if (
        !anchor?.isConnected ||
        !window.matchMedia("(min-width: 761px)").matches ||
        full
      ) {
        setPosition(undefined);
        return;
      }
      const bounds = anchor.getBoundingClientRect();
      const width = Math.min(380, innerWidth - 32);
      const height = Math.min(ref.current!.scrollHeight, innerHeight * 0.8);
      const top =
        bounds.bottom + height + 12 < innerHeight
          ? bounds.bottom + 8
          : Math.max(16, bounds.top - height - 8);
      setPosition({
        left: Math.max(
          16,
          Math.min(bounds.right - width, innerWidth - width - 16),
        ),
        top,
        width,
        margin: 0,
        bottom: "auto",
        right: "auto",
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, full, title]);
  return (
    <dialog
      ref={ref}
      style={position}
      className={`${full ? s.fullDialog : s.sheet} ${position ? s.anchoredDialog : ""} ${className}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={s.dialogBody}>
        <header className={s.dialogHeader}>
          <h2>{title}</h2>
          <button
            className={s.iconButton}
            onClick={onClose}
            aria-label="Закрыть"
          >
            <AppIcon name={full ? "down" : "close"} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
