import { useCoverPreview } from "../../model/useCoverPreview";
import s from "./CoverPreview.module.scss";
export function CoverPreview({
  value,
  side,
}: {
  value: unknown;
  side: "local" | "remote";
}) {
  const hash =
    value && typeof value === "object" && "hash" in value
      ? String((value as { hash: string }).hash)
      : null;
  const { url, failed } = useCoverPreview(hash, side);
  return hash ? (
    url ? (
      <img
        className={s.coverPreview}
        src={url}
        alt={`Обложка ${side === "local" ? "на iPhone" : "на компьютере"}`}
      />
    ) : (
      <small>{failed ? "Предпросмотр недоступен" : "Загружаем обложку…"}</small>
    )
  ) : null;
}
