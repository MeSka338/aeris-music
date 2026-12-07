import type { Conflict, Plan } from "@/entities/sync-session";
import type { SyncReviewState } from "../../model/useSyncReview";
import { CoverPreview } from "../CoverPreview";
import { formatBytes } from "@/shared/lib/format";
import { Button } from "@/shared/ui/Button";
import s from "./SyncConflicts.module.scss";
function describe(value: unknown, conflict: Conflict): string {
  if (value === null) return conflict.deletion ? "Удалить" : "Не указано";
  if (typeof value === "string") return value;
  if (Array.isArray(value))
    return `${value.length} треков · ${value.slice(0, 3).join(", ")}`;
  if (typeof value === "object" && value) {
    const o = value as Record<string, unknown>;
    if ("title" in o) return `Сохранить «${o.title}»`;
    if ("name" in o) return `Сохранить «${o.name}»`;
    if ("size" in o) return `${o.extension} · ${formatBytes(Number(o.size))}`;
  }
  return String(value);
}
export function SyncConflicts({
  plan,
  review,
}: {
  plan: Plan;
  review: SyncReviewState;
}) {
  const { decisions, decide, pending } = review;
  return (
    <>
      {plan.conflicts.length > 0 && (
        <section>
          <div className={s.sectionHeading}>
            <h3>Требуют решения · {plan.conflicts.length}</h3>
            <div>
              <Button
                variant="text"
                disabled={pending}
                onClick={() =>
                  void decide({
                    ...decisions.current,
                    fields: {
                      ...decisions.current.fields,
                      ...Object.fromEntries(
                        plan.conflicts.map((c) => [
                          c.id,
                          { side: "local" as const },
                        ]),
                      ),
                    },
                  })
                }
              >
                Все с iPhone
              </Button>
              <Button
                variant="text"
                disabled={pending}
                onClick={() =>
                  void decide({
                    ...decisions.current,
                    fields: {
                      ...decisions.current.fields,
                      ...Object.fromEntries(
                        plan.conflicts.map((c) => [
                          c.id,
                          { side: "remote" as const },
                        ]),
                      ),
                    },
                  })
                }
              >
                Все с компьютера
              </Button>
            </div>
          </div>
          {plan.conflicts.map((c) => (
            <article key={c.id} className={s.conflict}>
              <h4>{c.title}</h4>
              <p>{c.field}</p>
              <div className={s.versions}>
                {(["local", "remote"] as const).map((side) => (
                  <button
                    key={side}
                    disabled={pending}
                    onClick={() =>
                      void decide({
                        ...decisions.current,
                        fields: {
                          ...decisions.current.fields,
                          [c.id]: { side },
                        },
                      })
                    }
                  >
                    <small>{side === "local" ? "IPHONE" : "КОМПЬЮТЕР"}</small>
                    {c.field === "Обложка" && (
                      <CoverPreview value={c[side]} side={side} />
                    )}
                    <span>{describe(c[side], c)}</span>
                  </button>
                ))}
              </div>
              {!c.deletion &&
                ["Название", "Исполнитель", "Альбом", "Жанр"].includes(
                  c.field,
                ) && (
                  <form
                    className={s.custom}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const input = new FormData(e.currentTarget).get(
                        "custom",
                      ) as string;
                      void decide({
                        ...decisions.current,
                        fields: {
                          ...decisions.current.fields,
                          [c.id]: {
                            side: "custom",
                            value: input || null,
                          },
                        },
                      });
                    }}
                  >
                    <input
                      name="custom"
                      required={c.field === "Название"}
                      aria-label={`Своё значение: ${c.field}, ${c.title}`}
                      placeholder="Своё значение"
                    />
                    <Button type="submit" variant="text" disabled={pending}>
                      Применить
                    </Button>
                  </form>
                )}
            </article>
          ))}
        </section>
      )}
    </>
  );
}
