import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Modal } from "@/shared/ui/Modal";
import { AppIcon } from "@/shared/ui/AppIcon";
import { useSyncSession, syncApi, type Peer } from "@/entities/sync-session";
import {
  useQrScanner,
  SyncConnection,
  PairingView,
  SyncReview,
  TransferProgress,
} from "@/features/library-sync";

import { DevicesTab } from "@/features/manage-sync-devices";
import { RecoveryTab } from "@/features/restore-track";
import s from "./SyncPanel.module.scss";
const labels: Record<string, string> = {
  idle: "Ваша музыка на двух устройствах",
  waiting: "Готов к подключению",
  connecting: "Подключаемся",
  discovering: "Ищем компьютер",
  preparing: "Подготавливаем коллекции",
  connected: "iPhone подключён",
  review: "Проверьте изменения",
  transferring: "Передаём музыку",
  applying: "Применяем изменения",
  confirming: "Подтверждаем результат",
  completed: "Всё синхронизировано",
  cancelled: "Сеанс завершён",
  interrupted: "Сеанс не завершён",
  error: "Не удалось подключиться",
};
export function SyncPanel({ onClose }: { onClose: () => void }) {
  const { session, error, pending, run, clearError } = useSyncSession();
  const [tab, setTab] = useState<"sync" | "devices" | "recovery">("sync");
  const [peers, setPeers] = useState<Peer[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const { scanning, scanQr } = useQrScanner(setNotice);
  const isHost = session.role === "host";
  const active = [
    "connecting",
    "discovering",
    "preparing",
    "transferring",
    "applying",
    "confirming",
  ].includes(session.stage);
  const applying = ["applying", "confirming"].includes(session.stage);
  const plan = session.plan;
  const unchanged =
    !!plan &&
    !plan.conflicts.length &&
    !plan.addedLocal &&
    !plan.addedRemote &&
    !plan.changed &&
    !plan.removed &&
    !plan.collectionsChanged;
  useEffect(() => {
    if (!isTauri()) return;
    void run(() => syncApi.peers()).then((v) => {
      if (v) setPeers(v);
    });
  }, []);
  const refresh = async () => {
    if (isHost) {
      await run(async () => {
        await syncApi.cancel();
        return syncApi.prepare();
      });
    } else {
      await run(async () => {
        const { peerId } = await syncApi.comparison();
        await syncApi.cancel();
        return syncApi.connect(undefined, peerId);
      });
    }
  };
  const close = () => {
    if (!applying && !scanning) onClose();
  };
  return (
    <Modal
      onClose={close}
      closeDisabled={applying || scanning}
      labelledBy="sync-title"
      className={s.panel}
    >
      <header className={s.header}>
        <div>
          <span className={s.eyebrow}>ВАША КОЛЛЕКЦИЯ</span>
          <h1 id="sync-title">Синхронизация по Wi-Fi</h1>
        </div>
        <button
          onClick={close}
          disabled={applying || scanning}
          aria-label="Закрыть синхронизацию"
        >
          <AppIcon name="close" />
        </button>
      </header>
      <nav className={s.tabs} aria-label="Управление синхронизацией">
        {(["sync", "devices", "recovery"] as const).map((id, i) => (
          <button
            key={id}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => {
              setTab(id);
              setNotice(null);
            }}
          >
            {["Синхронизация", "Устройства", "Восстановление"][i]}
          </button>
        ))}
      </nav>
      {(error || notice) && (
        <div className={s.error} role="alert">
          {error || notice}
          <button
            onClick={() => {
              clearError();
              setNotice(null);
            }}
            aria-label="Скрыть сообщение"
          >
            <AppIcon name="close" />
          </button>
        </div>
      )}
      {!isTauri() && (
        <p className={s.hint}>
          Передача доступна в установленном приложении на компьютере и iPhone.
        </p>
      )}
      {tab === "sync" && (
        <>
          <div className={s.status} aria-live="polite">
            <span className={active ? s.pulse : s.statusDot} />
            <div>
              <h2>
                {session.stage === "review" && unchanged
                  ? "Коллекции уже совпадают"
                  : labels[session.stage] || "Подготовка"}
              </h2>
              <p>
                {session.message ||
                  (session.stage === "review"
                    ? "Проверьте итоговую коллекцию и разрешите отличия перед передачей."
                    : "Запускайте синхронизацию, когда вам удобно. Автоматической передачи нет.")}
              </p>
              {session.peerName && (
                <small>Устройство: {session.peerName}</small>
              )}
            </div>
          </div>
          <SyncConnection peers={peers} scanning={scanning} scanQr={scanQr} />
          {isHost && session.stage === "waiting" && session.qrSvg && (
            <PairingView
              session={session}
              pending={pending}
              refresh={refresh}
              setNotice={setNotice}
            />
          )}
          {!isHost && session.stage === "review" && plan && (
            <SyncReview
              key={session.sessionId}
              plan={plan}
              unchanged={unchanged}
            />
          )}
          {active && <TransferProgress session={session} />}
          {session.stage === "interrupted" && (
            <div className={s.start}>
              <p>
                Подготовьте соединение на компьютере, затем продолжите передачу
                на iPhone. Уже полученные блоки будут использованы повторно.
              </p>
              <button
                className={s.primary}
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    if (isHost) await syncApi.prepare();
                    else await syncApi.resume();
                  })
                }
              >
                {isHost ? "Подготовить соединение" : "Продолжить"}
              </button>
            </div>
          )}
          {session.stage === "interrupted" && !isHost && (
            <button
              className={s.text}
              disabled={pending}
              onClick={() => void refresh()}
            >
              Начать сравнение заново
            </button>
          )}
          {!["idle", "cancelled", "completed", "error"].includes(
            session.stage,
          ) && (
            <button
              className={s.text}
              disabled={pending || applying}
              onClick={() => void run(() => syncApi.cancel())}
            >
              {active ? "Приостановить" : "Завершить сеанс"}
            </button>
          )}
        </>
      )}
      {tab === "devices" && <DevicesTab active={active} />}
      {tab === "recovery" && <RecoveryTab />}
    </Modal>
  );
}
