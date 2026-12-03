import { EmptyState } from "@/shared/ui/EmptyState";
import { Button } from "@/shared/ui/Button";
import s from "./LibrarySearchEmpty.module.scss";
export function LibrarySearchEmpty({
  query,
  onClear,
}: {
  query: string;
  onClear: () => void;
}) {
  return (
    <div>
      <h2 className={s.title}>Результаты поиска</h2>
      <EmptyState
        title="Ничего не найдено"
        description={
          <>
            По запросу «{query.trim()}» ничего не найдено.
            <br />
            Попробуйте название трека, исполнителя или альбома.
          </>
        }
        action={<Button onClick={onClear}>Очистить поиск</Button>}
      />
    </div>
  );
}
