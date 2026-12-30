import { cn } from "cn";

const tones = {
  destructive: "bg-destructive",
  warning: "bg-warning",
  normal: "bg-foreground/75",
};

function toneOf(percent: number) {
  if (percent >= 95) return "destructive";
  return percent >= 80 ? "warning" : "normal";
}

/** How much of a limit is used. The text beside it says the same. */
export function UsageBar({
  percent,
  className,
}: {
  percent: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-muted block h-1 w-full overflow-hidden rounded-full",
        className,
      )}
    >
      <span
        className={cn("block h-full rounded-full", tones[toneOf(percent)])}
        style={{ width: `${percent > 0 ? Math.max(percent, 4) : 0}%` }}
      />
    </span>
  );
}
