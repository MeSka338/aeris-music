import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getRecovery, restoreTrack, type Recovery } from "@/entities/track";
import { useSyncSession } from "@/entities/sync-session";

export function useRecovery() {
  const { session, run, pending } = useSyncSession();
  const [recovery, setRecovery] = useState<Recovery[]>([]);
  useEffect(() => {
    if (!isTauri()) return;
    void run(() => getRecovery()).then((items) => {
      if (items) setRecovery(items);
    });
  }, [run]);
  const restore = (recoveryId: string) =>
    run(async () => {
      await restoreTrack(recoveryId);
      window.dispatchEvent(new Event("aero-library-refresh"));
      setRecovery(await getRecovery());
    });
  return { recovery, pending, locked: session.locked, restore };
}
