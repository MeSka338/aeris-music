import { useSyncDevices } from "../../model/useSyncDevices";
import { Button } from "@/shared/ui/Button";
import s from "./DevicesTab.module.scss";
export function DevicesTab({ active }: { active: boolean }) {
  const { peers, pending, locked, forget } = useSyncDevices();
  return (
    <section className={s.root}>
      <h2>Связанные устройства</h2>
      <p className={s.hint}>
        Соединение открывается только по кнопке. Удаление связи потребует нового
        QR-кода.
      </p>
      {peers.length ? (
        peers.map((p) => (
          <div className={s.device} key={p.id}>
            <span>{p.name}</span>
            <Button
              variant="text"
              disabled={pending || active || locked}
              onClick={() => void forget(p.id)}
            >
              Забыть устройство
            </Button>
          </div>
        ))
      ) : (
        <p className={s.hint}>Связанных устройств пока нет.</p>
      )}
    </section>
  );
}
