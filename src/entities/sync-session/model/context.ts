import { createContext, useContext } from "react";
import { emptySession } from "./types";
export const SyncContext = createContext({
  session: emptySession,
  error: null as string | null,
  pending: false,
  run: async <T>(_action: () => Promise<T>): Promise<T | undefined> =>
    undefined,
  clearError: () => {},
});

export const useSyncSession = () => useContext(SyncContext);
