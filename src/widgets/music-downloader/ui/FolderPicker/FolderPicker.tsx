import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";
import s from "./FolderPicker.module.scss";
export function FolderPicker({
  folderPath,
  onChoose,
  disabled,
}: {
  folderPath: string;
  onChoose: () => Promise<void>;
  disabled: boolean;
}) {
  return (
    <div className={s.folderPicker}>
      <div className={s.folderPath} title={folderPath || undefined}>
        <Icon name="upload" />
        <span>{folderPath || "Папка не выбрана"}</span>
      </div>
      <Button onClick={() => void onChoose()} disabled={disabled}>
        Выбрать папку
      </Button>
    </div>
  );
}
