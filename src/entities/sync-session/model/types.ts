export type BlobInfo = {
  hash: string;
  size: number;
  extension: string;
  kind: string;
};
export type Song = {
  id: string;
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  duration: number;
  audio: BlobInfo;
  cover: BlobInfo | null;
};
export type Snapshot = {
  deviceId: string;
  name: string;
  revision: number;
  tracks: Song[];
  playlists: { id: string; name: string; trackIds: string[] }[];
  favorites: string[];
};
export type Conflict = {
  id: string;
  title: string;
  field: string;
  local: unknown;
  remote: unknown;
  deletion: boolean;
};
export type Decisions = {
  fields: Record<
    string,
    { side: "local" | "remote" | "custom"; value?: unknown }
  >;
  matches: {
    localId: string;
    remoteId: string;
    audioSide: "local" | "remote";
  }[];
};
export type Plan = {
  result: Snapshot;
  conflicts: Conflict[];
  candidates: { local: Song; remote: Song }[];
  toLocal: BlobInfo[];
  toRemote: BlobInfo[];
  addedLocal: number;
  addedRemote: number;
  changed: number;
  removed: number;
  collectionsChanged: boolean;
};
export type Session = {
  sessionId: string;
  sequence: number;
  stage: string;
  role: string;
  peerName: string | null;
  qr: string | null;
  qrSvg: string | null;
  expiresAt: number | null;
  plan: Plan | null;
  completed: number;
  total: number;
  message: string | null;
  locked: boolean;
};
export type Peer = { id: string; name: string };
export const emptySession: Session = {
  sessionId: "",
  sequence: 0,
  stage: "idle",
  role: /iPhone|iPad/.test(navigator.userAgent) ? "client" : "host",
  peerName: null,
  qr: null,
  qrSvg: null,
  expiresAt: null,
  plan: null,
  completed: 0,
  total: 0,
  message: null,
  locked: false,
};

export type Comparison = {
  peerId: string;
  decisions: Decisions;
  local: Snapshot;
  remote: Snapshot;
};
