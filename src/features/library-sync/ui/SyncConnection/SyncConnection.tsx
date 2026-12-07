import { useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { type Peer, useSyncSession, syncApi } from "@/entities/sync-session";

import s from "./SyncConnection.module.scss";
export function SyncConnection({
  peers,
  scanning,
  scanQr,
}: {
  peers: Peer[];
  scanning: boolean;
  scanQr: () => Promise<void>;
}) {
  const { session, run, pending } = useSyncSession();
  const isHost = session.role === "host";
  const [manualQr, setManualQr] = useState(false);
  const [qrText, setQrText] = useState("");
  return (
    <>
      {["idle", "cancelled", "completed", "error"].includes(session.stage) && (
        <div className={s.start}>
          <p>
            Подключите устройства к одной домашней сети и откройте приложение на
            обоих.
          </p>
          {isHost ? (
            <button
              className={s.primary}
              disabled={pending || !isTauri()}
              onClick={() => void run(() => syncApi.prepare())}
            >
              Подготовить соединение
            </button>
          ) : (
            <>
              <button
                className={s.primary}
                disabled={pending || scanning || !isTauri()}
                onClick={() => void scanQr()}
              >
                Сканировать QR на компьютере
              </button>
              {peers.map((p) => (
                <button
                  key={p.id}
                  className={s.secondary}
                  disabled={pending}
                  onClick={() =>
                    void run(() => syncApi.connect(undefined, p.id))
                  }
                >
                  Подключиться: {p.name}
                </button>
              ))}
              <button className={s.text} onClick={() => setManualQr(!manualQr)}>
                Вставить код подключения
              </button>
            </>
          )}
        </div>
      )}
      {manualQr && !isHost && (
        <form
          className={s.form}
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => syncApi.connect(qrText.trim()));
          }}
        >
          <label>
            Код с компьютера
            <textarea
              value={qrText}
              onChange={(e) => setQrText(e.target.value)}
              placeholder="aero-sync:…"
            />
          </label>
          <button className={s.secondary} disabled={pending || !qrText.trim()}>
            Подключиться
          </button>
        </form>
      )}
    </>
  );
}
