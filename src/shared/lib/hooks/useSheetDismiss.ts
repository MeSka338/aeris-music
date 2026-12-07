import { useEffect, useRef, useState, type RefObject } from "react";

/** Let upward gestures scroll natively; intercept only a pull down at the top. */
export function useSheetDismiss(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  onClose: () => void,
) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    let gesture: {
      x: number;
      y: number;
      mode: "pending" | "dismiss" | "scroll";
      distance: number;
    } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = (event: TouchEvent) => {
      if (
        event.touches.length !== 1 ||
        (event.target as Element).closest(
          "input, textarea, select, [role=slider]",
        )
      )
        return;
      const touch = event.touches[0];
      gesture = {
        x: touch.clientX,
        y: touch.clientY,
        mode: element.scrollTop > 0 ? "scroll" : "pending",
        distance: 0,
      };
    };
    const move = (event: TouchEvent) => {
      if (!gesture || event.touches.length !== 1) return;
      const dx = event.touches[0].clientX - gesture.x;
      const dy = event.touches[0].clientY - gesture.y;
      if (
        gesture.mode === "pending" &&
        Math.max(Math.abs(dx), Math.abs(dy)) > 6
      ) {
        gesture.mode =
          dy > 0 && dy > Math.abs(dx) && element.scrollTop <= 0
            ? "dismiss"
            : "scroll";
      }
      if (gesture.mode !== "dismiss") return;
      event.preventDefault();
      gesture.distance = Math.max(0, dy);
      setDragging(true);
      setOffset(gesture.distance * 0.72);
    };
    const end = () => {
      const dismiss = gesture?.mode === "dismiss" && gesture.distance >= 100;
      gesture = null;
      setDragging(false);
      if (dismiss) {
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
          close.current();
          return;
        }
        setClosing(true);
        setOffset(window.innerHeight);
        timer = setTimeout(() => close.current(), 240);
      } else setOffset(0);
    };
    const cancel = () => {
      gesture = null;
      setDragging(false);
      setOffset(0);
    };
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end);
    element.addEventListener("touchcancel", cancel);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", cancel);
    };
  }, [ref, enabled]);
  return { offset, dragging, closing };
}
