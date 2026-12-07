import { useRecovery } from "../../model/useRecovery";
import s from "./RecoveryTab.module.scss";
export function RecoveryTab() {
  const { recovery, pending, locked, restore } = useRecovery();
  return (
    <section className={s.root}>
      <h2>Восстановление музыки</h2>
      <p className={s.hint}>
        Здесь сохраняются удалённые треки и заменённые версии. Автоматической
        очистки нет.
      </p>
      {recovery.length ? (
        recovery.map((item) => (
          <div className={s.device} key={item.id}>
            <span>
              <strong>{item.track.title}</strong>
              <small>{item.reason}</small>
            </span>
            <button
              className={s.text}
              disabled={pending || locked}
              onClick={() => void restore(item.id)}
            >
              Восстановить
            </button>
          </div>
        ))
      ) : (
        <p className={s.hint}>Сохранённых записей пока нет.</p>
      )}
    </section>
  );
}
