import { ModalActions } from "@/shared/ui/ModalActions";
import { ImportIssueRow } from "../ImportIssueRow";
import clsx from "clsx";
import { Button } from "@/shared/ui/Button";
import type { ImportFile } from "../../model/types";
import { pluralize } from "../../lib/pluralize";

import s from "./ImportResult.module.scss";

type ImportResultProps = {
  addedCount: number;
  issueFiles: ImportFile[];
  onChooseOtherFiles: () => void;
  onClose: () => void;
};

export function ImportResult({
  addedCount,
  issueFiles,
  onChooseOtherFiles,
  onClose,
}: ImportResultProps) {
  return (
    <>
      <div
        className={clsx(
          s.resultBanner,
          addedCount === 0 && s.resultBannerEmpty,
        )}
      >
        <span className={s.successIcon} aria-hidden="true">
          ✓
        </span>
        <div>
          <strong>
            {addedCount > 0
              ? `${addedCount} ${pluralize(addedCount, "новый трек", "новых трека", "новых треков")} в вашей библиотеке`
              : "Новых треков нет"}
          </strong>
          <span>
            {addedCount > 0
              ? "Можно начинать слушать"
              : "Проверьте дубликаты и неподдерживаемые файлы ниже"}
          </span>
        </div>
      </div>
      {issueFiles.length > 0 && (
        <ul className={s.resultList}>
          {issueFiles.map((file, index) => (
            <ImportIssueRow key={`${file.path}-${index}`} file={file} />
          ))}
        </ul>
      )}
      <ModalActions align="between" className={s.resultActions}>
        <Button variant="default" onClick={onChooseOtherFiles}>
          Выбрать другие
        </Button>
        <Button variant="primary" onClick={onClose}>
          В библиотеку
        </Button>
      </ModalActions>
    </>
  );
}
