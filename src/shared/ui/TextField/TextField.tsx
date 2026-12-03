import { useId, type InputHTMLAttributes } from "react";
import { Icon, type IconName } from "@/shared/ui/Icon";

import s from "./TextField.module.scss";

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string;
  icon?: IconName;
  rootClassName?: string;
};

export const TextField = ({
  label,
  error,
  icon,
  rootClassName,
  id,
  className,
  required,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...inputProps
}: TextFieldProps) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const describedBy = [ariaDescribedBy, error ? errorId : undefined]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={[s.root, rootClassName].filter(Boolean).join(" ")}>
      {label && (
        <label className={s.label} htmlFor={inputId}>
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </label>
      )}
      <span className={[s.control, icon && s.withIcon].filter(Boolean).join(" ")}>
        {icon && <Icon name={icon} className={s.icon} />}
        <input
          {...inputProps}
          id={inputId}
          className={[s.input, className].filter(Boolean).join(" ")}
          required={required}
          aria-invalid={Boolean(error) || ariaInvalid}
          aria-describedby={describedBy || undefined}
        />
      </span>
      {error && (
        <span className={s.error} id={errorId}>
          {error}
        </span>
      )}
    </div>
  );
};
