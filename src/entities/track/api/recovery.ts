import { invoke } from "@tauri-apps/api/core";
import type { Track } from "../model/types";

export type Recovery = { id: string; track: Track; reason: string };
export const getRecovery = () => invoke<Recovery[]>("get_recovery");
export const restoreTrack = (recoveryId: string) =>
  invoke<void>("restore_track", { recoveryId });
