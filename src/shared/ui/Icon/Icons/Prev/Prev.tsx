import type { IconType } from "../../model/type";

export const Prev = ({ className }: IconType) => {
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
      <path d="M15.833 4.167 7.5 10l8.333 5.833V4.167Z" fill="currentColor" />
      <path
        d="M4.167 4.167v11.666"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
};
