import type { ImportFile } from "../../model/types";
import s from "./ImportFileRow.module.scss";
export function ImportFileRow({ file }: { file: ImportFile }) {
  return (
    <li className={s.fileRow}>
      <span className={s.fileName} title={file.name}>
        {file.name}
      </span>
      <span className={s.fileStatus}>
        {file.status === "added" && "Добавлен"}
        {file.status === "copying" && "Копирование..."}
        {file.status === "waiting" && "В очереди"}
        {file.status === "duplicate" && "Пропущен"}
        {file.status === "error" && (
          <span className={s.error} title={file.error}>
            Ошибка
          </span>
        )}
      </span>
    </li>
  );
}
