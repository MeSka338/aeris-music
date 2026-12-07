import type { IconType } from "../../model/type";

export const Play = ({ className }: IconType) => {
  return (
    <svg
      className={className}
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="m5 3.75 10 6.25L5 16.25V3.75Z" fill="currentColor" />
    </svg>
  );
};
