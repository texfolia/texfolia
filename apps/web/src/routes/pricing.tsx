import { useHead } from "@solidjs/web";
import { For } from "solid-js";

import {
  freePlan,
  mebibyte,
  paidPlans,
  publicPlanLimits,
} from "#/features/billing/plans";

const plans = [
  {
    ...freePlan,
    key: "free",
    unit: "",
    details: "Start writing and compiling LaTeX.",
  },
  {
    ...paidPlans.pro,
    key: "pro",
    unit: " per month",
    details: "Longer compiles and access to the AI agent.",
  },
  {
    ...paidPlans.team,
    key: "team",
    unit: " per seat per month",
    details: "Shared billing for an organization’s projects.",
  },
] as const;

export default function Pricing() {
  useHead({
    tag: "title",
    props: { children: "Plans and pricing | Texfolia" },
  });

  return (
    <main class="mx-auto max-w-5xl px-6 py-12">
      <a class="text-sm underline" href="/">
        Texfolia
      </a>
      <h1 class="mt-4 text-4xl font-semibold tracking-tight">
        Plans and pricing
      </h1>
      <div class="mt-8 grid gap-4 md:grid-cols-3">
        <For each={plans}>
          {(plan) => {
            const limits = publicPlanLimits[plan.key];
            return (
              <article class="border-border bg-background text-foreground grid content-start gap-4 rounded-lg border p-5">
                <h2 class="text-xl font-semibold">{plan.name}</h2>
                <p>
                  <strong class="text-3xl">${plan.monthlyUsd}</strong>
                  {plan.unit}
                </p>
                <p class="text-muted-foreground text-sm">{plan.details}</p>
                <dl class="grid grid-cols-[auto_1fr] gap-2 text-sm">
                  <dt>Source file</dt>
                  <dd>{limits.sourceFileBytes / mebibyte} MiB</dd>
                  <dt>Project</dt>
                  <dd>{limits.sourceProjectBytes / mebibyte} MiB</dd>
                  <dt>Collaborators</dt>
                  <dd>{limits.collaborators ?? "No count limit"}</dd>
                  <dt>Compile timeout</dt>
                  <dd>{limits.compileTimeoutMs / 1000} seconds</dd>
                </dl>
                <a
                  class="primary"
                  href={
                    plan.key === "free"
                      ? "/projects"
                      : `/settings/billing?plan=${plan.key}`
                  }
                >
                  {plan.key === "free" ? "Get started" : `Choose ${plan.name}`}
                </a>
              </article>
            );
          }}
        </For>
      </div>
      <p class="text-muted-foreground mt-6 text-sm">
        AI use on Pro and Team is billed separately at model cost plus 20%.
      </p>
    </main>
  );
}
