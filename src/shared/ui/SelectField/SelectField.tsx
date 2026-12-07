import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import clsx from "clsx";
import s from "./SelectField.module.scss";

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  rootClassName?: string;
};

export function SelectField({
  label,
  hint,
  error,
  rootClassName,
  className,
  id,
  children,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...props
}: SelectFieldProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const hintId = `${selectId}-hint`;
  const errorId = `${selectId}-error`;
  return (
    <div className={clsx(s.root, rootClassName)}>
      <label className={s.label} htmlFor={selectId}>
        {label}
      </label>
      <select
        {...props}
        id={selectId}
        className={clsx(s.select, className)}
        aria-invalid={Boolean(error) || invalid}
        aria-describedby={
          clsx(describedBy, hint && hintId, error && errorId) || undefined
        }
      >
        {children}
      </select>
      {hint && (
        <small className={s.hint} id={hintId}>
          {hint}
        </small>
      )}
      {error && (
        <small className={s.error} id={errorId}>
          {error}
        </small>
      )}
    </div>
  );
}
