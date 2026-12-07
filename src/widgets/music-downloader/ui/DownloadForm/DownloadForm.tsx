import clsx from "clsx";
import { Button } from "@/shared/ui/Button";
import { TextField } from "@/shared/ui/TextField";
import { ErrorMessage } from "@/shared/ui/ErrorMessage";
import type { DownloadSettings } from "../../model/types";
import { CookiesBrowserSelect } from "../CookiesBrowserSelect";
import { DownloadDestinationPicker } from "../DownloadDestinationPicker";
import { FolderPicker } from "../FolderPicker";
import s from "./DownloadForm.module.scss";
type Props = {
  settings: DownloadSettings;
  disabled: boolean;
  isDownloading: boolean;
  error: string | null;
  summary: string | null;
  onChange: (patch: Partial<DownloadSettings>) => void;
  onChooseFolder: () => Promise<void>;
  onOpenQueue: () => void;
  onDownload: () => Promise<void>;
};
export function DownloadForm({
  settings,
  disabled,
  isDownloading,
  error,
  summary,
  onChange,
  onChooseFolder,
  onOpenQueue,
  onDownload,
}: Props) {
  const { url, destination, cookiesBrowser } = settings;
  const needsFolder = destination !== "library";
  const { folderPath } = settings;
  return (
    <div className={s.form}>
      <fieldset className={s.platformFieldset}>
        <legend>Платформа</legend>
        <div className={clsx(s.platformCard, s.platformActive)}>
          <span className={s.youtubeMark} aria-hidden="true">
            ▶
          </span>
          <span>
            <strong>YouTube</strong>
            <small>Видео и плейлисты</small>
          </span>
          <span className={s.available}>Доступно</span>
        </div>
        <div className={clsx(s.platformCard, s.platformActive)}>
          <span className={s.soundcloudMark} aria-hidden="true">
            ☁
          </span>
          <span>
            <strong>SoundCloud</strong>
            <small>Треки и плейлисты</small>
          </span>
          <span className={s.available}>Доступно</span>
        </div>
      </fieldset>

      <TextField
        label="Ссылка на трек или плейлист"
        type="url"
        placeholder="Ссылка YouTube или SoundCloud"
        value={url}
        onChange={(event) => onChange({ url: event.target.value })}
        disabled={disabled}
        required
      />
      <p className={s.hint}>
        Вставьте ссылку на трек или плейлист YouTube или SoundCloud. Платформа
        определится автоматически.
      </p>

      <CookiesBrowserSelect
        value={cookiesBrowser}
        onChange={(cookiesBrowser) => onChange({ cookiesBrowser })}
        disabled={disabled}
      />
      <DownloadDestinationPicker
        destination={destination}
        onChange={(destination) => onChange({ destination })}
        disabled={disabled}
      />
      {needsFolder && (
        <FolderPicker
          folderPath={folderPath}
          onChoose={onChooseFolder}
          disabled={disabled}
        />
      )}

      <ErrorMessage message={error} />
      {summary && (
        <p className={s.result} role="status">
          {summary}
        </p>
      )}
      {disabled && (
        <Button onClick={() => onOpenQueue()}>
          {isDownloading
            ? "Показать ход скачивания"
            : "Открыть скачанные треки"}
        </Button>
      )}

      <Button
        className={s.submitButton}
        variant="primary"
        icon="upload"
        onClick={() => void onDownload()}
        disabled={disabled || !url.trim() || (needsFolder && !folderPath)}
      >
        {isDownloading ? "Скачиваем…" : "Скачать музыку"}
      </Button>
      <p className={s.disclaimer}>
        Скачивайте только материалы, на которые у вас есть права или разрешение
        автора.
      </p>
    </div>
  );
}
