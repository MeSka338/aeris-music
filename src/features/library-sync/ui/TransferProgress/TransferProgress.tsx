import type { Session } from "@/entities/sync-session";
import { formatBytes } from "@/shared/lib/format";
import s from "./TransferProgress.module.scss";
export function TransferProgress({ session }: { session: Session }) {
  return (
    <div className={s.progress}>
      <progress
        max={session.total || 1}
        value={session.total ? session.completed : undefined}
      />
      <p>
        {session.total
          ? `${formatBytes(session.completed)} из ${formatBytes(session.total)}`
          : "Подождите…"}
      </p>
      <small>
        Оставьте приложения открытыми. Во время передачи изменения коллекции
        временно недоступны.
      </small>
    </div>
  );
}
