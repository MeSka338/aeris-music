import { useId, type InputHTMLAttributes } from "react";
import clsx from "clsx";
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
  const describedBy = clsx(ariaDescribedBy, error && errorId);

  return (
    <div className={clsx(s.root, rootClassName)}>
      {label && (
        <label className={s.label} htmlFor={inputId}>
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </label>
      )}
      <span className={clsx(s.control, icon && s.withIcon)}>
        {icon && <Icon name={icon} className={s.icon} />}
        <input
          {...inputProps}
          id={inputId}
          className={clsx(s.input, className)}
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
