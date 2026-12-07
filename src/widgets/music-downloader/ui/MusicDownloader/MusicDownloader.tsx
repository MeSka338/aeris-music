import { useDownloadSettings } from "../../model/useDownloadSettings";
import { useDownloadSession } from "../../model/useDownloadSession";
import { DownloadForm } from "../DownloadForm";
import { DownloadQueueModal } from "../DownloadQueueModal";
import s from "./MusicDownloader.module.scss";
export function MusicDownloader({
  isActive = true,
  onLibraryChange,
  libraryLocked = false,
}: {
  isActive?: boolean;
  libraryLocked?: boolean;
  onLibraryChange?: () => void | Promise<void>;
}) {
  const form = useDownloadSettings();
  const session = useDownloadSession(form.settings, onLibraryChange);
  return (
    <section className={s.root} hidden={!isActive}>
      <header className={s.pageHeader}>
        <span className={s.eyebrow}>МУЗЫКА</span>
        <h1>Скачать музыку</h1>
        <p>
          Добавьте аудио из YouTube или SoundCloud в свою коллекцию или
          сохраните на устройстве.
        </p>
      </header>
      <DownloadForm
        settings={form.settings}
        onChange={form.update}
        onChooseFolder={form.chooseFolder}
        disabled={Boolean(session.sessionId)}
        isDownloading={session.isDownloading}
        error={session.error || form.error}
        summary={session.summary}
        onOpenQueue={session.openQueue}
        onDownload={session.handleDownload}
      />
      {session.isQueueOpen && isActive && session.sessionId && (
        <DownloadQueueModal
          items={session.items}
          isDownloading={session.isDownloading}
          isSaving={session.isSaving}
          saveBlocked={libraryLocked && form.settings.destination !== "folder"}
          destination={form.settings.destination}
          error={session.error}
          onChange={session.updateItem}
          onRemove={session.handleRemove}
          onSave={() => void session.handleSave()}
          onClose={() => void session.handleCloseQueue()}
        />
      )}
    </section>
  );
}
