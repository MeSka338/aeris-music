import { invoke } from "@tauri-apps/api/core";
import type { Session, Peer, Decisions, Plan } from "../model/types";
export const syncApi = {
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
