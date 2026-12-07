import type { Track } from "../types";

export type AudioTrack = Track & {
  src: string;
};

export type RepeatMode = "off" | "one";
