import { type Track, TrackCover } from "@/entities/track";
import { useMusicPageModel } from "../../model/useMusicPageModel";
import { AddMusicModal } from "@/features/music-import";
import { EditTrackModal } from "@/features/edit-track";
import { AppIcon } from "@/shared/ui/AppIcon";
import { Alert } from "@/shared/ui/Alert";
import { EmptyState } from "@/shared/ui/EmptyState";
import { LibraryActions } from "../LibraryActions";
import { AppPlayer } from "../AppPlayer";
import { SyncButton } from "@/widgets/library-sync";
import { MusicDownloader } from "@/widgets/music-downloader";
import { DesktopNavigation } from "../DesktopNavigation";
import { categories } from "../../model/navigation";
import { formatTime } from "@/shared/lib/format";
import s from "./MusicPage.module.scss";

export function MusicPage() {
  const {
    library,
    syncSession,
    collections,
    audio,
    page,
    pages,
    view,
    query,
    setQuery,
    searchOpen,
    setSearchOpen,
    sheet,
    setSheet,
    playlistName,
    setPlaylistName,
    importOpen,
    setImportOpen,
    editing,
    setEditing,
    error,
    setError,
    busy,
    content,
    searchInput,
    actionAnchor,
    setActionAnchor,
    rememberScroll,
    acceptTrackUpdate,
    navigate,
    openCategory,
    currentId,
    tracks,
    selection,
    selected,
    selectionMode,
    allSelected,
    grouped,
    groups,
    filteredGroups,
    title,
    play,
    playlistForm,
    remove,
    categoryCounts,
    openPlayerActions,
  } = useMusicPageModel();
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
        pages={pages}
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
          onClick={() => navigate("library")}
          aria-label="aeris music — Медиатека"
        >
          <img src="/aeris-logo.svg" alt="" />
          aeris music
        </button>
        {page === "library" && (
          <button
            className={s.iconButton}
            data-mobile-search
            aria-label={searchOpen ? "Закрыть поиск" : "Поиск"}
            aria-expanded={searchOpen}
            onClick={() => {
              setSearchOpen(!searchOpen);
              setQuery("");
            }}
          >
            <AppIcon name={searchOpen ? "close" : "search"} />
          </button>
        )}
      </header>
      <div
        hidden={page !== "library"}
        className={`${s.search} ${!searchOpen ? s.searchCollapsed : ""}`}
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
        onScroll={(event) => rememberScroll(event.currentTarget.scrollTop)}
      >
        {syncSession.locked && (
          <Alert variant="info" className={s.syncNotice}>
            Коллекция синхронизируется. Прослушивание доступно; изменения можно
            будет внести после завершения сеанса.
          </Alert>
        )}
        {(error || library.error || collections.error) && (
          <Alert
            className={s.error}
            onDismiss={error ? () => setError(null) : undefined}
          >
            {error || library.error || collections.error}
          </Alert>
        )}
        <div hidden={page !== "library"}>
          <section className={s.intro}>
            {view.category === "all" ? (
              <span className={s.eyebrow}>ВАША МУЗЫКА. ВАШ МОМЕНТ.</span>
            ) : (
              page === "library" && (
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
              {view.category === "all"
                ? "Всё, что любите слушать, — рядом."
                : `${grouped ? groups.length : tracks.length} ${grouped ? "в коллекции" : "треков"}`}
            </p>
          </section>
          {page === "library" && view.category === "all" && (
            <>
              <div className={s.shortcuts}>
                {categories.map((c) => (
                  <button key={c.id} onClick={() => openCategory(c.id)}>
                    <AppIcon name={c.icon} />
                    <span>{c.label}</span>
                    <small>{categoryCounts[c.id]}</small>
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
              {page === "library" && view.category === "all"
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
              <EmptyState
                className={s.empty}
                icon={view.category === "playlists" ? "playlist" : "album"}
                title={
                  query ? "Ничего не найдено" : "Здесь будут ваши коллекции"
                }
                description={
                  query
                    ? "Попробуйте другое название."
                    : view.category === "playlists"
                      ? "Создайте плейлист и добавляйте треки через меню ⋯."
                      : "Добавьте музыку с информацией об альбоме и исполнителе."
                }
                action={
                  !query &&
                  view.category === "playlists" && (
                    <button
                      className={s.primaryButton}
                      onClick={() => playlistForm()}
                    >
                      Создать плейлист
                    </button>
                  )
                }
              />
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
            <EmptyState
              className={s.empty}
              icon={view.category === "favorites" ? "heart" : "music"}
              title={
                query
                  ? "Ничего не найдено"
                  : view.category === "favorites"
                    ? "Любимое — в одном месте"
                    : view.category === "playlists"
                      ? "Добавьте первые треки"
                      : "Ваша музыка начинается здесь"
              }
              description={
                query
                  ? "Попробуйте другой запрос."
                  : view.category === "favorites"
                    ? "Нажмите на сердце рядом с треком."
                    : view.category === "playlists"
                      ? "Откройте меню трека в медиатеке и выберите «В плейлист»."
                      : "Импортируйте аудиофайлы с устройства."
              }
              action={
                query ? (
                  <button className={s.textButton} onClick={() => setQuery("")}>
                    Сбросить поиск
                  </button>
                ) : (
                  <button
                    className={s.textButton}
                    onClick={() =>
                      view.category === "all" && page === "library"
                        ? setImportOpen(true)
                        : navigate("library")
                    }
                  >
                    {view.category === "all" && page === "library"
                      ? "Добавить музыку"
                      : "Открыть медиатеку"}
                  </button>
                )
              }
            />
          )}
        </div>
        {pages.some((item) => item.id === "downloads") && (
          <div className={s.downloads} hidden={page !== "downloads"}>
            <MusicDownloader
              isActive={page === "downloads"}
              libraryLocked={syncSession.locked}
              onLibraryChange={library.reload}
            />
          </div>
        )}
      </main>
      <footer className={s.dock}>
        <AppPlayer
          favorites={collections.favorites}
          onFavorite={collections.toggleFavorite}
          onActions={openPlayerActions}
          onError={setError}
        />
        {pages.length > 1 && (
          <nav className={s.navigation} aria-label="Главная навигация">
            {pages.map((item) => (
              <button
                key={item.id}
                aria-current={page === item.id ? "page" : undefined}
                onClick={() => navigate(item.id)}
              >
                <AppIcon name={item.icon} />
                {item.label}
              </button>
            ))}
          </nav>
        )}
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
          onUpdated={acceptTrackUpdate}
        />
      )}
      {sheet && (
        <LibraryActions
          sheet={sheet}
          locked={syncSession.locked}
          anchor={actionAnchor}
          setSheet={setSheet}
          collections={collections}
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
