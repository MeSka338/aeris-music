import { ProgressBar } from "@/shared/ui/ProgressBar";
import { ImportFileRow } from "../ImportFileRow";
import type { ImportFile } from "../../model/types";

import s from "./ImportProgress.module.scss";

type ImportProgressProps = {
  files: ImportFile[];
  completedCount: number;
};

export function ImportProgress({ files, completedCount }: ImportProgressProps) {
  return (
    <>
      <ul className={s.fileList} aria-live="polite">
        {files.map((file, index) => (
          <ImportFileRow key={`${file.path}-${index}`} file={file} />
        ))}
      </ul>
      <ProgressBar
        value={completedCount}
        max={files.length}
        label="Загрузка файлов"
      />
      <p className={s.progressText}>
        {completedCount} из {files.length} файлов
      </p>
      <p className={s.note}>Не закрывайте приложение до завершения</p>
    </>
  );
}
