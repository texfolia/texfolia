import { Link } from "@tanstack/react-router";

import type { UsageMeterSummary } from "#lib/usage-summary.ts";

import { PathLink } from "./path-link.tsx";
import { cn } from "./ui/cn.ts";

const barTones = {
  destructive: "bg-destructive",
  warning: "bg-warning",
  normal: "bg-foreground/75",
};

function toneOf(percent: number) {
  if (percent >= 95) return "destructive";
  return percent >= 80 ? "warning" : "normal";
}

export function UsageMeters({
  meters,
  onNavigate,
}: {
  meters: readonly UsageMeterSummary[];
  onNavigate?: () => void;
}) {
  if (!meters.length) return null;

  return (
    <section
      aria-label="Usage limits"
      className="bg-card ring-border/80 flex flex-col gap-2 rounded-xl p-2.5 shadow-xs ring-1"
    >
      <div className="flex items-center justify-between px-0.5">
        <span className="text-muted-foreground text-[0.6875rem] font-medium tracking-wide">
          Usage
        </span>
        <Link
          to="/settings/usage"
          className="text-muted-foreground hover:text-foreground text-[0.6875rem] font-medium transition-colors"
          onClick={onNavigate}
        >
          Manage
        </Link>
      </div>
      <div className="flex flex-col gap-1.5">
        {meters.map((meter) => {
          const tone = toneOf(meter.percent);
          return (
            <PathLink
              key={meter.id}
              href={meter.href}
              className="hover:bg-accent/70 focus-visible:ring-ring/50 group flex flex-col gap-1 rounded-lg px-1.5 py-1 transition-colors outline-none focus-visible:ring-2"
              aria-label={`${meter.label}: ${meter.detail} (${meter.percent}%)`}
              onClick={onNavigate}
            >
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-foreground font-medium">
                  {meter.label}
                </span>
                <span className="text-muted-foreground text-[0.6875rem] tabular-nums">
                  {meter.usedLabel}{" "}
                  <span className="opacity-60">/ {meter.limitLabel}</span>
                </span>
              </div>
              <div
                className="bg-muted h-1 w-full overflow-hidden rounded-full"
                aria-hidden="true"
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-200",
                    barTones[tone],
                  )}
                  style={{
                    width: `${Math.max(meter.percent, meter.percent > 0 ? 4 : 0)}%`,
                  }}
                />
              </div>
            </PathLink>
          );
        })}
      </div>
    </section>
  );
}
