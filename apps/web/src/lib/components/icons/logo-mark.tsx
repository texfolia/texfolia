import { cn } from "../ui/cn.ts";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        d="M5.5 3.5H15.25L20 8.25V18.5C20 19.6046 19.1046 20.5 18 20.5H8.5C7.39543 20.5 6.5 19.6046 6.5 18.5V16.5H15.5C16.6046 16.5 17.5 15.6046 17.5 14.5V9.5H13.5V5.5H5.5V3.5Z"
        fill="currentColor"
        fillOpacity="0.34"
      />
      <path
        d="M4 5.5C4 4.39543 4.89543 3.5 6 3.5H13.5V8.5C13.5 9.05228 13.9477 9.5 14.5 9.5H17.5V14.5C17.5 15.6046 16.6046 16.5 15.5 16.5H6C4.89543 16.5 4 15.6046 4 14.5V5.5Z"
        fill="currentColor"
      />
      <path
        d="M15 3.75L19.75 8.5H15.5C15.2239 8.5 15 8.27614 15 8V3.75Z"
        fill="currentColor"
        fillOpacity="0.68"
      />
    </svg>
  );
}
