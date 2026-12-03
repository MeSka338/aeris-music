import { TextField } from "@/shared/ui/TextField";
import { Button } from "@/shared/ui/Button";
import s from "./LibraryToolbar.module.scss";
type Props = {
  searchQuery: string;
  selectedCount: number;
  isSelectionMode: boolean;
  onSearchChange: (value: string) => void;
  onAdd: () => void;
  onDeleteSelected: () => void;
  onToggleSelection: () => void;
};
export function LibraryToolbar({
  searchQuery,
  selectedCount,
  isSelectionMode,
  onSearchChange,
  onAdd,
  onDeleteSelected,
  onToggleSelection,
}: Props) {
  return (
    <div className={s.toolbar}>
      <TextField
        rootClassName={s.searchField}
        type="search"
        icon="search"
        aria-label="Поиск по трекам, исполнителям и альбомам"
        placeholder="Поиск по трекам, исполнителям, альбомам"
        value={searchQuery}
        onChange={(event) => onSearchChange(event.target.value)}
      />
      <Button
        className={s.addButton}
        variant="primary"
        icon="plus"
        onClick={onAdd}
      >
        Добавить музыку
      </Button>
      {selectedCount > 0 && (
        <Button error onClick={onDeleteSelected}>
          Удалить выбранные ({selectedCount})
        </Button>
      )}
      <Button onClick={onToggleSelection} aria-pressed={isSelectionMode}>
        {isSelectionMode ? "Отмена" : "Выбрать"}
      </Button>
    </div>
  );
}
