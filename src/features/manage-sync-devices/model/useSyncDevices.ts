import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { syncApi, useSyncSession, type Peer } from "@/entities/sync-session";

export function useSyncDevices() {
  const { session, pending, run } = useSyncSession();
  const [peers, setPeers] = useState<Peer[]>([]);
  useEffect(() => {
    if (!isTauri()) return;
    void run(() => syncApi.peers()).then((peers) => {
      if (peers) setPeers(peers);
    });
  }, [run]);
  const forget = (peerId: string) =>
    run(async () => {
      await syncApi.forget(peerId);
      setPeers(await syncApi.peers());
    });
  return { peers, pending, locked: session.locked, forget };
}
