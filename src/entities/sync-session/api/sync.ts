import { invoke } from "@tauri-apps/api/core";
import type {
  Session,
  Peer,
  Decisions,
  Plan,
  Comparison,
} from "../model/types";
export const syncApi = {
  pause: () => invoke<void>("sync_pause"),
  previewCover: (side: "local" | "remote", hash: string) =>
    invoke<string>("sync_preview_cover", { side, hash }),
  comparison: () => invoke<Comparison>("sync_get_comparison"),
  state: () => invoke<Session>("sync_get_state"),
  peers: () => invoke<Peer[]>("sync_get_peers"),
  prepare: () => invoke<Session>("sync_prepare"),
  connect: (qr?: string, peerId?: string) =>
    invoke<Session>("sync_connect", { qr: qr ?? null, peerId: peerId ?? null }),
  decide: (decisions: Decisions) => invoke<Plan>("sync_decide", { decisions }),
  start: () => invoke<void>("sync_start"),
  cancel: () => invoke<void>("sync_cancel"),
  resume: () => invoke<void>("sync_resume"),
  forget: (peerId: string) => invoke<void>("sync_forget", { peerId }),
};
