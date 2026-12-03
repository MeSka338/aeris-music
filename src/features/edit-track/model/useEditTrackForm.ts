import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import type { Track, UpdateTrackMetadata } from "@/entities/track/model/types";
import {
  toEditTrackValues,
  toTrackMetadata,
  type EditTrackValues,
} from "./trackForm";
export type SaveTrack = (
  metadata: UpdateTrackMetadata,
  coverPath: string | null,
) => Promise<Track>;
export function useEditTrackForm(
  track: Track,
  coverPath: string | null,
  onSave: SaveTrack,
  onUpdated: (track: Track) => void,
) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditTrackValues>({ defaultValues: toEditTrackValues(track) });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);
  useEffect(() => {
    reset(toEditTrackValues(track));
  }, [track, reset]);
  const submitForm = handleSubmit(async (values) => {
    if (saving.current) return;
    saving.current = true;
    setIsSaving(true);
    setError(null);
    try {
      onUpdated(await onSave(toTrackMetadata(values), coverPath));
    } catch (error) {
      setError(String(error));
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  });
  return { register, errors, submitForm, isSaving, error };
}
