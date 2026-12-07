import type { IconType } from "../../model/type";

export const VolumeMuted = ({ className }: IconType) => {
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
      <path
        d="M9.167 3.333 4.167 7.5h-2.5v5h2.5l5 4.167V3.333M13 8l5 5m0-5-5 5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
