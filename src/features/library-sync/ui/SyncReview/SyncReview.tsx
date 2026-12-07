import { useSyncSession, syncApi, type Plan } from "@/entities/sync-session";

import { emptyDecisions, useSyncReview } from "../../model/useSyncReview";
import { SyncConflicts } from "../SyncConflicts";
import { ManualTrackMatch } from "../ManualTrackMatch";
import { formatBytes } from "@/shared/lib/format";
import { Button } from "@/shared/ui/Button";
import s from "./SyncReview.module.scss";
export function SyncReview({
  plan,
  unchanged,
}: {
  plan: Plan;
  unchanged: boolean;
}) {
  const { run } = useSyncSession();
  const review = useSyncReview();
  const { pending, match, decide } = review;
  return (
    <>
      <div className={s.summary}>
        <div>
          <small>НА IPHONE</small>
          <strong>+{plan.addedLocal}</strong>
          <span>
            треков · {formatBytes(plan.toLocal.reduce((n, b) => n + b.size, 0))}
          </span>
        </div>
        <div>
          <small>НА КОМПЬЮТЕР</small>
          <strong>+{plan.addedRemote}</strong>
          <span>
            треков ·{" "}
            {formatBytes(plan.toRemote.reduce((n, b) => n + b.size, 0))}
          </span>
        </div>
        <div>
          <small>ОБНОВЛЕНИЯ</small>
          <strong>{plan.changed}</strong>
          <span>треков</span>
        </div>
        <div>
          <small>УДАЛЕНИЯ</small>
          <strong>{plan.removed}</strong>
          <span>в итоговом плане</span>
        </div>
      </div>
      {plan.collectionsChanged && (
        <p className={s.hint}>
          Обновятся плейлисты или избранное. Итог:{" "}
          {plan.result.playlists.length} плейлистов,{" "}
          {plan.result.favorites.length} треков в избранном.
        </p>
      )}
      <details className={s.details}>
        <summary>
          Просмотреть итоговую коллекцию · {plan.result.tracks.length} треков
        </summary>
        <ul>
          {plan.result.tracks.map((t) => (
            <li key={t.id}>
              <strong>{t.title}</strong>
              <span>
                {t.artist || "Без исполнителя"} · {t.album || "Без альбома"}
              </span>
            </li>
          ))}
        </ul>
      </details>
      <SyncConflicts plan={plan} review={review} />
      {plan.candidates.length > 0 && (
        <section>
          <h3>Возможно, это одна песня</h3>
          <p className={s.hint}>
            Подтвердите совпадение и выберите аудиоверсию. Без выбора файлы
            останутся отдельными.
          </p>
          {plan.candidates.map((c) => (
            <article
              className={s.conflict}
              key={`${c.local.id}:${c.remote.id}`}
            >
              <h4>{c.local.title}</h4>
              <p>{c.local.artist}</p>
              <div className={s.versions}>
                <button
                  disabled={pending}
                  onClick={() => match(c.local, c.remote, "local")}
                >
                  Объединить · аудио с iPhone
                  <br />
                  <small>
                    {c.local.audio.extension} ·{" "}
                    {formatBytes(c.local.audio.size)}
                  </small>
                </button>
                <button
                  disabled={pending}
                  onClick={() => match(c.local, c.remote, "remote")}
                >
                  Объединить · аудио с компьютера
                  <br />
                  <small>
                    {c.remote.audio.extension} ·{" "}
                    {formatBytes(c.remote.audio.size)}
                  </small>
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
      <ManualTrackMatch review={review} />
      <Button
        variant="text"
        disabled={pending}
        onClick={() => void decide(emptyDecisions())}
      >
        Сбросить решения
      </Button>
      <div className={s.stickyActions}>
        <Button
          variant="primary"
          size="large"
          className={s.action}
          disabled={pending || plan.conflicts.length > 0}
          onClick={() => void run(() => syncApi.start())}
        >
          {plan.conflicts.length
            ? "Сначала разрешите конфликты"
            : unchanged
              ? "Завершить сверку"
              : "Начать синхронизацию"}
        </Button>
        <p>Изменения вступят в силу после передачи и проверки файлов.</p>
      </div>
    </>
  );
}
