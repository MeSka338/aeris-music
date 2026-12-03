import { useState } from "react";
import type { Track } from "@/entities/track/model/types";
import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { useAudioState } from "@/shared/hooks/useAudioState";
import { ErrorMessage } from "@/shared/ui/ErrorMessage";
import { EditTrackModal } from "@/features/edit-track";
import { AddMusicModal } from "@/features/music-import";
import { useMusicLibrary } from "../model/useMusicLibrary";
import { useTrackSelection } from "../model/useTrackSelection";
import { useLibraryPlayback } from "../model/useLibraryPlayback";
import { filterTracks } from "../lib/filterTracks";
import { LibraryToolbar } from "./LibraryToolbar";
import { LibraryTrackList } from "./LibraryTrackList";
import { LibraryEmptyState } from "./LibraryEmptyState";
import { LibrarySearchEmpty } from "./LibrarySearchEmpty";
import { LibrarySkeleton } from "./LibrarySkeleton";
import s from "./MusicLibrary.module.scss";

export function MusicLibrary() {
  const library = useMusicLibrary();
  const audioState = useAudioState();
  const [searchQuery, setSearchQuery] = useState("");
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const filteredTracks = filterTracks(library.tracks, searchQuery);
  const selection = useTrackSelection(filteredTracks.map((track) => track.id));
  const play = useLibraryPlayback(library.tracks);
  const remove = async (ids: Iterable<string>) =>
    selection.removeIds(await library.removeTracks(ids));
  const changeSearch = (value: string) => {
    setSearchQuery(value);
    selection.resetAnchor();
  };
  return (
    <section id="library" className={s.root}>
      <LibraryToolbar
        searchQuery={searchQuery}
        selectedCount={selection.selectedIds.size}
        isSelectionMode={selection.isSelectionMode}
        onSearchChange={changeSearch}
        onAdd={() => setIsImportOpen(true)}
        onDeleteSelected={() => void remove(selection.selectedIds)}
        onToggleSelection={selection.toggleMode}
      />
      <ErrorMessage message={library.error} />
      {library.isLoading ? (
        <LibrarySkeleton />
      ) : library.tracks.length === 0 ? (
        <LibraryEmptyState onAdd={() => setIsImportOpen(true)} />
      ) : filteredTracks.length === 0 ? (
        <LibrarySearchEmpty
          query={searchQuery}
          onClear={() => changeSearch("")}
        />
      ) : (
        <LibraryTrackList
          tracks={filteredTracks}
          currentTrackId={audioEngine.getCurrentTrack()?.id}
          isPlaying={audioState.isPlaying}
          selectedIds={selection.selectedIds}
          isSelectionMode={selection.isSelectionMode}
          onPlay={(track) => void play(track)}
          onEdit={setEditingTrack}
          onDelete={(id) => void remove([id])}
          onSelect={selection.toggle}
        />
      )}
      {isImportOpen && (
        <AddMusicModal
          onClose={() => setIsImportOpen(false)}
          onImported={library.addTracks}
        />
      )}
      {editingTrack && (
        <EditTrackModal
          key={editingTrack.id}
          track={editingTrack}
          onClose={() => setEditingTrack(null)}
          onUpdated={(track) => {
            library.updateTrack(track);
            setEditingTrack(null);
          }}
        />
      )}
    </section>
  );
}
