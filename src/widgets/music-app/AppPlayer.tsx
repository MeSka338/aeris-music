import { useEffect, useState } from "react";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { registerMediaControls } from "@/shared/lib/audio/mediaControls";
import { resolveMediaArtwork } from "@/entities/track/api/mediaArtwork";
import { useAudioState } from "@/shared/hooks/useAudioState";
import { useTrackCoverUrl } from "@/entities/track/model/useTrackCoverUrl";
import { formatTime } from "@/shared/utils/formatTime";
import { AppIcon, type AppIconName } from "./AppIcon";
import { AppDialog } from "./AppDialog";
import s from "./MusicApp.module.scss";
export function AppPlayer({
  favorites,
  onFavorite,
  onActions,
  onError,
}: {
  favorites: string[];
  onFavorite: (id: string) => void;
  onActions: (id: string, anchor?: HTMLElement) => void;
  onError: (message: string) => void;
}) {
  const state = useAudioState();
  const track = audioEngine.getCurrentTrack();
  const cover = useTrackCoverUrl(track);
  const [expanded, setExpanded] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  useEffect(
    () =>
      registerMediaControls(audioEngine, {
        resolveArtwork: resolveMediaArtwork,
      }),
    [],
  );
  const run = (action: () => void | Promise<void>) => {
    setPlaybackError(null);
    void Promise.resolve()
      .then(action)
      .catch(() => {
        const message =
          "Не удалось воспроизвести трек. Проверьте доступность файла.";
        setPlaybackError(message);
        onError(message);
      });
  };
  if (!track)
    return (
      <div className={s.desktopIdle}>
        <AppIcon name="music" />
        <span>
          Выберите трек, чтобы начать слушать
          <small>Плеер всегда под рукой</small>
        </span>
      </div>
    );
  const index = audioEngine.getQueue().findIndex((t) => t.id === track.id);
  const queueLength = audioEngine.getQueue().length;
  const toggle = () =>
    run(() => (state.isPlaying ? audioEngine.pause() : audioEngine.play()));
  const control = (
    name: AppIconName,
    label: string,
    onClick: () => void,
    pressed?: boolean,
    disabled = false,
  ) => (
    <button
      className={s.iconButton}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <AppIcon name={name} />
    </button>
  );
  const art = cover ? <img src={cover} alt="" /> : <AppIcon name="music" />;
  const progress =
    state.duration > 0
      ? Math.min(100, (state.currentTime / state.duration) * 100)
      : 0;
  return (
    <>
      <div className={s.desktopPlayer}>
        <div className={s.desktopTrack}>
          <button
            className={s.miniInfo}
            onClick={() => setExpanded(true)}
            aria-label={`Открыть плеер: ${track.title}`}
          >
            <span className={s.miniCover}>{art}</span>
            <span className={s.trackText}>
              <strong>{track.title}</strong>
              <small>{track.artist || "Неизвестный исполнитель"}</small>
            </span>
          </button>
          {control(
            "heart",
            "В избранное",
            () => onFavorite(track.id),
            favorites.includes(track.id),
          )}
        </div>
        <div className={s.desktopPlayback}>
          <div className={s.transport}>
            {control(
              "shuffle",
              "Перемешивание",
              () => audioEngine.toggleShuffle(),
              state.isShuffle,
            )}
            {control(
              "prev",
              "Предыдущий трек",
              () => run(() => audioEngine.previous()),
              undefined,
              index <= 0,
            )}
            <button
              className={s.playButton}
              aria-label={state.isPlaying ? "Пауза" : "Воспроизвести"}
              title="Пробел — воспроизведение / пауза"
              onClick={toggle}
            >
              <AppIcon name={state.isPlaying ? "pause" : "play"} />
            </button>
            {control(
              "next",
              "Следующий трек",
              () => run(() => audioEngine.next()),
              undefined,
              index >= queueLength - 1,
            )}
            {control(
              "repeat",
              "Повтор трека",
              () =>
                audioEngine.setRepeatMode(
                  state.repeatMode === "one" ? "off" : "one",
                ),
              state.repeatMode === "one",
            )}
          </div>
          <label className={s.desktopSeek}>
            <span>{formatTime(state.currentTime)}</span>
            <input
              type="range"
              aria-label="Позиция воспроизведения"
              min={0}
              max={state.duration || 0}
              step={0.1}
              value={Math.min(state.currentTime, state.duration)}
              disabled={!state.duration}
              onChange={(event) => audioEngine.seek(Number(event.target.value))}
            />
            <span>{formatTime(state.duration)}</span>
          </label>
        </div>
        <div className={s.desktopPlayerActions}>
          {control(
            state.isMuted || state.volume === 0 ? "volumeMuted" : "volume",
            state.isMuted ? "Включить звук" : "Выключить звук",
            () => audioEngine.toggleMute(),
            state.isMuted,
          )}
          <input
            type="range"
            aria-label="Громкость"
            min={0}
            max={1}
            step={0.01}
            value={state.isMuted ? 0 : state.volume}
            onChange={(event) => {
              audioEngine.setVolume(Number(event.target.value));
              if (state.isMuted) audioEngine.toggleMute();
            }}
          />
          <button
            className={s.iconButton}
            aria-label="Действия с текущим треком"
            onClick={(event) => onActions(track.id, event.currentTarget)}
          >
            <AppIcon name="more" />
          </button>
          {control("expand", "Развернуть плеер", () => setExpanded(true))}
        </div>
      </div>
      <div className={s.miniPlayer}>
        <button
          className={s.miniInfo}
          onClick={() => setExpanded(true)}
          aria-label={`Открыть плеер: ${track.title}`}
        >
          <span className={s.miniCover}>{art}</span>
          <span className={s.trackText}>
            <strong>{track.title}</strong>
            <small>{track.artist || "Неизвестный исполнитель"}</small>
          </span>
        </button>
        {control(
          state.isPlaying ? "pause" : "play",
          state.isPlaying ? "Пауза" : "Воспроизвести",
          toggle,
        )}
        {control(
          "next",
          "Следующий трек",
          () => run(() => audioEngine.next()),
          undefined,
          index >= queueLength - 1,
        )}
        <div className={s.miniProgress}>
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>
      {expanded && (
        <AppDialog
          title="Сейчас играет"
          full
          onClose={() => setExpanded(false)}
        >
          <div className={s.playerContent}>
            {playbackError && (
              <p className={s.error} role="alert">
                {playbackError}
              </p>
            )}
            <div className={s.playerArtwork}>{art}</div>
            <div className={s.playerTitle}>
              <div>
                <h1>{track.title}</h1>
                <p>{track.artist || "Неизвестный исполнитель"}</p>
                {track.album && <small>{track.album}</small>}
              </div>
              {control(
                "heart",
                "В избранное",
                () => onFavorite(track.id),
                favorites.includes(track.id),
              )}
            </div>
            <div className={s.seek}>
              <input
                type="range"
                aria-label="Позиция воспроизведения"
                min={0}
                max={state.duration || 0}
                step={0.1}
                value={Math.min(state.currentTime, state.duration)}
                disabled={!state.duration}
                onChange={(event) =>
                  audioEngine.seek(Number(event.target.value))
                }
              />
              <div>
                <span>{formatTime(state.currentTime)}</span>
                <span>{formatTime(state.duration)}</span>
              </div>
            </div>
            <div className={s.transport}>
              {control(
                "shuffle",
                "Перемешивание",
                () => audioEngine.toggleShuffle(),
                state.isShuffle,
              )}
              {control(
                "prev",
                "Предыдущий трек",
                () => run(() => audioEngine.previous()),
                undefined,
                index <= 0,
              )}
              <button
                className={s.playButton}
                aria-label={state.isPlaying ? "Пауза" : "Воспроизвести"}
                onClick={toggle}
              >
                <AppIcon name={state.isPlaying ? "pause" : "play"} />
              </button>
              {control(
                "next",
                "Следующий трек",
                () => run(() => audioEngine.next()),
                undefined,
                index >= queueLength - 1,
              )}
              {control(
                "repeat",
                "Повтор трека",
                () =>
                  audioEngine.setRepeatMode(
                    state.repeatMode === "one" ? "off" : "one",
                  ),
                state.repeatMode === "one",
              )}
            </div>
            <label className={s.volume}>
              <AppIcon name="volume" />
              <span className={s.srOnly}>Громкость</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={state.isMuted ? 0 : state.volume}
                onChange={(event) => {
                  audioEngine.setVolume(Number(event.target.value));
                  if (state.isMuted) audioEngine.toggleMute();
                }}
              />
            </label>
            <div className={s.playerFooter}>
              <button
                onClick={() => {
                  setExpanded(false);
                  onActions(track.id);
                }}
              >
                <AppIcon name="more" />
                Действия с треком
              </button>
            </div>
          </div>
        </AppDialog>
      )}
    </>
  );
}
