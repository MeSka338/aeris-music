import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  useSyncSession,
  syncApi,
  type Decisions,
  type Song,
  type Comparison,
} from "@/entities/sync-session";

export const emptyDecisions = (): Decisions => ({ fields: {}, matches: [] });
export function useSyncReview() {
  const { session, run, pending } = useSyncSession();
  const decisions = useRef<Decisions>(emptyDecisions());
  const [comparison, setComparison] = useState<Comparison | null>(null);
  useEffect(() => {
    decisions.current = emptyDecisions();
    setComparison(null);
    if (!isTauri() || !session.sessionId || session.role === "host") return;
    let disposed = false;
    void syncApi
      .comparison()
      .then((v) => {
        if (!disposed) {
          decisions.current = v.decisions;
          setComparison(v);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, [session.sessionId, session.role]);
  const decide = async (next: Decisions) => {
    const saved = await run(() => syncApi.decide(next));
    if (saved) decisions.current = next;
  };
  const match = (local: Song, remote: Song, side: "local" | "remote") =>
    void decide({
      ...decisions.current,
      matches: [
        ...decisions.current.matches.filter(
          (m) => m.localId !== local.id && m.remoteId !== remote.id,
        ),
        { localId: local.id, remoteId: remote.id, audioSide: side },
      ],
    });
  const songs = (side: "local" | "remote", query: string) =>
    comparison?.[side].tracks.filter((t) =>
      `${t.title} ${t.artist || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    ) || [];
  return { decisions, comparison, decide, match, songs, pending };
}
export type SyncReviewState = ReturnType<typeof useSyncReview>;
