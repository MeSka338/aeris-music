import type { Session } from "@/entities/sync-session";
import { formatBytes } from "@/shared/lib/format";
import { ProgressBar } from "@/shared/ui/ProgressBar";
import s from "./TransferProgress.module.scss";
export function TransferProgress({ session }: { session: Session }) {
  return (
    <div className={s.progress}>
      <ProgressBar
        max={session.total || 1}
        value={session.total ? session.completed : undefined}
        label="Передача музыки"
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
