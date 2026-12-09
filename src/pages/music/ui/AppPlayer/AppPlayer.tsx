import { useSyncSession } from "@/entities/sync-session";
import { useEffect, useState } from "react";
import {
  audioEngine,
  registerMediaControls,
  resolveMediaArtwork,
  useAudioState,
  useTrackCoverUrl,
  preloadTrackCover,
  type Track,
} from "@/entities/track";

import { useTrackSlider } from "./useTrackSlider";
import { SeekControl } from "@/features/seek-track";
import { RangeSlider } from "@/shared/ui/RangeSlider";
import { AppIcon, type AppIconName } from "@/shared/ui/AppIcon";
import { IconButton } from "@/shared/ui/IconButton";
import { AppDialog } from "@/shared/ui/AppDialog";
import s from "./AppPlayer.module.scss";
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
  const { session: syncSession } = useSyncSession();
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
  useEffect(
    () =>
      audioEngine.subscribeErrors(() => {
        const message =
          "Не удалось воспроизвести трек. Проверьте доступность файла.";
        setPlaybackError(message);
        onError(message);
      }),
    [onError],
  );
  const run = (action: () => void | Promise<void>) => {
    setPlaybackError(null);
    return Promise.resolve()
      .then(action)
      .catch(() => {
        const message =
          "Не удалось воспроизвести трек. Проверьте доступность файла.";
        setPlaybackError(message);
        onError(message);
      });
  };
  const queue = audioEngine.getQueue();
  const index = queue.findIndex((item) => item.id === track?.id);
  const queueLength = queue.length;
  const previous = queue[index - 1];
  const next = queue[index + 1];
  const skip = (direction: number) =>
    run(() => (direction < 0 ? audioEngine.next() : audioEngine.previous()));
  const swipe = useTrackSlider({
    trackId: track?.id,
    canPrevious: !!previous,
    canNext: !!next,
    onSkip: skip,
  });
  const slides = [previous, track, next];
  useEffect(() => {
    const queue = audioEngine.getQueue();
    const index = queue.findIndex((item) => item.id === track?.id);
    for (const neighbor of [queue[index - 1], queue[index + 1]]) {
      if (neighbor) void preloadTrackCover(neighbor).catch(() => {});
    }
  }, [track?.id, track?.coverFileName, state.isShuffle]);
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
  const toggle = () =>
    run(() => (state.isPlaying ? audioEngine.pause() : audioEngine.play()));
  const control = (
    name: AppIconName,
    label: string,
    onClick: () => void,
    pressed?: boolean,
    disabled = false,
  ) => (
    <IconButton
      name={name}
      variant="ghost"
      className={s.iconButton}
      aria-label={label}
      active={pressed}
      disabled={disabled || (name === "heart" && syncSession.locked)}
      onClick={onClick}
    />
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
              () => skip(1),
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
              () => skip(-1),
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
          <SeekControl
            key={track.id}
            className={s.desktopSeek}
            inline
            currentTime={state.currentTime}
            duration={state.duration}
            onCommit={(seconds) => {
              if (audioEngine.getCurrentTrack()?.id === track.id)
                audioEngine.seek(seconds);
            }}
          />
        </div>
        <div className={s.desktopPlayerActions}>
          {control(
            state.isMuted || state.volume === 0 ? "volumeMuted" : "volume",
            state.isMuted ? "Включить звук" : "Выключить звук",
            () => audioEngine.toggleMute(),
            state.isMuted,
          )}
          <RangeSlider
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
          <IconButton
            name="more"
            variant="ghost"
            className={s.iconButton}
            aria-label="Действия с текущим треком"
            onClick={(event) => onActions(track.id, event.currentTarget)}
          />
          {control("expand", "Развернуть плеер", () => setExpanded(true))}
        </div>
      </div>
      <div className={s.miniPlayer} {...swipe.handlers}>
        <div className={s.miniViewport}>
          <div ref={swipe.miniRef} style={swipe.style} className={s.slideRail}>
            {slides.map((item, position) => (
              <div
                key={position}
                className={s.slide}
                style={{ left: `${(position - 1) * 100}%` }}
                aria-hidden={position !== 1}
                inert={position !== 1}
              >
                {item && (
                  <button
                    className={s.miniInfo}
                    onClick={() => setExpanded(true)}
                    aria-label={`Открыть плеер: ${item.title}`}
                  >
                    <span className={s.miniCover}>
                      <SlideArtwork track={item} />
                    </span>
                    <span className={s.trackText}>
                      <strong>{item.title}</strong>
                      <small>{item.artist || "Неизвестный исполнитель"}</small>
                    </span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
        {control(
          state.isPlaying ? "pause" : "play",
          state.isPlaying ? "Пауза" : "Воспроизвести",
          toggle,
        )}
        {control(
          "next",
          "Следующий трек",
          () => skip(-1),
          undefined,
          index >= queueLength - 1,
        )}
        <div className={s.miniProgress}>
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>
      {expanded && (
        <AppDialog
          className={s.playerDialog}
          title="Сейчас играет"
          full
          swipeToClose
          onClose={() => setExpanded(false)}
        >
          <div className={s.playerContent} {...swipe.handlers}>
            {playbackError && (
              <p className={s.error} role="alert">
                {playbackError}
              </p>
            )}
            <div className={s.playerArtwork}>
              <div
                ref={swipe.artworkRef}
                style={swipe.style}
                className={s.slideRail}
              >
                {slides.map((item, position) => (
                  <div
                    key={position}
                    className={s.slide}
                    style={{ left: `${(position - 1) * 100}%` }}
                    aria-hidden={position !== 1}
                  >
                    {item && <SlideArtwork track={item} />}
                  </div>
                ))}
              </div>
            </div>
            <div className={s.titleViewport}>
              <div
                ref={swipe.titleRef}
                style={swipe.style}
                className={s.slideRail}
              >
                {slides.map((item, position) => (
                  <div
                    key={position}
                    className={s.slide}
                    style={{ left: `${(position - 1) * 100}%` }}
                    aria-hidden={position !== 1}
                    inert={position !== 1}
                  >
                    {item && (
                      <div className={s.playerTitle}>
                        <div>
                          <h1>{item.title}</h1>
                          <p>{item.artist || "Неизвестный исполнитель"}</p>
                          {item.album && <small>{item.album}</small>}
                        </div>
                        {control(
                          "heart",
                          "В избранное",
                          () => onFavorite(item.id),
                          favorites.includes(item.id),
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <SeekControl
              key={track.id}
              className={s.seek}
              currentTime={state.currentTime}
              duration={state.duration}
              onCommit={(seconds) => {
                if (audioEngine.getCurrentTrack()?.id === track.id)
                  audioEngine.seek(seconds);
              }}
            />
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
                () => skip(1),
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
                () => skip(-1),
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
              <RangeSlider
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

function SlideArtwork({ track }: { track: Track }) {
  const cover = useTrackCoverUrl(track);
  return cover ? (
    <img src={cover} alt="" draggable={false} />
  ) : (
    <AppIcon name="music" />
  );
}
