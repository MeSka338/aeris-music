import { useState } from "react";
import { AppIcon } from "@/shared/ui/AppIcon";
import { useSyncSession } from "@/entities/sync-session";
import { SyncPanel } from "../SyncPanel";
import s from "./SyncButton.module.scss";
export function SyncButton() {
  const [open, setOpen] = useState(false);
  const { session } = useSyncSession();
  const active = !["idle", "cancelled", "completed", "error"].includes(
    session.stage,
  );
  return (
    <>
      <button
        className={`${s.button} ${active ? s.active : ""}`}
        aria-label="Синхронизация по Wi-Fi"
        title="Синхронизация по Wi-Fi"
        onClick={() => setOpen(true)}
      >
        <AppIcon name="sync" />
        <span>Синхронизировать</span>
        {active && <i aria-hidden="true" />}
      </button>
      {open && <SyncPanel onClose={() => setOpen(false)} />}
    </>
  );
}
