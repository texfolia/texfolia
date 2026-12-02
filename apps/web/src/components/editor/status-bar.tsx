import { cn } from "cn";
import type { ComponentProps } from "react";

import { Button } from "#/components/ui/button";

/** The strip along the bottom of an editor, for status and quick toggles. */
export function StatusBar({ className, ...props }: ComponentProps<"footer">) {
  return (
    <footer
      data-slot="status-bar"
      className={cn(
        "bg-background text-muted-foreground flex h-8 shrink-0 items-center gap-1 border-t px-1 text-xs",
        className,
      )}
      {...props}
    />
  );
}

/** A button in the status bar. `aria-pressed` shows a toggle as on. */
export function StatusBarItem({
  variant = "ghost",
  size = "xs",
  className,
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="status-bar-item"
      variant={variant}
      size={size}
      className={cn("aria-pressed:bg-muted", className)}
      {...props}
    />
  );
}

/** Plain status text, which truncates when space runs out. */
export function StatusBarText({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="status-bar-text"
      className={cn("min-w-0 truncate px-2", className)}
      {...props}
    />
  );
}

/** Pushes the items after it to the end of the bar. */
export function StatusBarSpacer({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("flex-1", className)} />;
}

/** `Ln 12, Col 4`, shortened to `12:4` on narrow screens. */
export function StatusBarCursor({
  line,
  column,
  className,
}: {
  line: number;
  column: number;
  className?: string;
}) {
  return (
    <span
      data-slot="status-bar-cursor"
      className={cn("shrink-0 px-2 tabular-nums", className)}
    >
      <span className="max-sm:hidden">
        Ln {line}, Col {column}
      </span>
      <span className="sm:hidden">
        {line}:{column}
      </span>
    </span>
  );
}
