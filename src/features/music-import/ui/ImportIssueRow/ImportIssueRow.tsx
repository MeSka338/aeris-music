import type { ImportFile } from "../../model/types";
import { getImportErrorLabel } from "../../lib/getImportErrorLabel";
import s from "./ImportIssueRow.module.scss";
export function ImportIssueRow({ file }: { file: ImportFile }) {
  return (
    <li className={s.resultFile}>
      <strong>{file.name}</strong>
      <span className={file.status === "duplicate" ? s.duplicateText : s.error}>
        {getImportErrorLabel(file)}
      </span>
    </li>
  );
}
