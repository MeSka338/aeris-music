import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import { RangeSlider } from "@/shared/ui/RangeSlider";
import { formatTime } from "@/shared/utils/formatTime";
import s from "./SeekControl.module.scss";
const seekKeys = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);
type Props = {
  currentTime: number;
  duration: number;
  onCommit: (seconds: number) => void;
  inline?: boolean;
  className?: string;
};
// Mount with key={track.id}: a draft/capture must never cross a track boundary.
export function SeekControl({
  currentTime,
  duration,
  onCommit,
  inline = false,
  className = "",
}: Props) {
  const max = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const clamp = (n: number) =>
    Math.max(0, Math.min(max, Number.isFinite(n) ? n : 0));
  const [draft, setDraft] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => {
    if (pending !== null && Math.abs(currentTime - pending) < 1)
      setPending(null);
  }, [currentTime, pending]);
  useEffect(() => {
    if (pending === null) return;
    const timeout = window.setTimeout(() => setPending(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [pending]);
  const editing = useRef<
    { kind: "pointer"; id: number } | { kind: "keyboard" } | null
  >(null);
  const latest = useRef(0);
  const preview = (value: number) => {
    latest.current = clamp(value);
    setDraft(latest.current);
  };
  const cancel = () => {
    editing.current = null;
    setDraft(null);
  };
  const commit = () => {
    if (!editing.current) return;
    const value = clamp(latest.current);
    editing.current = null;
    setPending(value);
    setDraft(null);
    if (max) onCommit(value);
  };
  const position = (event: PointerEvent<HTMLInputElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    // Match the native thumb's travel: its centre stays half a thumb from either edge.
    const fraction =
      (event.clientX - bounds.left - 6) / Math.max(1, bounds.width - 12);
    return Math.round(clamp(fraction * max) * 10) / 10;
  };
  const onPointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (
      !max ||
      !event.isPrimary ||
      event.button !== 0 ||
      editing.current?.kind === "pointer"
    )
      return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    editing.current = { kind: "pointer", id: event.pointerId };
    preview(position(event));
  };
  const onPointerMove = (event: PointerEvent<HTMLInputElement>) => {
    if (
      editing.current?.kind === "pointer" &&
      editing.current.id === event.pointerId
    ) {
      event.preventDefault();
      preview(position(event));
    }
  };
  const onPointerUp = (event: PointerEvent<HTMLInputElement>) => {
    if (
      editing.current?.kind !== "pointer" ||
      editing.current.id !== event.pointerId
    )
      return;
    preview(position(event));
    commit();
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const value = clamp(draft ?? pending ?? currentTime);
  const slider = (
    <RangeSlider
      min={0}
      max={max}
      step={0.1}
      value={value}
      disabled={!max}
      aria-label="Позиция воспроизведения"
      aria-valuetext={`${formatTime(value)} из ${formatTime(max)}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancel}
      onLostPointerCapture={() => {
        if (editing.current?.kind === "pointer") cancel();
      }}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (seekKeys.has(event.key) && !editing.current) {
          editing.current = { kind: "keyboard" };
          latest.current = value;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
      }}
      onKeyUp={(event) => {
        if (seekKeys.has(event.key) && editing.current?.kind === "keyboard")
          commit();
      }}
      onBlur={() => {
        if (editing.current?.kind === "keyboard") commit();
        else cancel();
      }}
      onChange={(event) => {
        const next = clamp(Number(event.currentTarget.value));
        if (editing.current) preview(next);
        else if (max) {
          setPending(next);
          onCommit(next);
        }
      }}
    />
  );
  return (
    <div className={`${s.root} ${inline ? s.inline : ""} ${className}`}>
      {inline ? (
        <>
          <span>{formatTime(value)}</span>
          {slider}
          <span>{formatTime(max)}</span>
        </>
      ) : (
        <>
          {slider}
          <div className={s.times}>
            <span>{formatTime(value)}</span>
            <span>{formatTime(max)}</span>
          </div>
        </>
      )}
    </div>
  );
}
