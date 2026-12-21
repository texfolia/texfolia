<script lang="ts">
  import { Cpu, HardDrive, Sparkles } from "@lucide/svelte";

  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { UsageMeterSummary } from "#lib/usage-summary.ts";

  interface Props {
    meters: readonly UsageMeterSummary[];
    mode: "expanded" | "rail";
    onNavigate?: () => void;
  }

  let { meters, mode, onNavigate }: Props = $props();

  const meterIcons = {
    storage: HardDrive,
    ai: Sparkles,
    compile: Cpu,
  } as const;

  const RING_RADIUS = 10;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  function ringStrokeOffset(percent: number): number {
    const clamped = Math.max(0, Math.min(100, percent));
    return RING_CIRCUMFERENCE * (1 - clamped / 100);
  }

  function meterTone(percent: number): "destructive" | "warning" | "normal" {
    if (percent >= 95) return "destructive";
    if (percent >= 80) return "warning";
    return "normal";
  }
</script>

{#if meters.length > 0}
  {#if mode === "expanded"}
    <section
      aria-label="Usage limits"
      class="bg-card ring-border/80 flex flex-col gap-2 rounded-xl p-2.5 shadow-xs ring-1"
    >
      <div class="flex items-center justify-between px-0.5">
        <span
          class="text-muted-foreground text-[0.6875rem] font-medium tracking-wide"
        >
          Usage
        </span>
        <a
          href="/settings/usage"
          class="text-muted-foreground hover:text-foreground text-[0.6875rem] font-medium transition-colors"
          onclick={onNavigate}
        >
          Manage
        </a>
      </div>

      <div class="flex flex-col gap-1.5">
        {#each meters as meter (meter.id)}
          {const tone = $derived(meterTone(meter.percent))}
          <a
            href={meter.href}
            class="hover:bg-accent/70 focus-visible:ring-ring/50 group flex flex-col gap-1 rounded-lg px-1.5 py-1 transition-colors outline-none focus-visible:ring-2"
            aria-label="{meter.label}: {meter.detail} ({meter.percent}%)"
            onclick={onNavigate}
          >
            <div class="flex items-baseline justify-between gap-2 text-xs">
              <span class="text-foreground font-medium">{meter.label}</span>
              <span class="text-muted-foreground text-[0.6875rem] tabular-nums">
                {meter.usedLabel}
                <span class="opacity-60">/ {meter.limitLabel}</span>
              </span>
            </div>
            <div
              class="bg-muted h-1 w-full overflow-hidden rounded-full"
              aria-hidden="true"
            >
              <div
                class="h-full rounded-full transition-[width] duration-200 {tone ===
                'destructive'
                  ? 'bg-destructive'
                  : tone === 'warning'
                    ? 'bg-warning'
                    : 'bg-foreground/75'}"
                style:width="{Math.max(
                  meter.percent,
                  meter.percent > 0 ? 4 : 0,
                )}%"
              ></div>
            </div>
          </a>
        {/each}
      </div>
    </section>
  {:else}
    <div
      role="region"
      aria-label="Usage limits"
      class="flex flex-col items-center gap-1 py-0.5"
    >
      {#each meters as meter (meter.id)}
        {const Icon = $derived(meterIcons[meter.id])}
        {const tone = $derived(meterTone(meter.percent))}
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet render({ props })}
              <a
                {...props}
                href={meter.href}
                aria-label="{meter.label}: {meter.detail} ({meter.percent}%)"
                class="hover:bg-sidebar-accent focus-visible:ring-ring/50 relative inline-grid size-8 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2"
                onclick={onNavigate}
              >
                <svg
                  viewBox="0 0 26 26"
                  class="size-6 -rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx="13"
                    cy="13"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    class="text-border"
                  />
                  <circle
                    cx="13"
                    cy="13"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-dasharray={RING_CIRCUMFERENCE}
                    stroke-dashoffset={ringStrokeOffset(meter.percent)}
                    class={tone === "destructive"
                      ? "text-destructive"
                      : tone === "warning"
                        ? "text-warning"
                        : "text-foreground/80"}
                  />
                </svg>
                <Icon
                  aria-hidden="true"
                  class="text-sidebar-foreground pointer-events-none absolute size-2.5 opacity-80"
                />
              </a>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content side="right">
            <span class="font-medium">{meter.label}</span>
            <span class="opacity-80">{meter.detail}</span>
            <span class="tabular-nums opacity-65">({meter.percent}%)</span>
          </Tooltip.Content>
        </Tooltip.Root>
      {/each}
    </div>
  {/if}
{/if}
