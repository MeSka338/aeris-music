import type { CookiesBrowser } from "@/entities/track";
import { SelectField } from "@/shared/ui/SelectField";
import s from "./CookiesBrowserSelect.module.scss";
export function CookiesBrowserSelect({
  value,
  onChange,
  disabled,
}: {
  value: CookiesBrowser | "";
  onChange: (value: CookiesBrowser | "") => void;
  disabled: boolean;
}) {
  return (
    <SelectField
      rootClassName={s.browserField}
      label="Авторизация через браузер (необязательно)"
      hint="Cookies будут прочитаны из выбранного браузера только при запуске загрузки."
      value={value}
      onChange={(event) => onChange(event.target.value as CookiesBrowser | "")}
      disabled={disabled}
    >
      <option value="">Не использовать cookies браузера</option>
      <option value="safari">Safari</option>
      <option value="chrome">Google Chrome</option>
      <option value="firefox">Firefox</option>
      <option value="edge">Microsoft Edge</option>
      <option value="brave">Brave</option>
      <option value="chromium">Chromium</option>
      <option value="opera">Opera</option>
      <option value="vivaldi">Vivaldi</option>
      <option value="whale">Whale</option>
    </SelectField>
  );
}
