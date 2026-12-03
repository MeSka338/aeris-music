import { useState } from "react";
import { IconButton } from "@/shared/ui/IconButton";
import { Checkbox } from "@/shared/ui/Checkbox";
import s from "./TrackActionsMenu.module.scss";
type Props = {
  moreButtonClassName?: string;
  title: string;
  isSelectionMode: boolean;
  isSelected: boolean;
  onSelectionChange: (shift: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
};
export function TrackActionsMenu({
  moreButtonClassName,
  title,
  isSelectionMode,
  isSelected,
  onSelectionChange,
  onEdit,
  onDelete,
}: Props) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  return (
    <div className={s.actions}>
      {isSelectionMode ? (
        <Checkbox
          className={s.selectionCheckbox}
          checked={isSelected}
          onChange={(event) =>
            onSelectionChange(
              "shiftKey" in event.nativeEvent &&
                event.nativeEvent.shiftKey === true,
            )
          }
          aria-label={`Выбрать трек ${title} для удаления`}
        />
      ) : (
        <IconButton
          name="more"
          className={moreButtonClassName}
          aria-label="More track options"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={() => setIsMenuOpen((isOpen) => !isOpen)}
        />
      )}
      {!isSelectionMode && isMenuOpen && (
        <div className={s.menu} role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setIsMenuOpen(false);
              onEdit();
            }}
          >
            Edit
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setIsMenuOpen(false);
              onDelete();
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
