import type { Track } from "@/entities/track/model/types";
import { TrackCover } from "@/entities/track/ui/TrackCover";
import { formatTime } from "@/shared/utils/formatTime";
import { AppIcon } from "@/shared/ui/AppIcon";
import { AppDialog } from "./AppDialog";
import type { useCollections } from "./useCollections";
import s from "./MusicApp.module.scss";
export type Sheet =
  | { type: "sort" }
  | { type: "actions"; track: Track }
  | { type: "playlistTrack"; track: Track }
  | { type: "playlistTracks"; ids: string[] }
  | { type: "playlistForm"; id?: string; trackId?: string; trackIds?: string[] }
  | { type: "delete"; ids: string[] }
  | { type: "deletePlaylist"; id: string };
export const sorts = {
  added: "Сначала новые",
  title: "По названию",
  artist: "По исполнителю",
};
type Props = {
  sheet: Sheet;
  locked?: boolean;
  anchor?: HTMLElement | null;
  setSheet: (sheet: Sheet | null) => void;
  collections: ReturnType<typeof useCollections>;
  sort: keyof typeof sorts;
  setSort: (sort: keyof typeof sorts) => void;
  playlistId?: string;
  playlistName: string;
  setPlaylistName: (name: string) => void;
  playlistForm: (id?: string, trackId?: string, trackIds?: string[]) => void;
  onEdit: (track: Track) => void;
  onDelete: (ids: string[]) => Promise<void>;
  onPlaylistDeleted: () => void;
  busy: boolean;
};
export function LibraryActions({
  sheet,
  locked,
  anchor,
  setSheet,
  collections,
  sort,
  setSort,
  playlistId,
  playlistName,
  setPlaylistName,
  playlistForm,
  onEdit,
  onDelete,
  onPlaylistDeleted,
  busy,
}: Props) {
  return (
    <AppDialog
      anchor={
        ["actions", "sort", "playlistTrack", "playlistTracks"].includes(
          sheet.type,
        )
          ? anchor
          : undefined
      }
      title={
        sheet.type === "sort"
          ? "Сортировка"
          : sheet.type === "actions"
            ? "Действия с треком"
            : sheet.type === "playlistTrack" || sheet.type === "playlistTracks"
              ? "Добавить в плейлист"
              : sheet.type === "playlistForm"
                ? sheet.id
                  ? "Название плейлиста"
                  : "Новый плейлист"
                : sheet.type === "deletePlaylist"
                  ? "Удалить плейлист?"
                  : "Удалить музыку?"
      }
      onClose={() => {
        if (!busy) setSheet(null);
      }}
    >
      <fieldset
        disabled={locked || busy}
        style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
      >
        {sheet.type === "sort" && (
          <div className={s.sheetOptions}>
            {(Object.keys(sorts) as (keyof typeof sorts)[]).map((key) => (
              <button
                key={key}
                aria-pressed={sort === key}
                onClick={() => {
                  setSort(key);
                  setSheet(null);
                }}
              >
                {sorts[key]}
                {sort === key && <AppIcon name="check" />}
              </button>
            ))}
          </div>
        )}
        {sheet.type === "actions" && (
          <>
            <div className={s.sheetTrack}>
              <span className={s.cover}>
                <TrackCover track={sheet.track} />
              </span>
              <span className={s.trackText}>
                <strong>{sheet.track.title}</strong>
                <small>
                  {sheet.track.artist || "Неизвестный исполнитель"} ·{" "}
                  {formatTime(sheet.track.duration)}
                </small>
              </span>
            </div>
            <div className={s.sheetOptions}>
              <button
                onClick={() => collections.toggleFavorite(sheet.track.id)}
              >
                <AppIcon name="heart" />
                {collections.favorites.includes(sheet.track.id)
                  ? "Убрать из избранного"
                  : "В избранное"}
              </button>
              <button
                onClick={() =>
                  setSheet({ type: "playlistTrack", track: sheet.track })
                }
              >
                <AppIcon name="plus" />В плейлист
              </button>
              {playlistId && (
                <button
                  onClick={async () => {
                    await collections.togglePlaylistTrack(
                      playlistId!,
                      sheet.track.id,
                    );
                    setSheet(null);
                  }}
                >
                  Убрать из этого плейлиста
                </button>
              )}
              <button
                onClick={() => {
                  onEdit(sheet.track);
                  setSheet(null);
                }}
              >
                Редактировать информацию
              </button>
              <button
                className={s.danger}
                onClick={() =>
                  setSheet({ type: "delete", ids: [sheet.track.id] })
                }
              >
                Удалить из медиатеки
              </button>
            </div>
          </>
        )}
        {sheet.type === "playlistTrack" && (
          <div className={s.sheetOptions}>
            {collections.playlists.map((p) => (
              <button
                key={p.id}
                aria-pressed={p.trackIds.includes(sheet.track.id)}
                onClick={() =>
                  collections.togglePlaylistTrack(p.id, sheet.track.id)
                }
              >
                {p.name}
                {p.trackIds.includes(sheet.track.id) && (
                  <AppIcon name="check" />
                )}
              </button>
            ))}
            {collections.playlists.length === 0 && (
              <p>Создайте первый плейлист для этого трека.</p>
            )}
            <button onClick={() => playlistForm(undefined, sheet.track.id)}>
              <AppIcon name="plus" />
              Новый плейлист
            </button>
          </div>
        )}
        {sheet.type === "playlistTracks" && (
          <div className={s.sheetOptions}>
            <p>
              Выбрано треков: {sheet.ids.length}. Уже добавленные треки не
              дублируются.
            </p>
            {collections.playlists.map((p) => (
              <button
                key={p.id}
                onClick={async () => {
                  if (await collections.addToPlaylist(p.id, sheet.ids))
                    setSheet(null);
                }}
              >
                <AppIcon name="playlist" />
                {p.name}
              </button>
            ))}
            <button
              onClick={() => playlistForm(undefined, undefined, sheet.ids)}
            >
              <AppIcon name="plus" />
              Новый плейлист
            </button>
          </div>
        )}
        {sheet.type === "playlistForm" && (
          <form
            className={s.playlistForm}
            onSubmit={async (event) => {
              event.preventDefault();
              if (!playlistName.trim()) return;
              const saved = sheet.id
                ? await collections.renamePlaylist(sheet.id, playlistName)
                : await collections.createPlaylist(
                    playlistName,
                    sheet.trackIds || sheet.trackId,
                  );
              if (saved) setSheet(null);
            }}
          >
            <label htmlFor="playlist-name">Название</label>
            <input
              id="playlist-name"
              autoFocus
              maxLength={80}
              required
              value={playlistName}
              onChange={(event) => setPlaylistName(event.target.value)}
              placeholder="Например, для прогулок"
            />
            <button className={s.primaryButton} disabled={!playlistName.trim()}>
              Сохранить
            </button>
          </form>
        )}
        {sheet.type === "delete" && (
          <div className={s.confirm}>
            <p>
              Треков: {sheet.ids.length}. Они будут удалены из библиотеки
              приложения, избранного и плейлистов.
            </p>
            <button
              className={s.dangerButton}
              disabled={busy}
              onClick={() => void onDelete(sheet.ids)}
            >
              {busy ? "Удаляем…" : "Удалить треки"}
            </button>
            <button
              className={s.textButton}
              disabled={busy}
              onClick={() => setSheet(null)}
            >
              Отмена
            </button>
          </div>
        )}
        {sheet.type === "deletePlaylist" && (
          <div className={s.confirm}>
            <p>Треки останутся в медиатеке.</p>
            <button
              className={s.dangerButton}
              onClick={async () => {
                if (await collections.deletePlaylist(sheet.id)) {
                  setSheet(null);
                  onPlaylistDeleted();
                }
              }}
            >
              Удалить плейлист
            </button>
            <button className={s.textButton} onClick={() => setSheet(null)}>
              Отмена
            </button>
          </div>
        )}
        {collections.error && (
          <p className={s.error} role="alert">
            {collections.error}
          </p>
        )}
      </fieldset>
    </AppDialog>
  );
}
