import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type Track,
  getTrackUrl,
  audioEngine,
  useAudioState,
  useMusicLibrary,
} from "@/entities/track";
import { useSyncSession } from "@/entities/sync-session";
import { useTrackSelection } from "@/features/select-tracks";
import { useCollections } from "./useCollections";
import type { Sheet } from "./types";
import { getPages, type Page, type Category, type View } from "./navigation";
import {
  selectVisibleTracks,
  selectGroups,
  filterGroups,
  getViewTitle,
  isGroupedView,
  countCategory,
} from "./librarySelectors";

export function useMusicPageModel() {
  const pages = getPages();
  const library = useMusicLibrary();
  const { session: syncSession } = useSyncSession();
  const collections = useCollections();
  const audio = useAudioState();
  const [page, setPage] = useState<Page>("library");
  const [view, setView] = useState<View>({ category: "all" });
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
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
        if (page !== "library") navigate("library");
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
    if (!pages.some((item) => item.id === next)) return;
    setPage(next);
    setQuery("");
    setSearchOpen(false);
    selection.reset();
    setView({ category: "all" });
  };
  const openCategory = (category: Category, group?: string) => {
    setPage("library");
    setView({ category, group });
    setQuery("");
    selection.reset();
  };
  const currentId = audioEngine.getCurrentTrack()?.id;
  const tracks = selectVisibleTracks(library.tracks, collections, view, query);
  const selection = useTrackSelection(tracks.map((track) => track.id));
  const selected = selection.selectedIds;
  const selectionMode = selection.isSelectionMode;
  const allSelected =
    tracks.length > 0 && tracks.every((track) => selected.has(track.id));
  const grouped = isGroupedView(page, view);
  const groups = useMemo(
    () =>
      selectGroups(
        library.tracks,
        collections.playlists,
        view.category,
        grouped,
      ),
    [grouped, view.category, library.tracks, collections.playlists],
  );
  const filteredGroups = filterGroups(groups, query);
  const title = getViewTitle(view, collections.playlists);
  const play = async (track: Track) => {
    if (playingRequest.current) return;
    playingRequest.current = true;
    setError(null);
    try {
      if (currentId === track.id) {
        if (audio.isPlaying) await audioEngine.pause();
        else await audioEngine.play();
      } else {
        const playable = audioEngine.usesNativeAudio
          ? tracks.map((track) => ({ ...track, src: "" }))
          : await Promise.all(
              tracks.map(async (track) => ({
                ...track,
                src: await getTrackUrl(track),
              })),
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
  const categoryCounts = useMemo(
    () =>
      countCategory(library.tracks, {
        favorites: collections.favorites,
        playlists: collections.playlists,
      }),
    [library.tracks, collections.favorites, collections.playlists],
  );
  const openPlayerActions = (id: string, anchor?: HTMLElement) => {
    setActionAnchor(anchor || null);
    const track =
      library.tracks.find((t) => t.id === id) || audioEngine.getCurrentTrack();
    if (track) setSheet({ type: "actions", track });
  };
  const rememberScroll = (top: number) => {
    scrollPositions.current.set(positionKey, top);
  };
  const acceptTrackUpdate = (track: Track) => {
    library.updateTrack(track);
    setEditing(null);
  };
  return {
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
  };
}
