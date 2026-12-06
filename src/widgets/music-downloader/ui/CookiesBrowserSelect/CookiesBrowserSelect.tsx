import type { CookiesBrowser } from "@/entities/track/api/downloader";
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
    <label className={s.browserField}>
      <span>Авторизация через браузер (необязательно)</span>
      <select
        className={s.browserSelect}
        value={value}
        onChange={(event) =>
          onChange(event.target.value as CookiesBrowser | "")
        }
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
      </select>
      <small>
        Cookies будут прочитаны из выбранного браузера только при запуске
        загрузки.
      </small>
    </label>
  );
}
