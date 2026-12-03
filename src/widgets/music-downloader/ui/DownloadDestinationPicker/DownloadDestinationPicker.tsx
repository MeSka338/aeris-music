import clsx from "clsx";
import type { DownloadDestination } from "@/entities/track/api/downloader";
import s from "./DownloadDestinationPicker.module.scss";
const destinationOptions: {
  value: DownloadDestination;
  title: string;
  description: string;
}[] = [
  {
    value: "library",
    title: "В библиотеку приложения",
    description: "Треки появятся в вашей коллекции.",
  },
  {
    value: "folder",
    title: "В выбранную папку",
    description: "Сохранить файлы на устройстве.",
  },
  {
    value: "both",
    title: "В библиотеку и папку",
    description: "Сохранить файлы и добавить их в коллекцию.",
  },
];

export function DownloadDestinationPicker({
  destination,
  onChange,
  disabled,
}: {
  destination: DownloadDestination;
  onChange: (value: DownloadDestination) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className={s.destinationFieldset}>
      <legend>Куда сохранить</legend>
      <div className={s.destinationOptions}>
        {destinationOptions.map((option) => (
          <label
            className={clsx(
              s.destinationCard,
              destination === option.value && s.destinationSelected,
            )}
            key={option.value}
          >
            <input
              type="radio"
              name="download-destination"
              value={option.value}
              checked={destination === option.value}
              onChange={() => onChange(option.value)}
              disabled={disabled}
            />
            <span className={s.radioMark} />
            <span className={s.destinationText}>
              <strong>{option.title}</strong>
              <small>{option.description}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
