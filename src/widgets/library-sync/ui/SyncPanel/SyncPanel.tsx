import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Modal } from "@/shared/ui/Modal";
import { Alert } from "@/shared/ui/Alert";
import { Button } from "@/shared/ui/Button";
import { ModalHeader } from "@/shared/ui/ModalHeader";
import { useSyncSession, syncApi, type Peer } from "@/entities/sync-session";
import {
  useQrScanner,
  SyncConnection,
  PairingView,
  SyncReview,
  TransferProgress,
} from "@/features/library-sync";

import { DevicesTab } from "@/features/manage-sync-devices";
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
  const [tab, setTab] = useState<"sync" | "devices">("sync");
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
      <ModalHeader
        className={s.header}
        titleId="sync-title"
        title="Синхронизация по Wi-Fi"
        eyebrow="ВАША КОЛЛЕКЦИЯ"
        headingLevel={1}
        onClose={close}
        closeDisabled={applying || scanning}
        closeLabel="Закрыть синхронизацию"
      />
      <nav className={s.tabs} aria-label="Управление синхронизацией">
        {(["sync", "devices"] as const).map((id, i) => (
          <button
            key={id}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => {
              setTab(id);
              setNotice(null);
            }}
          >
            {["Синхронизация", "Устройства"][i]}
          </button>
        ))}
      </nav>
      {(error || notice) && (
        <Alert
          variant={error ? "error" : "info"}
          className={s.error}
          onDismiss={() => {
            clearError();
            setNotice(null);
          }}
        >
          {error || notice}
        </Alert>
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
              <Button
                variant="primary"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    if (isHost) await syncApi.prepare();
                    else await syncApi.resume();
                  })
                }
              >
                {isHost ? "Подготовить соединение" : "Продолжить"}
              </Button>
            </div>
          )}
          {session.stage === "interrupted" && !isHost && (
            <Button
              variant="text"
              disabled={pending}
              onClick={() => void refresh()}
            >
              Начать сравнение заново
            </Button>
          )}
          {!["idle", "cancelled", "completed", "error"].includes(
            session.stage,
          ) && (
            <button
              disabled={pending || applying}
              onClick={() => void run(() => syncApi.cancel())}
            >
              {active ? "Приостановить" : "Завершить сеанс"}
            </button>
          )}
        </>
      )}
      {tab === "devices" && <DevicesTab active={active} />}
    </Modal>
  );
}
