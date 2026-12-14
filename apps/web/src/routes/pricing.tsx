import { useHead } from "@solidjs/web";
import { For } from "solid-js";

import { SiteLayout } from "#/components/site/site-layout";
import {
  mebibyte,
  plans,
  usagePrices,
  type PlanLimits,
} from "#/features/billing/plans";
import { aiMarkupPercent } from "#/features/billing/usage";

const offers = [
  {
    plan: plans.free,
    unit: "per month",
    summary: "Short, rate-limited builds at lower priority.",
    action: { label: "Open editor", href: "/projects", primary: false },
  },
  {
    plan: plans.pro,
    unit: "per month",
    summary: "Longer builds, larger projects, and the AI agent.",
    action: {
      label: `Choose ${plans.pro.title}`,
      href: `/settings/billing?plan=${plans.pro.name}`,
      primary: true,
    },
  },
  {
    plan: plans.team,
    unit: "per seat per month",
    summary: "Shared billing and usage for an organization.",
    action: {
      label: `Choose ${plans.team.title}`,
      href: `/settings/billing?plan=${plans.team.name}`,
      primary: false,
    },
  },
] as const;

const tokens = new Intl.NumberFormat("en", { notation: "compact" });
const usd = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 3,
});
const mib = (bytes: number) => `${bytes / mebibyte} MiB`;

const rows: readonly { label: string; value: (l: PlanLimits) => string }[] = [
  {
    label: "Compile time",
    value: (l) =>
      `${l.included.compileHours} ${l.included.compileHours === 1 ? "hour" : "hours"}/mo`,
  },
  { label: "Storage", value: (l) => `${l.included.storageGbMonths} GB` },
  {
    label: "AI tokens",
    value: (l) =>
      l.included.aiTokens
        ? `${tokens.format(l.included.aiTokens)}/mo`
        : "Not included",
  },
  { label: "File size", value: (l) => mib(l.sourceFileBytes) },
  { label: "Project size", value: (l) => mib(l.sourceProjectBytes) },
  {
    label: "Collaborators",
    value: (l) => l.collaborators?.toString() ?? "No limit",
  },
  {
    label: "Time per build",
    value: (l) =>
      l.compile.timeoutMs % 60_000 === 0
        ? `${l.compile.timeoutMs / 60_000} min`
        : `${l.compile.timeoutMs / 1000} sec`,
  },
];

export default function Pricing() {
  useHead({
    tag: "title",
    props: { children: "Plans and pricing | Texfolia" },
  });

  return (
    <SiteLayout>
      <main id="main" class="site-width py-12 md:py-18">
        <h1 class="text-4xl font-medium tracking-[-0.045em] md:text-5xl">
          Plans and pricing
        </h1>
        <p class="text-muted-foreground mt-4 text-base text-pretty md:text-lg">
          Monthly prices in USD. Team members share one usage allowance.
        </p>
        <ul class="divide-border border-border mt-10 grid divide-y border-y md:grid-cols-3 md:gap-y-5 md:divide-x md:divide-y-0">
          <For each={offers}>
            {(offer) => (
              <li class="grid py-8 md:row-span-4 md:grid-rows-subgrid md:px-4 md:first:pl-0 md:last:pr-0 lg:px-7">
                <article class="grid gap-5 md:row-span-4 md:grid-rows-subgrid">
                  <header>
                    <h2 class="text-lg font-medium">{offer.plan.title}</h2>
                    <p class="mt-2">
                      <span class="text-3xl font-medium tracking-tight">
                        ${offer.plan.monthlyUsd}
                      </span>{" "}
                      <span class="text-muted-foreground text-sm">
                        {offer.unit}
                      </span>
                    </p>
                  </header>
                  <p class="text-muted-foreground text-sm text-pretty">
                    {offer.summary}
                  </p>
                  <a
                    class={
                      offer.action.primary
                        ? "site-button justify-self-start"
                        : "site-button site-button-secondary justify-self-start"
                    }
                    href={offer.action.href}
                  >
                    {offer.action.label}
                  </a>
                  <dl class="divide-border grid divide-y text-sm tabular-nums">
                    <For each={rows}>
                      {(row) => (
                        <div class="flex justify-between gap-2 py-2.5">
                          <dt class="text-muted-foreground">{row.label}</dt>
                          <dd class="text-right">
                            {row.value(offer.plan.limits)}
                          </dd>
                        </div>
                      )}
                    </For>
                  </dl>
                </article>
              </li>
            )}
          </For>
        </ul>
        <p class="text-muted-foreground mt-7 max-w-3xl text-sm leading-relaxed text-pretty">
          Extra usage draws on prepaid credit. Additional storage costs{" "}
          {usd.format(usagePrices.storagePerGbMonthUsd)} per GB-month and extra
          compile time costs {usd.format(usagePrices.compilePerHourUsd)} per
          hour. Additional AI usage costs the model price plus {aiMarkupPercent}
          %.
        </p>
      </main>
    </SiteLayout>
  );
}
