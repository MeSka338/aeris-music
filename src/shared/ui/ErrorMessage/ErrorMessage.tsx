import clsx from "clsx";
import s from "./ErrorMessage.module.scss";
export function ErrorMessage({
  message,
  className,
}: {
  message?: string | null;
  className?: string;
}) {
  return message ? (
    <p className={clsx(s.error, className)} role="alert">
      {message}
    </p>
  ) : null;
}
