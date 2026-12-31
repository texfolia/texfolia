import { cn } from "cn";

import logo from "#lib/assets/logo.svg?raw";

/** The leaves and the name, in the color of the text around it. */
export function Logo({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Texfolia"
      className={cn("block h-4.5 shrink-0 *:h-full", className)}
      dangerouslySetInnerHTML={{ __html: logo }}
    />
  );
}
