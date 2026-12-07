import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  scan,
  Format,
  checkPermissions,
  requestPermissions,
} from "@tauri-apps/plugin-barcode-scanner";
import { Modal } from "@/shared/ui/Modal";
import { AppIcon } from "@/shared/ui/AppIcon";
import { useSyncSession } from "../model/SyncContext";
import { syncApi } from "../api/sync";
import type { Decisions, Peer, Conflict, Song, Snapshot } from "../model/types";
import type { Track } from "@/entities/track/model/types";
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
const bytes = (n: number) => `${(n / 1048576).toFixed(1)} МБ`;
const emptyDecisions = (): Decisions => ({ fields: {}, matches: [] });
function describe(value: unknown, conflict: Conflict): string {
  if (value === null) return conflict.deletion ? "Удалить" : "Не указано";
  if (typeof value === "string") return value;
  if (Array.isArray(value))
    return `${value.length} треков · ${value.slice(0, 3).join(", ")}`;
  if (typeof value === "object" && value) {
    const o = value as Record<string, unknown>;
    if ("title" in o) return `Сохранить «${o.title}»`;
    if ("name" in o) return `Сохранить «${o.name}»`;
    if ("size" in o) return `${o.extension} · ${bytes(Number(o.size))}`;
  }
  return String(value);
}
function CoverPreview({
  value,
  side,
}: {
  value: unknown;
  side: "local" | "remote";
}) {
  const hash =
    value && typeof value === "object" && "hash" in value
      ? String((value as { hash: string }).hash)
      : null;
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (!hash) return;
    let disposed = false;
    void invoke<string>("sync_preview_cover", { side, hash })
      .then((url) => {
        if (!disposed) setUrl(url);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
    };
  }, [hash, side]);
  return hash ? (
    url ? (
      <img
        className={s.coverPreview}
        src={url}
        alt={`Обложка ${side === "local" ? "на iPhone" : "на компьютере"}`}
      />
    ) : (
      <small>{failed ? "Предпросмотр недоступен" : "Загружаем обложку…"}</small>
    )
  ) : null;
}
type Recovery = { id: string; track: Track; reason: string };
export function SyncPanel({ onClose }: { onClose: () => void }) {
  const { session, error, pending, run, clearError } = useSyncSession();
  const [tab, setTab] = useState<"sync" | "devices" | "recovery">("sync");
  const [peers, setPeers] = useState<Peer[]>([]);
  const [recovery, setRecovery] = useState<Recovery[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const decisions = useRef<Decisions>(emptyDecisions());
  const [comparison, setComparison] = useState<{
    local: Snapshot;
    remote: Snapshot;
  } | null>(null);
  const [manual, setManual] = useState(false);
  const [localSearch, setLocalSearch] = useState("");
  const [remoteSearch, setRemoteSearch] = useState("");
  const [localId, setLocalId] = useState("");
  const [remoteId, setRemoteId] = useState("");
  const [audioSide, setAudioSide] = useState<"local" | "remote">("local");
  const [qrText, setQrText] = useState("");
  const [manualQr, setManualQr] = useState(false);
  const [clock, setClock] = useState(Date.now());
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
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    void run(() => syncApi.peers()).then((v) => {
      if (v) setPeers(v);
    });
  }, []);
  useEffect(() => {
    decisions.current = emptyDecisions();
    setComparison(null);
    if (!isTauri() || !session.sessionId || isHost) return;
    let disposed = false;
    void invoke<{ decisions: Decisions; local: Snapshot; remote: Snapshot }>(
      "sync_get_comparison",
    )
      .then((v) => {
        if (!disposed) {
          decisions.current = v.decisions;
          setComparison(v);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, [session.sessionId, isHost]);
  const showTab = async (next: typeof tab) => {
    setTab(next);
    setNotice(null);
    if (next === "devices") {
      const p = await run(() => syncApi.peers());
      if (p) setPeers(p);
    }
    if (next === "recovery") {
      const p = await run(() => invoke<Recovery[]>("get_recovery"));
      if (p) setRecovery(p);
    }
  };
  const scanQr = async () => {
    clearError();
    setNotice(null);
    setScanning(true);
    try {
      let permission = await checkPermissions();
      if (permission === "prompt") permission = await requestPermissions();
      if (permission !== "granted") {
        setNotice(
          "Разрешите камеру в настройках iPhone → aero → Камера. Также можно вставить код подключения с компьютера.",
        );
        return;
      }
      const result = await scan({
        formats: [Format.QRCode],
        cameraDirection: "back",
        windowed: false,
      });
      await run(() => syncApi.connect(result.content));
    } catch (e) {
      setNotice(`Сканирование завершено: ${String(e)}`);
    } finally {
      setScanning(false);
    }
  };
  const decide = async (next: Decisions) => {
    const saved = await run(() => syncApi.decide(next));
    if (saved) decisions.current = next;
  };
  const match = (local: Song, remote: Song, side: "local" | "remote") =>
    void decide({
      ...decisions.current,
      matches: [
        ...decisions.current.matches.filter(
          (m) => m.localId !== local.id && m.remoteId !== remote.id,
        ),
        { localId: local.id, remoteId: remote.id, audioSide: side },
      ],
    });
  const refresh = async () => {
    if (isHost) {
      await run(async () => {
        await syncApi.cancel();
        return syncApi.prepare();
      });
    } else {
      await run(async () => {
        await syncApi.cancel();
        return syncApi.connect(undefined, peers[0]?.id);
      });
    }
  };
  const songs = (side: "local" | "remote", query: string) =>
    comparison?.[side].tracks.filter((t) =>
      `${t.title} ${t.artist || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    ) || [];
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
            onClick={() => void showTab(id)}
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
          {["idle", "cancelled", "completed", "error"].includes(
            session.stage,
          ) && (
            <div className={s.start}>
              <p>
                Подключите устройства к одной домашней сети и откройте
                приложение на обоих.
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
                  <button
                    className={s.text}
                    onClick={() => setManualQr(!manualQr)}
                  >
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
              <button
                className={s.secondary}
                disabled={pending || !qrText.trim()}
              >
                Подключиться
              </button>
            </form>
          )}
          {isHost && session.stage === "waiting" && session.qrSvg && (
            <div className={s.pairing}>
              <img
                alt="QR-код для сопряжения с iPhone"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(session.qrSvg)}`}
              />
              <div>
                <h3>Откройте синхронизацию на iPhone</h3>
                <p>Нажмите «Сканировать QR» и наведите камеру на этот код.</p>
                <small>
                  {session.expiresAt && clock / 1000 >= session.expiresAt
                    ? "QR-код истёк. Создайте новый."
                    : `Код действует ещё ${Math.max(0, Math.ceil((session.expiresAt || 0) - clock / 1000))} сек.`}
                </small>
                <button
                  className={s.text}
                  disabled={pending}
                  onClick={() => void refresh()}
                >
                  Обновить QR
                </button>
                <button
                  className={s.text}
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(session.qr || "")
                      .then(() =>
                        setNotice("Код скопирован. Вставьте его на iPhone."),
                      )
                      .catch(() =>
                        setNotice(
                          "Не удалось скопировать код. Используйте QR.",
                        ),
                      )
                  }
                >
                  Скопировать код подключения
                </button>
              </div>
            </div>
          )}
          {!isHost && session.stage === "review" && plan && (
            <>
              <div className={s.summary}>
                <div>
                  <small>НА IPHONE</small>
                  <strong>+{plan.addedLocal}</strong>
                  <span>
                    треков ·{" "}
                    {bytes(plan.toLocal.reduce((n, b) => n + b.size, 0))}
                  </span>
                </div>
                <div>
                  <small>НА КОМПЬЮТЕР</small>
                  <strong>+{plan.addedRemote}</strong>
                  <span>
                    треков ·{" "}
                    {bytes(plan.toRemote.reduce((n, b) => n + b.size, 0))}
                  </span>
                </div>
                <div>
                  <small>ОБНОВЛЕНИЯ</small>
                  <strong>{plan.changed}</strong>
                  <span>треков</span>
                </div>
                <div>
                  <small>УДАЛЕНИЯ</small>
                  <strong>{plan.removed}</strong>
                  <span>в итоговом плане</span>
                </div>
              </div>
              {plan.collectionsChanged && (
                <p className={s.hint}>
                  Обновятся плейлисты или избранное. Итог:{" "}
                  {plan.result.playlists.length} плейлистов,{" "}
                  {plan.result.favorites.length} треков в избранном.
                </p>
              )}
              <details className={s.details}>
                <summary>
                  Просмотреть итоговую коллекцию · {plan.result.tracks.length}{" "}
                  треков
                </summary>
                <ul>
                  {plan.result.tracks.map((t) => (
                    <li key={t.id}>
                      <strong>{t.title}</strong>
                      <span>
                        {t.artist || "Без исполнителя"} ·{" "}
                        {t.album || "Без альбома"}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
              {plan.conflicts.length > 0 && (
                <section>
                  <div className={s.sectionHeading}>
                    <h3>Требуют решения · {plan.conflicts.length}</h3>
                    <div>
                      <button
                        className={s.text}
                        disabled={pending}
                        onClick={() =>
                          void decide({
                            ...decisions.current,
                            fields: {
                              ...decisions.current.fields,
                              ...Object.fromEntries(
                                plan.conflicts.map((c) => [
                                  c.id,
                                  { side: "local" as const },
                                ]),
                              ),
                            },
                          })
                        }
                      >
                        Все с iPhone
                      </button>
                      <button
                        className={s.text}
                        disabled={pending}
                        onClick={() =>
                          void decide({
                            ...decisions.current,
                            fields: {
                              ...decisions.current.fields,
                              ...Object.fromEntries(
                                plan.conflicts.map((c) => [
                                  c.id,
                                  { side: "remote" as const },
                                ]),
                              ),
                            },
                          })
                        }
                      >
                        Все с компьютера
                      </button>
                    </div>
                  </div>
                  {plan.conflicts.map((c) => (
                    <article key={c.id} className={s.conflict}>
                      <h4>{c.title}</h4>
                      <p>{c.field}</p>
                      <div className={s.versions}>
                        {(["local", "remote"] as const).map((side) => (
                          <button
                            key={side}
                            disabled={pending}
                            onClick={() =>
                              void decide({
                                ...decisions.current,
                                fields: {
                                  ...decisions.current.fields,
                                  [c.id]: { side },
                                },
                              })
                            }
                          >
                            <small>
                              {side === "local" ? "IPHONE" : "КОМПЬЮТЕР"}
                            </small>
                            {c.field === "Обложка" && (
                              <CoverPreview value={c[side]} side={side} />
                            )}
                            <span>{describe(c[side], c)}</span>
                          </button>
                        ))}
                      </div>
                      {!c.deletion &&
                        ["Название", "Исполнитель", "Альбом", "Жанр"].includes(
                          c.field,
                        ) && (
                          <form
                            className={s.custom}
                            onSubmit={(e) => {
                              e.preventDefault();
                              const input = new FormData(e.currentTarget).get(
                                "custom",
                              ) as string;
                              void decide({
                                ...decisions.current,
                                fields: {
                                  ...decisions.current.fields,
                                  [c.id]: {
                                    side: "custom",
                                    value: input || null,
                                  },
                                },
                              });
                            }}
                          >
                            <input
                              name="custom"
                              required={c.field === "Название"}
                              aria-label={`Своё значение: ${c.field}, ${c.title}`}
                              placeholder="Своё значение"
                            />
                            <button className={s.text} disabled={pending}>
                              Применить
                            </button>
                          </form>
                        )}
                    </article>
                  ))}
                </section>
              )}
              {plan.candidates.length > 0 && (
                <section>
                  <h3>Возможно, это одна песня</h3>
                  <p className={s.hint}>
                    Подтвердите совпадение и выберите аудиоверсию. Без выбора
                    файлы останутся отдельными.
                  </p>
                  {plan.candidates.map((c) => (
                    <article
                      className={s.conflict}
                      key={`${c.local.id}:${c.remote.id}`}
                    >
                      <h4>{c.local.title}</h4>
                      <p>{c.local.artist}</p>
                      <div className={s.versions}>
                        <button
                          disabled={pending}
                          onClick={() => match(c.local, c.remote, "local")}
                        >
                          Объединить · аудио с iPhone
                          <br />
                          <small>
                            {c.local.audio.extension} ·{" "}
                            {bytes(c.local.audio.size)}
                          </small>
                        </button>
                        <button
                          disabled={pending}
                          onClick={() => match(c.local, c.remote, "remote")}
                        >
                          Объединить · аудио с компьютера
                          <br />
                          <small>
                            {c.remote.audio.extension} ·{" "}
                            {bytes(c.remote.audio.size)}
                          </small>
                        </button>
                      </div>
                    </article>
                  ))}
                </section>
              )}
              <button className={s.text} onClick={() => setManual(!manual)}>
                Сопоставить треки вручную
              </button>
              {manual && comparison && (
                <div className={s.form}>
                  <label>
                    На iPhone
                    <input
                      value={localSearch}
                      onChange={(e) => setLocalSearch(e.target.value)}
                      placeholder="Поиск по названию или исполнителю"
                    />
                    <select
                      aria-label="Трек на iPhone"
                      value={localId}
                      onChange={(e) => setLocalId(e.target.value)}
                    >
                      <option value="">Выберите трек</option>
                      {songs("local", localSearch).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} — {t.artist}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    На компьютере
                    <input
                      value={remoteSearch}
                      onChange={(e) => setRemoteSearch(e.target.value)}
                      placeholder="Поиск по названию или исполнителю"
                    />
                    <select
                      aria-label="Трек на компьютере"
                      value={remoteId}
                      onChange={(e) => setRemoteId(e.target.value)}
                    >
                      <option value="">Выберите трек</option>
                      {songs("remote", remoteSearch).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} — {t.artist}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Аудиоверсия для обоих устройств
                    <select
                      value={audioSide}
                      onChange={(e) =>
                        setAudioSide(e.target.value as "local" | "remote")
                      }
                    >
                      <option value="local">С iPhone</option>
                      <option value="remote">С компьютера</option>
                    </select>
                  </label>
                  <button
                    className={s.secondary}
                    disabled={pending || !localId || !remoteId}
                    onClick={() => {
                      const l = comparison.local.tracks.find(
                        (t) => t.id === localId,
                      );
                      const r = comparison.remote.tracks.find(
                        (t) => t.id === remoteId,
                      );
                      if (l && r) match(l, r, audioSide);
                    }}
                  >
                    Подтвердить совпадение
                  </button>
                </div>
              )}
              <button
                className={s.text}
                disabled={pending}
                onClick={() => void decide(emptyDecisions())}
              >
                Сбросить решения
              </button>
              <div className={s.stickyActions}>
                <button
                  className={s.primary}
                  disabled={pending || plan.conflicts.length > 0}
                  onClick={() => void run(() => syncApi.start())}
                >
                  {plan.conflicts.length
                    ? "Сначала разрешите конфликты"
                    : unchanged
                      ? "Завершить сверку"
                      : "Начать синхронизацию"}
                </button>
                <p>
                  Изменения вступят в силу после передачи и проверки файлов.
                </p>
              </div>
            </>
          )}
          {active && (
            <div className={s.progress}>
              <progress
                max={session.total || 1}
                value={session.total ? session.completed : undefined}
              />
              <p>
                {session.total
                  ? `${bytes(session.completed)} из ${bytes(session.total)}`
                  : "Подождите…"}
              </p>
              <small>
                Оставьте приложения открытыми. Во время передачи изменения
                коллекции временно недоступны.
              </small>
            </div>
          )}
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
      {tab === "devices" && (
        <section>
          <h2>Связанные устройства</h2>
          <p className={s.hint}>
            Соединение открывается только по кнопке. Удаление связи потребует
            нового QR-кода.
          </p>
          {peers.length ? (
            peers.map((p) => (
              <div className={s.device} key={p.id}>
                <span>{p.name}</span>
                <button
                  className={s.text}
                  disabled={pending || active || session.locked}
                  onClick={() =>
                    void run(async () => {
                      await syncApi.forget(p.id);
                      setPeers(await syncApi.peers());
                    })
                  }
                >
                  Забыть устройство
                </button>
              </div>
            ))
          ) : (
            <p className={s.hint}>Связанных устройств пока нет.</p>
          )}
        </section>
      )}
      {tab === "recovery" && (
        <section>
          <h2>Восстановление музыки</h2>
          <p className={s.hint}>
            Здесь сохраняются удалённые треки и заменённые версии.
            Автоматической очистки нет.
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
                  disabled={pending || session.locked}
                  onClick={() =>
                    void run(async () => {
                      await invoke("restore_track", { recoveryId: item.id });
                      window.dispatchEvent(new Event("aero-library-refresh"));
                      setRecovery(await invoke<Recovery[]>("get_recovery"));
                    })
                  }
                >
                  Восстановить
                </button>
              </div>
            ))
          ) : (
            <p className={s.hint}>Сохранённых записей пока нет.</p>
          )}
        </section>
      )}
    </Modal>
  );
}
