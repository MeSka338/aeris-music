import { useEffect, useState } from "react";
import type { Session } from "@/entities/sync-session";
import { Button } from "@/shared/ui/Button";
import s from "./PairingView.module.scss";
export function PairingView({
  session,
  pending,
  refresh,
  setNotice,
}: {
  session: Session;
  pending: boolean;
  refresh: () => Promise<void>;
  setNotice: (notice: string | null) => void;
}) {
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={s.pairing}>
      <img
        alt="QR-код для сопряжения с iPhone"
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(session.qrSvg || "")}`}
      />
      <div>
        <h3>Откройте синхронизацию на iPhone</h3>
        <p>Нажмите «Сканировать QR» и наведите камеру на этот код.</p>
        <small>
          {session.expiresAt && clock / 1000 >= session.expiresAt
            ? "QR-код истёк. Создайте новый."
            : `Код действует ещё ${Math.max(0, Math.ceil((session.expiresAt || 0) - clock / 1000))} сек.`}
        </small>
        <Button
          variant="text"
          className={s.text}
          disabled={pending}
          onClick={() => void refresh()}
        >
          Обновить QR
        </Button>
        <Button
          variant="text"
          className={s.text}
          onClick={() =>
            void navigator.clipboard
              .writeText(session.qr || "")
              .then(() => setNotice("Код скопирован. Вставьте его на iPhone."))
              .catch(() =>
                setNotice("Не удалось скопировать код. Используйте QR."),
              )
          }
        >
          Скопировать код подключения
        </Button>
      </div>
    </div>
  );
}
