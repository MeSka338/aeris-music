import { useState } from "react";
export function useTrackSelection(visibleIds: string[]) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const resetAnchor = () => setAnchorId(null);
  const toggleMode = () => {
    setIsSelectionMode((enabled) => !enabled);
    setSelectedIds(new Set());
    resetAnchor();
  };
  const removeIds = (ids: Set<string>) => {
    setSelectedIds(
      (previous) => new Set([...previous].filter((id) => !ids.has(id))),
    );
    if (anchorId && ids.has(anchorId)) resetAnchor();
  };
  const toggle = (id: string, shiftKey: boolean) => {
    const anchor = visibleIds.indexOf(anchorId ?? "");
    const target = visibleIds.indexOf(id);
    if (shiftKey && anchor !== -1 && target !== -1) {
      const range = visibleIds.slice(
        Math.min(anchor, target),
        Math.max(anchor, target) + 1,
      );
      setSelectedIds((previous) => new Set([...previous, ...range]));
      return;
    }
    setAnchorId(id);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const reset = () => {
    setSelectedIds(new Set());
    setIsSelectionMode(false);
    resetAnchor();
  };
  const toggleAll = () => {
    const allSelected = visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((previous) => {
      const next = new Set(previous);
      for (const id of visibleIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    resetAnchor();
  };
  return {
    reset,
    toggleAll,
    selectedIds,
    isSelectionMode,
    toggleMode,
    toggle,
    resetAnchor,
    removeIds,
  };
}
