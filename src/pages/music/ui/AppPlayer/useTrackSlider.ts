import { useLayoutEffect, useRef } from "react";
import { useSwipeGesture } from "@/shared/lib/hooks";

/** Keep outgoing and incoming slides on the same rail until playback changes. */
export function useTrackSlider({
  trackId,
  canPrevious,
  canNext,
  onSkip,
}: {
  trackId: string | undefined;
  canPrevious: boolean;
  canNext: boolean;
  onSkip: (direction: number) => Promise<void>;
}) {
  const miniRef = useRef<HTMLDivElement>(null);
  const artworkRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const animations = useRef<Animation[]>([]);
  const busy = useRef(false);
  const generation = useRef(0);
  const clear = () => {
    generation.current++;
    animations.current.forEach((animation) => animation.cancel());
    animations.current = [];
    busy.current = false;
  };
  useLayoutEffect(() => {
    clear();
    return clear;
  }, [trackId]);

  const swipe = useSwipeGesture({
    axis: "x",
    drag: true,
    dragScale: 1,
    onSwipe(direction) {
      if (busy.current || !(direction > 0 ? canPrevious : canNext)) return;
      busy.current = true;
      const currentGeneration = generation.current;
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      animations.current = [
        miniRef.current,
        artworkRef.current,
        titleRef.current,
      ]
        .filter((element) => element && element.getBoundingClientRect().width)
        .map((element) =>
          element!.animate(
            [
              { transform: `translateX(${offset}px)` },
              { transform: `translateX(${direction * 100}%)` },
            ],
            {
              duration: reduced ? 0 : 240,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              fill: "forwards",
            },
          ),
        );
      void Promise.all(
        animations.current.map((animation) => animation.finished),
      )
        .then(async () => {
          if (generation.current !== currentGeneration) return;
          await onSkip(direction);
          if (generation.current === currentGeneration) clear();
        })
        .catch(() => {
          if (generation.current === currentGeneration) clear();
        });
    },
  });
  const atEdge = swipe.offset > 0 ? !canPrevious : !canNext;
  const offset = swipe.offset * (atEdge ? 0.2 : 1);
  return {
    miniRef,
    artworkRef,
    titleRef,
    style: {
      transform: `translateX(${offset}px)`,
      transition: offset
        ? "none"
        : "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
    },
    handlers: {
      ...swipe.handlers,
      onPointerDown(event: Parameters<typeof swipe.handlers.onPointerDown>[0]) {
        if (!busy.current) swipe.handlers.onPointerDown(event);
      },
    },
  };
}
