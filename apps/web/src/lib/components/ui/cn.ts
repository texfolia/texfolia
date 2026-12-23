import type { ComponentProps, ElementType } from "react";

/** A part's props with a plain class name, so it can be joined with our own. */
export type StyledProps<Part extends ElementType> = Omit<
  ComponentProps<Part>,
  "className"
> & { className?: string };

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
