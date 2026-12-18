import { ArrowUpRight, Check, Minus } from "@lucide/solid";
import { useHead } from "@solidjs/web";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/solid/accordion";
import { For, Match, Show, Switch } from "solid-js";

import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { Container } from "~/components/site-section";
import { Button } from "~/components/ui/button";
import {
  aiMarkup,
  mebibyte,
  plans,
  usagePrices,
  type Plan,
} from "~/lib/billing/plans";

import styles from "~/components/pricing.module.css";
import marketing from "~/components/site.module.css";

const tokens = new Intl.NumberFormat("en", { notation: "compact" });
const usd = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 3,
});
const mib = (bytes: number) => `${bytes / mebibyte} MiB`;
const formatHours = (hours: number, perSeat = false) =>
  `${hours} ${hours === 1 ? "hr" : "hrs"}/mo${perSeat ? " per seat" : ""}`;
const formatTimeout = (ms: number) =>
  ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms / 1000} sec`;

const offers = [
  {
    plan: plans.free,
    unit: "per month",
    featured: false,
    summary:
      "Write and compile LaTeX papers with real-time coediting and Git sync.",
    action: { label: "Start free", href: "/projects" },
    featuresIntro: "Includes:",
    features: [
      `Up to ${plans.free.limits.collaborators} collaborators per project`,
      `${formatHours(plans.free.limits.included.compileHours)} cloud TeX Live builds`,
      "pdfLaTeX, XeLaTeX, and LuaLaTeX",
      "GitHub and GitLab sync",
      "Read-only share links",
      "Connect external agents via MCP",
    ],
  },
  {
    plan: plans.pro,
    unit: "per month",
    featured: true,
    summary:
      "Built-in AI editing, priority five-minute builds, and room for large papers.",
    action: {
      label: `Choose ${plans.pro.title}`,
      href: `/settings/billing?plan=${plans.pro.name}`,
    },
    featuresIntro: "Everything in Free, plus:",
    features: [
      "Unlimited collaborators",
      `${formatHours(plans.pro.limits.included.compileHours)} priority builds (${formatTimeout(plans.pro.limits.compile.timeoutMs)} timeout)`,
      `${tokens.format(plans.pro.limits.included.aiTokens)} AI tokens/mo for in-editor review`,
      `${plans.pro.limits.included.storageGbMonths} GB storage & ${mib(plans.pro.limits.sourceProjectBytes)} project size`,
      "No build queue rate limits",
    ],
  },
  {
    plan: plans.team,
    unit: "per seat / month",
    featured: false,
    summary:
      "Shared billing, pooled compute and AI credits, and role-based access for your lab.",
    action: {
      label: `Choose ${plans.team.title}`,
      href: `/settings/billing?plan=${plans.team.name}`,
    },
    featuresIntro: "Everything in Pro, plus:",
    features: [
      `${formatHours(plans.team.limits.included.compileHours)} pooled compile time per seat`,
      `${tokens.format(plans.team.limits.included.aiTokens)} pooled AI tokens/mo per seat`,
      `${plans.team.limits.included.storageGbMonths} GB pooled storage per seat`,
      "Organization workspaces & role permissions",
      "Single invoice & shared prepaid credit",
    ],
  },
] as const;

type CellValue = string | boolean;

type ComparisonGroup = {
  heading: string;
  rows: readonly {
    label: string;
    value: (plan: Plan) => CellValue;
  }[];
};

const comparisonGroups: readonly ComparisonGroup[] = [
  {
    heading: "Compilation & storage",
    rows: [
      {
        label: "Included compile time",
        value: (p) =>
          formatHours(p.limits.included.compileHours, p.name === "team"),
      },
      {
        label: "Time per build",
        value: (p) => formatTimeout(p.limits.compile.timeoutMs),
      },
      {
        label: "Priority build workers",
        value: (p) => p.limits.compile.priority > 0,
      },
      {
        label: "pdfLaTeX, XeLaTeX & LuaLaTeX",
        value: () => true,
      },
      {
        label: "Included storage",
        value: (p) =>
          `${p.limits.included.storageGbMonths} GB${p.name === "team" ? " per seat" : ""}`,
      },
      {
        label: "Max project size",
        value: (p) => mib(p.limits.sourceProjectBytes),
      },
      {
        label: "Max single file size",
        value: (p) => mib(p.limits.sourceFileBytes),
      },
    ],
  },
  {
    heading: "Collaboration & AI",
    rows: [
      {
        label: "Collaborators per project",
        value: (p) => p.limits.collaborators?.toString() ?? "Unlimited",
      },
      {
        label: "Real-time coediting & comments",
        value: () => true,
      },
      {
        label: "GitHub & GitLab sync",
        value: () => true,
      },
      {
        label: "Read-only share links",
        value: () => true,
      },
      {
        label: "External agents via MCP",
        value: () => true,
      },
      {
        label: "Included AI tokens",
        value: (p) =>
          p.limits.included.aiTokens > 0
            ? `${tokens.format(p.limits.included.aiTokens)}/mo${p.name === "team" ? " per seat" : ""}`
            : false,
      },
    ],
  },
  {
    heading: "Organizations & billing",
    rows: [
      {
        label: "Organization workspaces",
        value: (p) => p.name === "team",
      },
      {
        label: "Pooled compile, storage & AI allowances",
        value: (p) => p.name === "team",
      },
      {
        label: "Role-based access permissions",
        value: (p) => p.name === "team",
      },
      {
        label: "Single invoice",
        value: (p) => p.name === "team",
      },
    ],
  },
];

const planList: readonly Plan[] = [plans.free, plans.pro, plans.team];

const faqs = [
  {
    value: "overages",
    question: "How is usage beyond my monthly allowance billed?",
    answer: `Extra usage draws on prepaid credit so you never receive a surprise invoice. Storage past your plan allowance costs ${usd.format(usagePrices.storagePerGbMonthUsd)} per GB-month, extra compile compute costs ${usd.format(usagePrices.compilePerHourUsd)} per hour, and additional AI usage is billed at model cost plus ${Math.round((aiMarkup - 1) * 100)}%.`,
  },
  {
    value: "team-pool",
    question: "How do Team seat allowances work?",
    answer:
      "Every seat on a Team plan contributes its compile hours, storage, and AI token allowance into one shared organization pool managed under a single invoice.",
  },
  {
    value: "engines",
    question: "Which TeX Live engines are supported?",
    answer:
      "Every plan can compile with pdfLaTeX, XeLaTeX, and LuaLaTeX. Pro and Team plans run on priority workers with up to five minutes per build.",
  },
  {
    value: "open-source",
    question: "Do the CLI, linter, and language server require a paid plan?",
    answer:
      "No. The texfolia CLI, @texfolia/lint, @texfolia/fmt, @texfolia/latex, and @texfolia/synctex packages are MIT-licensed and run locally with no account or server dependency.",
  },
] as const;

function ComparisonCell(props: { value: CellValue; planName: string }) {
  return (
    <Switch>
      <Match when={props.value === true}>
        <Check
          class={styles.checkIcon}
          aria-label={`Included in ${props.planName}`}
        />
      </Match>
      <Match when={props.value === false}>
        <Minus
          class={styles.dashIcon}
          aria-label={`Not included in ${props.planName}`}
        />
      </Match>
      <Match when={typeof props.value === "string"}>{props.value}</Match>
    </Switch>
  );
}

export default function Pricing() {
  useHead([
    {
      tag: "title",
      props: { children: "Pricing | Texfolia" },
    },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Simple plans for solo researchers and labs writing LaTeX papers with coauthors and AI agents.",
      },
    },
  ]);

  return (
    <>
      <SiteHeader />
      <main id="main" class={marketing.site}>
        <div class={marketing.hero}>
          <Container>
            <header class="max-w-2xl">
              <h1 class={marketing.heroTitle}>
                Simple plans for every stage of research.
              </h1>
              <p class={marketing.heroSubtitle}>
                Start free with your coauthors. Upgrade when you need built-in
                AI editing, priority builds, or pooled allowances for your lab.
              </p>
            </header>

            <ul class="mt-12 grid gap-5 lg:grid-cols-3">
              <For each={offers}>
                {(offer) => (
                  <li class="min-w-0">
                    <div
                      class={[
                        styles.planCard,
                        offer.featured && styles.planFeatured,
                      ]}
                    >
                      <header>
                        <div class="flex items-center justify-between gap-2">
                          <h2 class="text-foreground text-base font-medium">
                            {offer.plan.title}
                          </h2>
                          <Show when={offer.featured}>
                            <span class="text-foreground rounded-full border border-white/[0.12] bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-medium">
                              Recommended
                            </span>
                          </Show>
                        </div>

                        <p class="mt-4 flex items-baseline gap-1.5 tabular-nums">
                          <span class="text-foreground text-4xl font-medium tracking-[-0.03em]">
                            ${offer.plan.monthlyUsd}
                          </span>
                          <span class="text-muted-foreground text-xs">
                            {offer.unit}
                          </span>
                        </p>

                        <p class="text-muted-foreground mt-3 min-h-[2.75rem] text-sm leading-relaxed text-pretty">
                          {offer.summary}
                        </p>
                      </header>

                      <Button
                        variant={offer.featured ? "default" : "secondary"}
                        size="lg"
                        class="mt-6 h-10 w-full"
                        render={(props) => (
                          <a {...props} href={offer.action.href}>
                            {props.children}
                          </a>
                        )}
                      >
                        {offer.action.label}
                      </Button>

                      <p class="text-muted-foreground mt-6 text-xs font-medium">
                        {offer.featuresIntro}
                      </p>
                      <ul class={[styles.featureList, "mt-3 border-t-0 pt-0"]}>
                        <For each={offer.features}>
                          {(feature) => (
                            <li>
                              <Check aria-hidden="true" />
                              <span>{feature}</span>
                            </li>
                          )}
                        </For>
                      </ul>
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Container>
        </div>

        <section class="border-t border-white/[0.06] py-20 lg:py-28">
          <Container>
            <header class="mb-10 max-w-2xl sm:mb-12">
              <h2 class={marketing.sectionTitle}>Compare plans</h2>
              <p class={marketing.sectionLead}>
                Exact limits and features across Free, Pro, and Team.
              </p>
            </header>

            <div class={styles.compareWrap}>
              <table class={styles.compareTable}>
                <thead>
                  <tr>
                    <th scope="col">Feature</th>
                    <For each={planList}>
                      {(plan) => (
                        <th scope="col">
                          <div class="flex items-baseline gap-1.5">
                            <span class="text-foreground text-sm font-medium">
                              {plan.title}
                            </span>
                            <span class="text-muted-foreground font-mono text-xs font-normal">
                              ${plan.monthlyUsd}
                              {plan.name === "team" ? "/seat" : "/mo"}
                            </span>
                          </div>
                        </th>
                      )}
                    </For>
                  </tr>
                </thead>
                <tbody>
                  <For each={comparisonGroups}>
                    {(group) => (
                      <>
                        <tr class={styles.groupRow}>
                          <th scope="colgroup" colspan={4}>
                            {group.heading}
                          </th>
                        </tr>
                        <For each={group.rows}>
                          {(row) => (
                            <tr>
                              <th scope="row">{row.label}</th>
                              <For each={planList}>
                                {(plan) => (
                                  <td>
                                    <ComparisonCell
                                      value={row.value(plan)}
                                      planName={plan.title}
                                    />
                                  </td>
                                )}
                              </For>
                            </tr>
                          )}
                        </For>
                      </>
                    )}
                  </For>
                </tbody>
              </table>
            </div>

            <div class="mt-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div class="max-w-2xl">
                <h3 class="text-foreground text-sm font-medium">
                  Transparent prepaid overages
                </h3>
                <p class="text-muted-foreground mt-1.5 text-sm leading-relaxed text-pretty">
                  Extra usage draws on prepaid credit at cost:{" "}
                  <span class="text-foreground font-mono text-xs">
                    {usd.format(usagePrices.storagePerGbMonthUsd)}/GB-mo
                  </span>{" "}
                  for storage,{" "}
                  <span class="text-foreground font-mono text-xs">
                    {usd.format(usagePrices.compilePerHourUsd)}/hr
                  </span>{" "}
                  for compile time, and model price plus{" "}
                  <span class="text-foreground font-mono text-xs">
                    {Math.round((aiMarkup - 1) * 100)}%
                  </span>{" "}
                  for additional AI usage.
                </p>
              </div>
              <a
                href="https://docs.texfolia.com/billing/"
                class={[marketing.textLink, "shrink-0"]}
              >
                Billing docs
                <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </Container>
        </section>

        <section class="border-t border-white/[0.06] py-20 lg:py-28">
          <Container>
            <div class="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
              <div>
                <h2 class={marketing.sectionTitle}>Common questions</h2>
                <p class={[marketing.sectionSubtitle, "mt-3"]}>
                  Clear answers on allowances, TeX Live engines, and open-source
                  tooling.
                </p>
              </div>
              <Accordion
                class={styles.faq}
                aria-label="Frequently asked questions"
                hiddenUntilFound
                defaultValue={["overages"]}
              >
                <For each={faqs}>
                  {(item) => (
                    <AccordionItem value={item.value}>
                      <AccordionHeader>
                        <AccordionTrigger>{item.question}</AccordionTrigger>
                      </AccordionHeader>
                      <AccordionPanel>
                        <p class="text-muted-foreground max-w-[62ch] pb-5 text-sm leading-relaxed text-pretty">
                          {item.answer}
                        </p>
                      </AccordionPanel>
                    </AccordionItem>
                  )}
                </For>
              </Accordion>
            </div>
          </Container>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
