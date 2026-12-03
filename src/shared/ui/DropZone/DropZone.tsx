import type { Ref } from "react";
import clsx from "clsx";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";

import s from "./DropZone.module.scss";

type DropZoneProps = {
  ref?: Ref<HTMLDivElement>;
  isDragging: boolean;
  title: string;
  description: string;
  buttonLabel: string;
  onChooseFiles: () => void | Promise<void>;
  className?: string;
};

export function DropZone({
  ref,
  isDragging,
  title,
  description,
  buttonLabel,
  onChooseFiles,
  className,
}: DropZoneProps) {
  return (
    <div
      ref={ref}
      className={clsx(s.dropZone, isDragging && s.dragging, className)}
    >
      <Icon name="upload" className={s.uploadIcon} />
      <strong>{title}</strong>
      <span>{description}</span>
      <Button
        variant="primary"
        icon="plus"
        onClick={() => void onChooseFiles()}
      >
        {buttonLabel}
      </Button>
    </div>
  );
}
