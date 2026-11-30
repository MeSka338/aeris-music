import type { Track } from "@/entities/track/model/types";

export type AudioTrack = Track & {
  src: string;
};

export type RepeatMode = "off" | "one";
