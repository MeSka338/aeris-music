import { useRef, useState, type PointerEvent, type MouseEvent } from "react";

/** Axis locking keeps track swipes separate from sheet dismissal and controls. */
export function useSwipeGesture({
  axis,
  onSwipe,
  threshold = 64,
  drag = false,
  dragScale = 0.65,
  enabled = true,
}: {
  axis: "x" | "y";
  onSwipe: (direction: number) => void;
  threshold?: number;
  drag?: boolean;
  dragScale?: number;
  enabled?: boolean;
}) {
  const start = useRef<{
    id: number;
    x: number;
    y: number;
    locked: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const reset = () => {
    start.current = null;
    setOffset(0);
  };
  return {
    offset,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        suppressClick.current = false;
        if (
          !enabled ||
          event.pointerType !== "touch" ||
          !event.isPrimary ||
          (event.target as HTMLElement).closest(
            "input, textarea, select, [role=slider]",
          )
        )
          return;
        start.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          locked: false,
        };
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const origin = start.current;
        if (!origin || origin.id !== event.pointerId) return;
        const dx = event.clientX - origin.x,
          dy = event.clientY - origin.y;
        const distance = axis === "x" ? dx : dy;
        const cross = axis === "x" ? dy : dx;
        if (!origin.locked) {
          if (Math.max(Math.abs(distance), Math.abs(cross)) < 10) return;
          if (Math.abs(cross) > Math.abs(distance)) {
            reset();
            return;
          }
          origin.locked = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        suppressClick.current = true;
        if (drag) setOffset(distance * dragScale);
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const origin = start.current;
        if (!origin || origin.id !== event.pointerId) return;
        const distance =
          axis === "x" ? event.clientX - origin.x : event.clientY - origin.y;
        if (origin.locked && Math.abs(distance) >= threshold)
          onSwipe(Math.sign(distance));
        reset();
      },
      onPointerCancel: reset,
      onLostPointerCapture(event: PointerEvent<HTMLElement>) {
        // Touch starts with implicit capture on the artwork/label. Transferring
        // capture to this surface emits a bubbling loss on that child.
        if (event.target === event.currentTarget) reset();
      },
      onClickCapture(event: MouseEvent<HTMLElement>) {
        if (suppressClick.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}
