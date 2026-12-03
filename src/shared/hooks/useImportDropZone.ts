import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

export function useImportDropZone(
  startImport: (paths: string[]) => Promise<void>,
) {
  const [isDragging, setIsDragging] = useState(false);
  const dropZoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const listener = getCurrentWebview().onDragDropEvent((event) => {
      if (!active) return;
      const payload = event.payload;
      if (payload.type === "leave") {
        setIsDragging(false);
        return;
      }
      const bounds = dropZoneRef.current?.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      const x = payload.position.x / scale;
      const y = payload.position.y / scale;
      const isInsideDropZone = Boolean(
        bounds &&
        x >= bounds.left &&
        x <= bounds.right &&
        y >= bounds.top &&
        y <= bounds.bottom,
      );
      if (payload.type === "enter" || payload.type === "over") {
        setIsDragging(isInsideDropZone);
      }
      if (payload.type === "drop") {
        setIsDragging(false);
        if (isInsideDropZone) void startImport(payload.paths);
      }
    });
    return () => {
      active = false;
      listener.then((unlisten) => unlisten());
    };
  }, [startImport]);
  return { isDragging, dropZoneRef };
}
