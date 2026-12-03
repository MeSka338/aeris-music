import type { UseFormRegister, FieldErrors } from "react-hook-form";
import type { EditTrackValues } from "../../model/trackForm";
import { TextField } from "@/shared/ui/TextField";
export function TrackMetadataFields({
  register,
  errors,
}: {
  register: UseFormRegister<EditTrackValues>;
  errors: FieldErrors<EditTrackValues>;
}) {
  return (
    <>
      <TextField
        label="Название"
        required
        {...register("title", {
          required: "Введите название трека",
          validate: (value) =>
            Boolean(value.trim()) || "Введите название трека",
        })}
        error={errors.title?.message}
      />

      <TextField label="Исполнитель" {...register("artist")} />
      <TextField label="Альбом" {...register("album")} />
      <TextField label="Жанр" {...register("genre")} />
    </>
  );
}
