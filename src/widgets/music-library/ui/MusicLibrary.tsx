import { useCallback, useEffect, useState } from "react";
import {
  deleteTrack,
  getTrackUrl,
  getTracks,
} from "@/entities/track/api/library";

import type { Track } from "@/entities/track/model/types";
import type { AudioTrack } from "@/shared/lib/audio/types";
import type { AudioState } from "@/shared/lib/audio/AudioEngine";

import { audioEngine } from "@/shared/lib/audio/audioEngineInstance";
import { formatTime } from "@/shared/utils/formatTime";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";
import { TextField } from "@/shared/ui/TextField";
import { TrackListItem } from "@/shared/ui/TrackListItem";
import { TrackListHeader } from "@/shared/ui/TrackListHeader";
import { EditTrackModal } from "@/features/edit-track";
import { AddMusicModal } from "@/features/music-import";

import s from "./MusicLibrary.module.scss";

export function MusicLibrary() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [audioState, setAudioState] = useState<AudioState>(() =>
    audioEngine.getState(),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchLoading, setIsSearchLoading] = useState(false);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [isAddMusicModalOpen, setIsAddMusicModalOpen] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);

  useEffect(() => audioEngine.subscribe(setAudioState), []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setIsSearchLoading(false);
      return;
    }

    setIsSearchLoading(true);
    const timeout = window.setTimeout(() => setIsSearchLoading(false), 350);
    return () => window.clearTimeout(timeout);
  }, [searchQuery]);

  useEffect(() => {
    let active = true;

    getTracks()
      .then((data) => {
        if (active) setTracks(data);
      })
      .catch((err) => {
        if (active) setError(String(err));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleImported = useCallback((importedTracks: Track[]) => {
    setTracks((previous) => [...importedTracks, ...previous]);
  }, []);

  const handleCloseAddMusicModal = useCallback(() => {
    setIsAddMusicModalOpen(false);
  }, []);

  const handlePlay = async (track: Track) => {
    try {
      const queue: AudioTrack[] = await Promise.all(
        tracks.map(async (item) => ({
          ...item,
          src: await getTrackUrl(item),
        })),
      );

      audioEngine.setQueue(queue, track.id);

      await audioEngine.playTrack(track.id);
    } catch (error) {
      console.error(error);
    }
  };

  const handleTrackAction = async (track: Track) => {
    if (audioEngine.getCurrentTrack()?.id === track.id) {
      if (audioState.isPlaying) {
        audioEngine.pause();
      } else {
        try {
          await audioEngine.play();
        } catch (error) {
          console.error(error);
        }
      }

      return;
    }

    await handlePlay(track);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteTrack(id);

      audioEngine.removeFromQueue(id);

      setTracks((previous) => previous.filter((track) => track.id !== id));
      setSelectedTrackIds((previous) => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    } catch (error) {
      setError(String(error));
    }
  };

  const handleDeleteSelected = async () => {
    const deletedIds: string[] = [];

    for (const id of selectedTrackIds) {
      try {
        await deleteTrack(id);
        audioEngine.removeFromQueue(id);
        deletedIds.push(id);
      } catch (deleteError) {
        setError(String(deleteError));
      }
    }

    setTracks((previous) =>
      previous.filter((track) => !deletedIds.includes(track.id)),
    );
    setSelectedTrackIds((previous) => {
      const remaining = new Set(previous);
      deletedIds.forEach((id) => remaining.delete(id));
      return remaining;
    });
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredTracks = tracks.filter((track) => {
    return (
      track.title.toLowerCase().includes(normalizedQuery) ||
      track.artist?.toLowerCase().includes(normalizedQuery) ||
      track.album?.toLowerCase().includes(normalizedQuery)
    );
  });

  const toggleTrackSelection = (id: string, shiftKey: boolean) => {
    const anchorIndex = filteredTracks.findIndex((track) => track.id === selectionAnchorId);
    const targetIndex = filteredTracks.findIndex((track) => track.id === id);

    if (shiftKey && anchorIndex !== -1 && targetIndex !== -1) {
      const range = filteredTracks.slice(
        Math.min(anchorIndex, targetIndex),
        Math.max(anchorIndex, targetIndex) + 1,
      );
      setSelectedTrackIds((previous) =>
        new Set([...previous, ...range.map((track) => track.id)]),
      );
      return;
    }

    setSelectionAnchorId(id);
    setSelectedTrackIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section id="library" className={s.root}>
      <div className={s.toolbar}>
        <TextField
          rootClassName={s.searchField}
          type="search"
          icon="search"
          aria-label="Поиск по трекам, исполнителям и альбомам"
          placeholder="Поиск по трекам, исполнителям, альбомам"
          value={searchQuery}
          onChange={(event) => {
            setSearchQuery(event.target.value);
            setSelectionAnchorId(null);
          }}
        />
        <Button
          className={s.addButton}
          variant="primary"
          icon="plus"
          onClick={() => setIsAddMusicModalOpen(true)}
        >
          Добавить музыку
        </Button>
        {selectedTrackIds.size > 0 && (
          <Button error onClick={handleDeleteSelected}>
            Удалить выбранные ({selectedTrackIds.size})
          </Button>
        )}
        <Button
          onClick={() => {
            setIsSelectionMode((enabled) => !enabled);
            setSelectedTrackIds(new Set());
            setSelectionAnchorId(null);
          }}
          aria-pressed={isSelectionMode}
        >
          {isSelectionMode ? "Отмена" : "Выбрать"}
        </Button>
      </div>

      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}

      {isLoading ? (
        <p>Loading library...</p>
      ) : tracks.length === 0 ? (
        <div className={s.emptyState}>
          <Icon name="music" className={s.emptyIcon} />
          <h2>Ваша музыка начинается здесь</h2>
          <p>
            Перетащите аудиофайлы в окно приложения
            <br />
            или выберите файлы на устройстве.
          </p>
          <Button
            className={s.emptyAddButton}
            variant="primary"
            icon="plus"
            onClick={() => setIsAddMusicModalOpen(true)}
          >
            Добавить музыку
          </Button>
          <span className={s.supportedFormats}>
            MP3 · WAV · FLAC · M4A · OGG
          </span>
        </div>
      ) : isSearchLoading ? (
        <div
          className={s.searchLoading}
          aria-label="Загружаем результаты поиска"
        >
          <h2>Библиотека</h2>
          <p>Загружаем вашу коллекцию...</p>
          <div className={s.skeletonList} aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div className={s.skeletonRow} key={index}>
                <span className={s.skeletonCover} />
                <span className={s.skeletonTrack}>
                  <i />
                  <i />
                </span>
                <span className={s.skeletonAlbum} />
              </div>
            ))}
          </div>
        </div>
      ) : filteredTracks.length === 0 && normalizedQuery ? (
        <div className={s.searchEmpty}>
          <h2 className={s.searchTitle}>Результаты поиска</h2>
          <div className={s.searchEmptyContent}>
            <Icon name="music" className={s.searchEmptyIcon} />
            <h3>Ничего не найдено</h3>
            <p>
              По запросу «{searchQuery.trim()}» ничего не найдено.
              <br />
              Попробуйте название трека, исполнителя или альбома.
            </p>
            <Button onClick={() => setSearchQuery("")}>Очистить поиск</Button>
          </div>
        </div>
      ) : filteredTracks.length === 0 ? (
        <p>No tracks found.</p>
      ) : (
        <>
          <ul className={s.trackList}>
            <TrackListHeader />
            {filteredTracks.map((track, index) => (
              <TrackListItem
                key={track.id}
                track={track}
                duration={formatTime(track.duration)}
                onPlay={() => handleTrackAction(track)}
                index={index}
                isActive={audioEngine.getCurrentTrack()?.id === track.id}
                isPlaying={audioState.isPlaying}
                onDelete={() => handleDelete(track.id)}
                onEdit={() => setEditingTrack(track)}
                isSelected={selectedTrackIds.has(track.id)}
                onSelectionChange={(shiftKey) => toggleTrackSelection(track.id, shiftKey)}
                isSelectionMode={isSelectionMode}
              />
            ))}
          </ul>
        </>
      )}

      {isAddMusicModalOpen && (
        <AddMusicModal
          onClose={handleCloseAddMusicModal}
          onImported={handleImported}
        />
      )}

      {editingTrack && (
        <EditTrackModal
          key={editingTrack.id}
          track={editingTrack}
          onClose={() => setEditingTrack(null)}
          onUpdated={(updatedTrack) => {
            setTracks((previous) =>
              previous.map((track) =>
                track.id === updatedTrack.id ? updatedTrack : track,
              ),
            );

            audioEngine.updateTrackTitle(updatedTrack.id, updatedTrack.title);

            setEditingTrack(null);
          }}
        />
      )}
    </section>
  );
}
