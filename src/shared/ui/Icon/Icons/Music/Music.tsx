import type { IconType } from "../../model/type";

export const Music = ({ className }: IconType) => {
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
        d="M7.5 15V4.167L16.667 2.5v10.833M7.5 6.667l9.167-1.667"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ellipse
        cx="5"
        cy="15"
        rx="2.5"
        ry="1.667"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <ellipse
        cx="14.167"
        cy="13.333"
        rx="2.5"
        ry="1.667"
        stroke="currentColor"
        strokeWidth="1.7"
      />
    </svg>
  );
};
