export type Track = {
  id: string;
  title: string;
  fileName: string;
  hash: string | null;
  artist: string | null;
  album: string | null;
  genre: string | null;
  duration: number;
  coverFileName: string | null;
};

export type UpdateTrackMetadata = {
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
};
