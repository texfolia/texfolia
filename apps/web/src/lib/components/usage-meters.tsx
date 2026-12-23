import { Link } from "@tanstack/react-router";
import { Cpu, HardDrive, Sparkles } from "lucide-react";

import type { UsageMeterSummary } from "#lib/usage-summary.ts";

import { PathLink } from "./path-link.tsx";
import { cn } from "./ui/cn.ts";
import * as Tooltip from "./ui/tooltip.tsx";

const barTones = {
  destructive: "bg-destructive",
  warning: "bg-warning",
  normal: "bg-foreground/75",
};
const ringTones = {
  destructive: "text-destructive",
  warning: "text-warning",
  normal: "text-foreground/80",
};

const meterIcons = { storage: HardDrive, ai: Sparkles, compile: Cpu };

const ringRadius = 10;
const ringCircumference = 2 * Math.PI * ringRadius;

const ringOffset = (percent: number) =>
  ringCircumference * (1 - Math.max(0, Math.min(100, percent)) / 100);

function toneOf(percent: number) {
  if (percent >= 95) return "destructive";
  return percent >= 80 ? "warning" : "normal";
}

export function UsageMeters({
  meters,
  mode,
  onNavigate,
}: {
  meters: readonly UsageMeterSummary[];
  mode: "expanded" | "rail";
  onNavigate?: () => void;
}) {
  if (!meters.length) return null;

  return mode === "expanded" ? (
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
  ) : (
    <div
      role="region"
      aria-label="Usage limits"
      className="flex flex-col items-center gap-1 py-0.5"
    >
      {meters.map((meter) => {
        const Icon = meterIcons[meter.id];
        const tone = toneOf(meter.percent);
        return (
          <Tooltip.Root key={meter.id}>
            <Tooltip.Trigger
              aria-label={`${meter.label}: ${meter.detail} (${meter.percent}%)`}
              render={
                <PathLink
                  href={meter.href}
                  className="hover:bg-sidebar-accent focus-visible:ring-ring/50 relative inline-grid size-8 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2"
                  onClick={onNavigate}
                />
              }
            >
              <svg
                viewBox="0 0 26 26"
                className="size-6 -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx="13"
                  cy="13"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="text-border"
                />
                <circle
                  cx="13"
                  cy="13"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset(meter.percent)}
                  className={ringTones[tone]}
                />
              </svg>
              <Icon
                aria-hidden="true"
                className="text-sidebar-foreground pointer-events-none absolute size-2.5 opacity-80"
              />
            </Tooltip.Trigger>
            <Tooltip.Content side="right">
              <span className="font-medium">{meter.label}</span>
              <span className="opacity-80">{meter.detail}</span>
              <span className="tabular-nums opacity-65">
                ({meter.percent}%)
              </span>
            </Tooltip.Content>
          </Tooltip.Root>
        );
      })}
    </div>
  );
}
