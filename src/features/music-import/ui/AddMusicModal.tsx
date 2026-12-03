import clsx from "clsx";
import type { Track } from "@/entities/track/model/types";
import { Modal } from "@/shared/ui/Modal";

import { useMusicImport } from "../model/useMusicImport";
import { ImportHeader } from "./ImportHeader";
import { ImportFilePicker } from "./ImportFilePicker";
import { ImportProgress } from "./ImportProgress";
import { ImportResult } from "./ImportResult";

import s from "./AddMusicModal.module.scss";

type AddMusicModalProps = {
  onClose: () => void;
  onImported: (tracks: Track[]) => void;
};

export function AddMusicModal({ onClose, onImported }: AddMusicModalProps) {
  const {
    phase,
    files,
    dialogError,
    startImport,
    handleChooseFiles,
    handleChooseOtherFiles,
    completedCount,
    addedCount,
    summary,
    issueFiles,
  } = useMusicImport(onImported);

  return (
    <Modal
      onClose={onClose}
      labelledBy="add-music-title"
      className={clsx(
        s.modal,
        phase !== "selecting" && s.processingModal,
        phase === "completed" && s.resultModal,
      )}
    >
      <ImportHeader
        phase={phase}
        addedCount={addedCount}
        summary={summary}
        onClose={onClose}
      />
      {phase === "selecting" && (
        <ImportFilePicker
          startImport={startImport}
          onChooseFiles={handleChooseFiles}
          dialogError={dialogError}
          onClose={onClose}
        />
      )}
      {phase === "importing" && (
        <ImportProgress files={files} completedCount={completedCount} />
      )}
      {phase === "completed" && (
        <ImportResult
          addedCount={addedCount}
          issueFiles={issueFiles}
          onChooseOtherFiles={handleChooseOtherFiles}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}
