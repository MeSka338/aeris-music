import { useState } from "react";
import type { SyncReviewState } from "../../model/useSyncReview";
import s from "./ManualTrackMatch.module.scss";
export function ManualTrackMatch({ review }: { review: SyncReviewState }) {
  const { comparison, songs, match, pending } = review;
  const [manual, setManual] = useState(false);
  const [localSearch, setLocalSearch] = useState("");
  const [remoteSearch, setRemoteSearch] = useState("");
  const [localId, setLocalId] = useState("");
  const [remoteId, setRemoteId] = useState("");
  const [audioSide, setAudioSide] = useState<"local" | "remote">("local");
  return (
    <>
      <button className={s.text} onClick={() => setManual(!manual)}>
        Сопоставить треки вручную
      </button>
      {manual && comparison && (
        <div className={s.form}>
          <label>
            На iPhone
            <input
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Поиск по названию или исполнителю"
            />
            <select
              aria-label="Трек на iPhone"
              value={localId}
              onChange={(e) => setLocalId(e.target.value)}
            >
              <option value="">Выберите трек</option>
              {songs("local", localSearch).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} — {t.artist}
                </option>
              ))}
            </select>
          </label>
          <label>
            На компьютере
            <input
              value={remoteSearch}
              onChange={(e) => setRemoteSearch(e.target.value)}
              placeholder="Поиск по названию или исполнителю"
            />
            <select
              aria-label="Трек на компьютере"
              value={remoteId}
              onChange={(e) => setRemoteId(e.target.value)}
            >
              <option value="">Выберите трек</option>
              {songs("remote", remoteSearch).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} — {t.artist}
                </option>
              ))}
            </select>
          </label>
          <label>
            Аудиоверсия для обоих устройств
            <select
              value={audioSide}
              onChange={(e) =>
                setAudioSide(e.target.value as "local" | "remote")
              }
            >
              <option value="local">С iPhone</option>
              <option value="remote">С компьютера</option>
            </select>
          </label>
          <button
            className={s.secondary}
            disabled={pending || !localId || !remoteId}
            onClick={() => {
              const l = comparison.local.tracks.find((t) => t.id === localId);
              const r = comparison.remote.tracks.find((t) => t.id === remoteId);
              if (l && r) match(l, r, audioSide);
            }}
          >
            Подтвердить совпадение
          </button>
        </div>
      )}
    </>
  );
}
