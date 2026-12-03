export type ImportFileStatus =
  "waiting" | "copying" | "added" | "duplicate" | "error";
export type ImportFile = {
  path: string;
  name: string;
  status: ImportFileStatus;
  error?: string;
};
export type ImportPhase = "selecting" | "importing" | "completed";
