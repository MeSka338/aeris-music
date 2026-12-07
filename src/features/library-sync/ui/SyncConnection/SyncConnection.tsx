import { useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { type Peer, useSyncSession, syncApi } from "@/entities/sync-session";
import { Button } from "@/shared/ui/Button";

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
            <Button
              variant="primary"
              size="large"
              className={s.action}
              disabled={pending || !isTauri()}
              onClick={() => void run(() => syncApi.prepare())}
            >
              Подготовить соединение
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                size="large"
                className={s.action}
                disabled={pending || scanning || !isTauri()}
                onClick={() => void scanQr()}
              >
                Сканировать QR на компьютере
              </Button>
              {peers.map((p) => (
                <Button
                  key={p.id}
                  size="large"
                  className={s.action}
                  disabled={pending}
                  onClick={() =>
                    void run(() => syncApi.connect(undefined, p.id))
                  }
                >
                  Подключиться: {p.name}
                </Button>
              ))}
              <Button variant="text" onClick={() => setManualQr(!manualQr)}>
                Вставить код подключения
              </Button>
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
          <Button
            type="submit"
            size="large"
            className={s.action}
            disabled={pending || !qrText.trim()}
          >
            Подключиться
          </Button>
        </form>
      )}
    </>
  );
}
