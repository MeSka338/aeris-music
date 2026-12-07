import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Track } from "@/entities/track/model/types";
import { getTrackUrl } from "@/entities/track/api/library";
import { TrackCover } from "@/entities/track/ui/TrackCover";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { useAudioState } from "@/shared/hooks/useAudioState";
import { filterTracks } from "@/widgets/music-library/lib/filterTracks";
import { useMusicLibrary } from "@/widgets/music-library/model/useMusicLibrary";
import { MusicDownloader } from "@/widgets/music-downloader";
import { AddMusicModal } from "@/features/music-import";
import { EditTrackModal } from "@/features/edit-track";
import { AppIcon } from "@/shared/ui/AppIcon";
import { LibraryActions, sorts, type Sheet } from "./LibraryActions";
import { AppPlayer } from "./AppPlayer";
import { SyncButton } from "@/features/library-sync/ui/SyncButton";
import { useSyncSession } from "@/features/library-sync/model/SyncContext";
import { useCollections } from "./useCollections";
import { DesktopNavigation } from "./DesktopNavigation";
import {
  categories,
  pages,
  type Page,
  type Category,
  type View,
} from "./navigation";
import { formatTime } from "@/shared/utils/formatTime";
import { useTrackSelection } from "@/widgets/music-library/model/useTrackSelection";
import s from "./MusicApp.module.scss";

export function MusicApp() {
  const library = useMusicLibrary();
  const { session: syncSession } = useSyncSession();
  const collections = useCollections();
  const audio = useAudioState();
  const [page, setPage] = useState<Page>("home");
  const [view, setView] = useState<View>({ category: "all" });
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = useState<keyof typeof sorts>("added");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [playlistName, setPlaylistName] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Track | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const playingRequest = useRef(false);
  const content = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [actionAnchor, setActionAnchor] = useState<HTMLElement | null>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const positionKey = `${page}:${view.category}:${view.group || ""}`;
  useLayoutEffect(() => {
    const element = content.current;
    if (!element) return;
    element.scrollTop = scrollPositions.current.get(positionKey) || 0;
  }, [positionKey]);
  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        document.querySelector('dialog[open], [role="dialog"]')
      )
        return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (page === "downloads") navigate("library");
        setSearchOpen(true);
        searchInput.current?.focus();
      }
      if (
        event.code !== "Space" ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      const target = event.target as HTMLElement;
      if (
        target.closest(
          'input, textarea, select, button, a, [contenteditable="true"]',
        )
      )
        return;
      if (!audioEngine.getCurrentTrack()) return;
      event.preventDefault();
      if (audioEngine.getState().isPlaying) audioEngine.pause();
      else
        void audioEngine
          .play()
          .catch(() =>
            setError(
              "Не удалось воспроизвести трек. Проверьте доступность файла.",
            ),
          );
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
  const navigate = (next: Page) => {
    if (page === "downloads" && next !== "downloads") void library.reload();
    setPage(next);
    setQuery("");
    setSearchOpen(false);
    selection.reset();
    if (next === "home" || next === "library") setView({ category: "all" });
  };
  const openCategory = (category: Category, group?: string) => {
    setPage("library");
    setView({ category, group });
    setQuery("");
    selection.reset();
  };
  const playlist = collections.playlists.find((item) => item.id === view.group);
  const currentId = audioEngine.getCurrentTrack()?.id;
  let tracks = library.tracks;
  if (view.category === "favorites")
    tracks = tracks.filter((t) => collections.favorites.includes(t.id));
  if (view.category === "playlists" && view.group)
    tracks = (playlist?.trackIds || []).flatMap((id) =>
      library.tracks.filter((t) => t.id === id),
    );
  if (view.category === "albums" && view.group)
    tracks = tracks.filter((t) => (t.album || "Без альбома") === view.group);
  if (view.category === "artists" && view.group)
    tracks = tracks.filter(
      (t) => (t.artist || "Неизвестный исполнитель") === view.group,
    );
  tracks = filterTracks(tracks, query);
  if (sort !== "added")
    tracks = [...tracks].sort((a, b) =>
      (sort === "title" ? a.title : a.artist || "").localeCompare(
        sort === "title" ? b.title : b.artist || "",
        "ru",
      ),
    );
  const selection = useTrackSelection(tracks.map((track) => track.id));
  const selected = selection.selectedIds;
  const selectionMode = selection.isSelectionMode;
  const allSelected =
    tracks.length > 0 && tracks.every((track) => selected.has(track.id));
  const grouped =
    page === "library" &&
    !view.group &&
    ["playlists", "albums", "artists"].includes(view.category);
  const groups = useMemo(() => {
    if (!grouped) return [];
    if (view.category === "playlists") {
      const byId = new Map(library.tracks.map((track) => [track.id, track]));
      return collections.playlists.map((p) => ({
        id: p.id,
        name: p.name,
        tracks: p.trackIds.flatMap((id) => {
          const track = byId.get(id);
          return track ? [track] : [];
        }),
      }));
    }
    const byName = new Map<string, Track[]>();
    for (const track of library.tracks) {
      const name =
        view.category === "albums"
          ? track.album || "Без альбома"
          : track.artist || "Неизвестный исполнитель";
      const items = byName.get(name) || [];
      items.push(track);
      byName.set(name, items);
    }
    return [...byName.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "ru"))
      .map(([name, tracks]) => ({ id: name, name, tracks }));
  }, [grouped, view.category, library.tracks, collections.playlists]);
  const filteredGroups = groups.filter((g) =>
    g.name.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()),
  );
  const title =
    page === "home"
      ? "В вашем ритме"
      : view.group
        ? view.category === "playlists"
          ? playlist?.name || "Плейлист"
          : view.group
        : categories.find((c) => c.id === view.category)?.label || "Медиатека";
  const play = async (track: Track) => {
    if (playingRequest.current) return;
    playingRequest.current = true;
    setError(null);
    try {
      if (currentId === track.id) {
        if (audio.isPlaying) audioEngine.pause();
        else await audioEngine.play();
      } else {
        const playable = await Promise.all(
          tracks.map(async (t) => ({ ...t, src: await getTrackUrl(t) })),
        );
        audioEngine.setQueue(playable, track.id);
        await audioEngine.playTrack(track.id);
      }
    } catch {
      setError("Не удалось воспроизвести трек. Проверьте доступность файла.");
    } finally {
      playingRequest.current = false;
    }
  };
  const playlistForm = (id?: string, trackId?: string, trackIds?: string[]) => {
    setPlaylistName(collections.playlists.find((p) => p.id === id)?.name || "");
    setSheet({ type: "playlistForm", id, trackId, trackIds });
  };
  const remove = async (ids: string[]) => {
    setBusy(true);
    try {
      const removed = await library.removeTracks(ids);
      await collections.removeTracks(removed);
      selection.removeIds(removed);
      setSheet(null);
    } finally {
      setBusy(false);
    }
  };
  const row = (track: Track) => (
    <li
      key={track.id}
      className={`${s.trackRow} ${currentId === track.id ? s.currentTrack : ""}`}
    >
      <button
        className={s.trackMain}
        onClick={(event) =>
          selectionMode
            ? selection.toggle(track.id, event.shiftKey)
            : void play(track)
        }
        aria-label={
          selectionMode
            ? `${selected.has(track.id) ? "Снять выбор" : "Выбрать"}: ${track.title}`
            : `${currentId === track.id && audio.isPlaying ? "Пауза" : "Слушать"}: ${track.title}`
        }
        aria-pressed={selectionMode ? selected.has(track.id) : undefined}
      >
        {selectionMode ? (
          <span
            className={`${s.selectionBox} ${selected.has(track.id) ? s.checked : ""}`}
          >
            {selected.has(track.id) && <AppIcon name="check" />}
          </span>
        ) : (
          <span className={s.cover}>
            <TrackCover track={track} />
            {currentId === track.id && (
              <span className={s.playingBadge}>
                <AppIcon name={audio.isPlaying ? "pause" : "play"} />
              </span>
            )}
          </span>
        )}
        <span className={s.trackText}>
          <strong>{track.title}</strong>
          <small>{track.artist || "Неизвестный исполнитель"}</small>
        </span>
      </button>
      <button
        className={s.desktopAlbum}
        title={track.album || "Без альбома"}
        onClick={() => openCategory("albums", track.album || "Без альбома")}
      >
        {track.album || "Без альбома"}
      </button>
      <span className={s.desktopDuration}>{formatTime(track.duration)}</span>
      {!selectionMode && (
        <>
          <button
            disabled={syncSession.locked}
            className={s.favoriteButton}
            aria-label={`Избранное: ${track.title}`}
            aria-pressed={collections.favorites.includes(track.id)}
            onClick={() => collections.toggleFavorite(track.id)}
          >
            <AppIcon name="heart" />
          </button>
          <button
            className={s.iconButton}
            aria-label={`Действия: ${track.title}`}
            onClick={(event) => {
              setActionAnchor(event.currentTarget);
              setSheet({ type: "actions", track });
            }}
          >
            <AppIcon name="more" />
          </button>
        </>
      )}
    </li>
  );

  return (
    <div className={s.app}>
      <DesktopNavigation
        page={page}
        view={view}
        playlists={collections.playlists}
        onNavigate={navigate}
        onCategory={openCategory}
        onCreatePlaylist={() => playlistForm()}
      />
      <header className={s.header}>
        <span className={s.desktopContext}>
          {pages.find((item) => item.id === page)?.label}
          <small>Ваша музыка на этом устройстве</small>
        </span>
        <SyncButton />
        <button
          disabled={syncSession.locked}
          className={`${s.primaryButton} ${s.desktopAdd}`}
          onClick={() => setImportOpen(true)}
        >
          <AppIcon name="plus" />
          Добавить музыку
        </button>
        <button
          className={s.brand}
          onClick={() => navigate("home")}
          aria-label="aeris music — Главная"
        >
          <img src="/aeris-logo.svg" alt="" />
          aeris music
        </button>
        <button
          className={s.iconButton}
          data-mobile-search
          aria-label={searchOpen ? "Закрыть поиск" : "Поиск"}
          aria-expanded={searchOpen}
          onClick={() => {
            if (page === "downloads") navigate("library");
            setSearchOpen(!searchOpen);
            setQuery("");
          }}
        >
          <AppIcon name={searchOpen ? "close" : "search"} />
        </button>
      </header>
      <div
        className={`${s.search} ${!searchOpen ? s.searchCollapsed : ""}`}
        hidden={page === "downloads"}
      >
        <AppIcon name="search" />
        <input
          ref={searchInput}
          type="search"
          placeholder={
            grouped ? "Найти в коллекции" : "Треки, исполнители, альбомы"
          }
          aria-label="Поиск по музыке"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            selection.resetAnchor();
          }}
        />
        {query && (
          <button
            className={s.iconButton}
            aria-label="Сбросить поиск"
            onClick={() => setQuery("")}
          >
            <AppIcon name="close" />
          </button>
        )}
        <kbd className={s.searchShortcut}>⌘ / Ctrl K</kbd>
      </div>
      <main
        ref={content}
        className={s.content}
        onScroll={(event) =>
          scrollPositions.current.set(
            positionKey,
            event.currentTarget.scrollTop,
          )
        }
      >
        {syncSession.locked && (
          <div className={s.syncNotice} role="status">
            Коллекция синхронизируется. Прослушивание доступно; изменения можно
            будет внести после завершения сеанса.
          </div>
        )}
        {(error || library.error || collections.error) && (
          <div className={s.error} role="alert">
            {error || library.error || collections.error}
            {error && (
              <button onClick={() => setError(null)} aria-label="Скрыть ошибку">
                <AppIcon name="close" />
              </button>
            )}
          </div>
        )}
        <div hidden={page === "downloads"}>
          <section className={s.intro}>
            {page === "home" ? (
              <span className={s.eyebrow}>ВАША МУЗЫКА. ВАШ МОМЕНТ.</span>
            ) : (
              page === "library" &&
              view.category !== "all" && (
                <button
                  className={s.back}
                  onClick={() =>
                    openCategory(view.group ? view.category : "all")
                  }
                >
                  <AppIcon name="back" />
                  {view.group
                    ? categories.find((c) => c.id === view.category)?.label
                    : "Медиатека"}
                </button>
              )
            )}
            <h1>
              {title}
              <span className={s.titleDot}>.</span>
            </h1>
            <p>
              {page === "home"
                ? "Всё, что любите слушать, — рядом."
                : `${grouped ? groups.length : tracks.length} ${grouped ? "в коллекции" : "треков"}`}
            </p>
          </section>
          {(page === "home" ||
            (page === "library" && view.category === "all")) && (
            <>
              <div className={s.shortcuts}>
                {categories.map((c) => (
                  <button key={c.id} onClick={() => openCategory(c.id)}>
                    <AppIcon name={c.icon} />
                    <span>{c.label}</span>
                    <small>
                      {c.id === "favorites"
                        ? library.tracks.filter((t) =>
                            collections.favorites.includes(t.id),
                          ).length
                        : c.id === "playlists"
                          ? collections.playlists.length
                          : new Set(
                              library.tracks.map((t) =>
                                c.id === "albums"
                                  ? t.album || "Без альбома"
                                  : t.artist || "Неизвестный исполнитель",
                              ),
                            ).size}
                    </small>
                  </button>
                ))}
              </div>
              <div className={s.addActions}>
                <button
                  className={s.primaryButton}
                  disabled={syncSession.locked}
                  onClick={() => setImportOpen(true)}
                >
                  <AppIcon name="plus" />
                  Добавить музыку
                </button>
                <button
                  className={s.secondaryButton}
                  onClick={() => navigate("downloads")}
                  aria-label="Скачать музыку"
                >
                  <AppIcon name="download" />
                </button>
              </div>
            </>
          )}
          {query && (
            <div className={s.searchSummary}>
              Результаты для «{query}» ·{" "}
              {grouped ? filteredGroups.length : tracks.length}
              <button className={s.textButton} onClick={() => setQuery("")}>
                Сбросить
              </button>
            </div>
          )}
          <div className={s.listHeader}>
            <h2>
              {page === "home" ||
              (page === "library" && view.category === "all")
                ? "Треки"
                : grouped
                  ? "Коллекция"
                  : "Треки"}
              <span>{grouped ? filteredGroups.length : tracks.length}</span>
            </h2>
            <div>
              {grouped && view.category === "playlists" ? (
                <button className={s.textButton} onClick={() => playlistForm()}>
                  <AppIcon name="plus" />
                  Создать
                </button>
              ) : (
                !grouped && (
                  <>
                    <button
                      className={s.iconButton}
                      onClick={(event) => {
                        setActionAnchor(event.currentTarget);
                        setSheet({ type: "sort" });
                      }}
                      aria-label={`Сортировка: ${sorts[sort]}`}
                    >
                      <AppIcon name="sort" />
                    </button>
                    <button
                      className={s.textButton}
                      onClick={() => {
                        selection.toggleMode();
                      }}
                    >
                      {selectionMode ? "Отмена" : "Выбрать"}
                    </button>
                  </>
                )
              )}
            </div>
          </div>
          {page === "library" &&
            view.category === "playlists" &&
            view.group && (
              <div className={s.playlistTools}>
                <button onClick={() => playlistForm(view.group)}>
                  Переименовать
                </button>
                <button
                  onClick={() =>
                    setSheet({ type: "deletePlaylist", id: view.group! })
                  }
                >
                  Удалить плейлист
                </button>
              </div>
            )}
          {selectionMode && (
            <div className={s.selectionToolbar}>
              <button onClick={() => selection.toggleAll()}>
                {allSelected ? "Снять всё" : "Выбрать всё"}
              </button>
              <button
                disabled={!selected.size}
                onClick={(event) => {
                  setActionAnchor(event.currentTarget);
                  setSheet({ type: "playlistTracks", ids: [...selected] });
                }}
              >
                <AppIcon name="plus" />В плейлист ({selected.size})
              </button>
              <button
                disabled={!selected.size}
                onClick={() => setSheet({ type: "delete", ids: [...selected] })}
              >
                Удалить ({selected.size})
              </button>
            </div>
          )}
          {library.isLoading ? (
            <div className={s.empty} role="status">
              Загружаем вашу музыку…
            </div>
          ) : grouped ? (
            filteredGroups.length ? (
              <div className={s.groups}>
                {filteredGroups.map((g) => (
                  <button
                    key={g.id}
                    className={s.groupCard}
                    onClick={() => openCategory(view.category, g.id)}
                  >
                    <span className={s.groupArt} aria-hidden="true">
                      {g.tracks[0] ? (
                        <TrackCover track={g.tracks[0]} />
                      ) : (
                        <AppIcon name="playlist" />
                      )}
                    </span>
                    <strong>{g.name}</strong>
                    <small>{g.tracks.length} треков</small>
                  </button>
                ))}
              </div>
            ) : (
              <div className={s.empty}>
                <AppIcon
                  name={view.category === "playlists" ? "playlist" : "album"}
                />
                <h3>
                  {query ? "Ничего не найдено" : "Здесь будут ваши коллекции"}
                </h3>
                <p>
                  {query
                    ? "Попробуйте другое название."
                    : view.category === "playlists"
                      ? "Создайте плейлист и добавляйте треки через меню ⋯."
                      : "Добавьте музыку с информацией об альбоме и исполнителе."}
                </p>
                {!query && view.category === "playlists" && (
                  <button
                    className={s.primaryButton}
                    onClick={() => playlistForm()}
                  >
                    Создать плейлист
                  </button>
                )}
              </div>
            )
          ) : tracks.length ? (
            <>
              <div className={s.tableHeader} aria-hidden="true">
                <span>НАЗВАНИЕ / ИСПОЛНИТЕЛЬ</span>
                <span>АЛЬБОМ</span>
                <span>ВРЕМЯ</span>
              </div>
              <ul className={s.trackList}>{tracks.map(row)}</ul>
            </>
          ) : (
            <div className={s.empty}>
              <AppIcon
                name={view.category === "favorites" ? "heart" : "music"}
              />
              <h3>
                {query
                  ? "Ничего не найдено"
                  : view.category === "favorites"
                    ? "Любимое — в одном месте"
                    : view.category === "playlists"
                      ? "Добавьте первые треки"
                      : "Ваша музыка начинается здесь"}
              </h3>
              <p>
                {query
                  ? "Попробуйте другой запрос."
                  : view.category === "favorites"
                    ? "Нажмите на сердце рядом с треком."
                    : view.category === "playlists"
                      ? "Откройте меню трека в медиатеке и выберите «В плейлист»."
                      : "Импортируйте файлы или скачайте музыку по ссылке."}
              </p>
              {query ? (
                <button className={s.textButton} onClick={() => setQuery("")}>
                  Сбросить поиск
                </button>
              ) : (
                <button
                  className={s.textButton}
                  onClick={() =>
                    page === "home" ||
                    (view.category === "all" && page === "library")
                      ? setImportOpen(true)
                      : navigate("library")
                  }
                >
                  {page === "home" ||
                  (view.category === "all" && page === "library")
                    ? "Добавить музыку"
                    : "Открыть медиатеку"}
                </button>
              )}
            </div>
          )}
        </div>
        <div className={s.downloads} hidden={page !== "downloads"}>
          <MusicDownloader
            libraryLocked={syncSession.locked}
            isActive={page === "downloads"}
            onLibraryChange={library.reload}
          />
        </div>
      </main>
      <footer className={s.dock}>
        <AppPlayer
          favorites={collections.favorites}
          onFavorite={collections.toggleFavorite}
          onActions={(id, anchor) => {
            setActionAnchor(anchor || null);
            const track =
              library.tracks.find((t) => t.id === id) ||
              audioEngine.getCurrentTrack();
            if (track) setSheet({ type: "actions", track });
          }}
          onError={setError}
        />
        <nav className={s.navigation} aria-label="Главная навигация">
          {pages.map((p) => (
            <button
              key={p.id}
              aria-current={page === p.id ? "page" : undefined}
              onClick={() => navigate(p.id)}
            >
              <AppIcon name={p.icon} />
              <span>{p.label}</span>
            </button>
          ))}
        </nav>
      </footer>
      {importOpen && (
        <AddMusicModal
          onClose={() => setImportOpen(false)}
          onImported={library.addTracks}
        />
      )}
      {editing && (
        <EditTrackModal
          key={editing.id}
          track={editing}
          onClose={() => setEditing(null)}
          onUpdated={(track) => {
            library.updateTrack(track);
            setEditing(null);
          }}
        />
      )}
      {sheet && (
        <LibraryActions
          sheet={sheet}
          locked={syncSession.locked}
          anchor={actionAnchor}
          setSheet={setSheet}
          collections={collections}
          sort={sort}
          setSort={setSort}
          playlistId={
            page === "library" && view.category === "playlists"
              ? view.group
              : undefined
          }
          playlistName={playlistName}
          setPlaylistName={setPlaylistName}
          playlistForm={playlistForm}
          onEdit={setEditing}
          onDelete={remove}
          onPlaylistDeleted={() => openCategory("playlists")}
          busy={busy}
        />
      )}
    </div>
  );
}
