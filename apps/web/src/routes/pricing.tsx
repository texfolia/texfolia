import { ArrowUpRight } from "@lucide/solid";
import { useHead } from "@solidjs/web";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/solid/accordion";
import { Separator } from "@ui-sdk/solid/separator";
import { For, Show } from "solid-js";

import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { Container } from "~/components/site-section";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  aiMarkup,
  mebibyte,
  plans,
  usagePrices,
  type PlanLimits,
} from "~/lib/billing/plans";

import styles from "~/components/pricing.module.css";
import marketing from "~/components/site.module.css";

const offers = [
  {
    plan: plans.free,
    unit: "per month",
    featured: false,
    summary:
      "Start writing together with real-time sync and instant cloud builds.",
    action: { label: "Open Texfolia", href: "/projects" },
  },
  {
    plan: plans.pro,
    unit: "per month",
    featured: true,
    summary:
      "Autonomous manuscript agent, priority five-minute builds, and room for large papers.",
    action: {
      label: `Choose ${plans.pro.title}`,
      href: `/settings/billing?plan=${plans.pro.name}`,
    },
  },
  {
    plan: plans.team,
    unit: "per seat / month",
    featured: false,
    summary:
      "Shared billing, pooled compute and AI credits, and unified access for your lab.",
    action: {
      label: `Choose ${plans.team.title}`,
      href: `/settings/billing?plan=${plans.team.name}`,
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
    value: (l) => l.collaborators?.toString() ?? "Unlimited",
  },
  {
    label: "Time per build",
    value: (l) =>
      l.compile.timeoutMs % 60_000 === 0
        ? `${l.compile.timeoutMs / 60_000} min`
        : `${l.compile.timeoutMs / 1000} sec`,
  },
];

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
          "Simple plans for solo researchers, labs, and autonomous manuscript workflows.",
      },
    },
  ]);

  return (
    <>
      <SiteHeader />
      <main id="main" class={marketing.site}>
        <div class={marketing.hero}>
          <Container>
            <header class="max-w-3xl">
              <h1 class={marketing.heroTitle}>
                Simple plans for every stage of research.
              </h1>
              <p class={marketing.heroSubtitle}>
                Begin free with your coauthors. Upgrade when your lab is ready
                for autonomous editing, priority builds, and pooled allowances.
              </p>
            </header>

            <ul class="mt-12 grid gap-5 lg:grid-cols-3">
              <For each={offers}>
                {(offer) => (
                  <li class="min-w-0">
                    <Card class="h-full">
                      <header class="flex-1">
                        <div class="flex items-center justify-between gap-2">
                          <h2 class="text-foreground text-base font-medium">
                            {offer.plan.title}
                          </h2>
                          <Show when={offer.featured}>
                            <span class="bg-foreground/10 rounded-full px-2.5 py-1 text-xs font-medium">
                              Recommended
                            </span>
                          </Show>
                        </div>
                        <p class="mt-3 flex items-baseline gap-1.5 tabular-nums">
                          <span class="text-foreground text-4xl font-medium tracking-[-0.04em]">
                            ${offer.plan.monthlyUsd}
                          </span>
                          <span class="text-muted-foreground text-xs">
                            {offer.unit}
                          </span>
                        </p>
                        <p class="text-muted-foreground mt-3 text-sm leading-relaxed text-pretty">
                          {offer.summary}
                        </p>
                      </header>

                      <Button
                        variant={offer.featured ? "default" : "secondary"}
                        size="lg"
                        class="h-10 w-full"
                        render={(props) => (
                          <a {...props} href={offer.action.href}>
                            {props.children}
                          </a>
                        )}
                      >
                        {offer.action.label}
                      </Button>

                      <dl class="divide-border divide-y text-sm tabular-nums">
                        <For each={rows}>
                          {(row) => (
                            <div class="flex items-center justify-between gap-3 py-2.5">
                              <dt class="text-muted-foreground">{row.label}</dt>
                              <dd class="text-foreground text-right font-mono text-xs">
                                {row.value(offer.plan.limits)}
                              </dd>
                            </div>
                          )}
                        </For>
                      </dl>
                    </Card>
                  </li>
                )}
              </For>
            </ul>

            <div class="border-border flex flex-col justify-between gap-4 pt-7 sm:flex-row sm:items-center">
              <div class="max-w-2xl">
                <h2 class="text-foreground text-sm font-medium">
                  Transparent prepaid overages
                </h2>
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
        </div>

        <Container class="pb-20 sm:pb-28">
          <Separator decorative class="mb-14" />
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
      </main>
      <SiteFooter />
    </>
  );
}
