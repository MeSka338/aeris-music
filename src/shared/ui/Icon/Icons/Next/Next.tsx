import { IconType } from "../../model/type";

export const Next = ({ className }: IconType) => {
  return (
    <svg
      className={className}
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="M4.167 4.167 12.5 10l-8.333 5.833V4.167Z" fill="currentColor" />
      <path
        d="M15.833 4.167v11.666"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
};
