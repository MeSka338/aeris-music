import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { syncApi } from "../api/sync";
import { emptySession, type Session } from "./types";
const Context = createContext({
  session: emptySession,
  error: null as string | null,
  pending: false,
  run: async <T,>(_action: () => Promise<T>): Promise<T | undefined> =>
    undefined,
  clearError: () => {},
});
export function SyncProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(emptySession);
  const latest = useRef(emptySession);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const accept = useCallback((next: Session) => {
    if (next.sequence < latest.current.sequence) return;
    latest.current = next;
    setSession(next);
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let remove: undefined | (() => void);
    void listen<Session>("sync-state", (event) => {
      if (!disposed) accept(event.payload);
    })
      .then((fn) => {
        if (disposed) fn();
        else remove = fn;
      })
      .catch((e) => {
        if (!disposed) setError(String(e));
      });
    void syncApi
      .state()
      .then((state) => {
        if (!disposed) accept(state);
      })
      .catch((e) => {
        if (!disposed) setError(String(e));
      });
    const pause = () => {
      if (document.hidden) void invoke("sync_pause").catch(() => {});
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      disposed = true;
      remove?.();
      document.removeEventListener("visibilitychange", pause);
    };
  }, [accept]);
  const run = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPending(true);
      setError(null);
      try {
        const result = await action();
        if (isTauri()) accept(await syncApi.state());
        return result;
      } catch (e) {
        setError(String(e));
        return undefined;
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [accept],
  );
  return (
    <Context.Provider
      value={{ session, error, pending, run, clearError: () => setError(null) }}
    >
      {children}
    </Context.Provider>
  );
}
export const useSyncSession = () => useContext(Context);
