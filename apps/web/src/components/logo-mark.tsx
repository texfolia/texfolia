import { cn } from "cn";

/**
 * Three leaves, 30 degrees apart, each over the next. A leaf is where two
 * circles of radius 10.5 overlap, and the gap adds 1.5 to that radius. The
 * logo SVGs repeat it.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M2.907 5.343A10.5 10.5 0 0 1 12 21.093A10.5 10.5 0 0 1 2.907 5.343Z" />
      <path d="M12 2.907A10.5 10.5 0 0 1 14.444 19.146A12 12 0 0 0 9 5.505A10.5 10.5 0 0 1 12 2.907Z" />
      <path d="M21.093 5.343A10.5 10.5 0 0 1 15.09 20.629A12 12 0 0 0 17.196 6.093A10.5 10.5 0 0 1 21.093 5.343Z" />
    </svg>
  );
}
