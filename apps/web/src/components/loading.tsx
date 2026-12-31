import { cn } from "cn";

/** Says that something loads, once that takes long enough to notice. */
export function Loading({ className }: { className?: string }) {
  return (
    <p
      role="status"
      className={cn(
        "text-muted-foreground animate-late p-2 text-xs",
        className,
      )}
    >
      Loading…
    </p>
  );
}
