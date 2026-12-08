import { SyncContext } from "../context";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { syncApi } from "../../api/sync";
import { emptySession, type Session } from "../types";
export function SyncProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(emptySession);
  const latest = useRef(emptySession);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const active = useRef(true);
  const request = useRef(0);
  const accept = useCallback((next: Session) => {
    if (!active.current || next.sequence < latest.current.sequence) return;
    latest.current = next;
    setSession(next);
  }, []);
  useEffect(() => {
    active.current = true;
    const deactivate = () => {
      active.current = false;
      ++request.current;
      inFlight.current = false;
    };
    if (!isTauri()) return deactivate;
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
      if (document.hidden) {
        void syncApi.pause().catch((e) => {
          if (!disposed) setError(String(e));
        });
      } else {
        void syncApi
          .state()
          .then((state) => {
            if (!disposed) accept(state);
          })
          .catch((e) => {
            if (!disposed) setError(String(e));
          });
      }
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      disposed = true;
      deactivate();
      remove?.();
      document.removeEventListener("visibilitychange", pause);
    };
  }, [accept]);
  const run = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
      if (!active.current || inFlight.current) return;
      const current = ++request.current;
      inFlight.current = true;
      setPending(true);
      setError(null);
      try {
        const result = await action();
        if (isTauri() && active.current && current === request.current) {
          try {
            const state = await syncApi.state();
            if (current === request.current) accept(state);
          } catch (e) {
            if (active.current && current === request.current)
              setError(String(e));
          }
        }
        return result;
      } catch (e) {
        if (active.current && current === request.current) setError(String(e));
        return undefined;
      } finally {
        if (active.current && current === request.current) {
          inFlight.current = false;
          setPending(false);
        }
      }
    },
    [accept],
  );
  return (
    <SyncContext.Provider
      value={{ session, error, pending, run, clearError: () => setError(null) }}
    >
      {children}
    </SyncContext.Provider>
  );
}
