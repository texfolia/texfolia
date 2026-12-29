import { createFileRoute } from "@tanstack/react-router";
import { Check } from "lucide-react";

import { planList } from "#lib/billing/plan-list.ts";
import {
  aiMarkupPercent,
  compileNanosPerHour,
  formatUsdFromNanos,
} from "#lib/billing/pricing.ts";
import { PathLink } from "#lib/components/path-link.tsx";
import * as Accordion from "#lib/components/ui/accordion.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import * as Frame from "#lib/components/ui/frame.tsx";

const compileOverageRate = formatUsdFromNanos(Number(compileNanosPerHour));

export const Route = createFileRoute("/_site/pricing")({
  head: () => ({ meta: [{ title: "Pricing | Texfolia" }] }),
  component: PricingPage,
});

const faqs = [
  {
    value: "engines",
    title: "Which LaTeX engines are included?",
    content:
      "Every plan includes pdfLaTeX, XeLaTeX, and LuaLaTeX. You can choose a different engine for each project.",
  },
  {
    value: "overage",
    title: "What happens if I exceed included compile time?",
    content: `Extra compile time is billed at ${compileOverageRate}/hr from your prepaid credit balance, and you can set a monthly usage limit in settings.`,
  },
  {
    value: "agent",
    title: "How is the AI agent billed?",
    content: `Each request costs what the model’s provider charges, plus ${aiMarkupPercent}%. It uses your plan’s monthly credit first, then your prepaid credit. Free has no monthly credit, so it runs on prepaid credit alone.`,
  },
  {
    value: "mcp",
    title: "Can I connect my own AI agent?",
    content:
      "Yes. Connect your client through the MCP server. You can grant read-only access to your projects or allow the client to make changes too.",
  },
];

function PricingPage() {
  return (
    <>
      <div className="py-14 sm:py-20">
        <div className="mx-auto w-full max-w-6xl px-5">
          <header className="mb-10 flex max-w-xl flex-col gap-4">
            <h1 className="text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">
              Plans and pricing
            </h1>
            <p className="text-muted-foreground leading-relaxed text-pretty">
              All plans include real-time editing, GitHub and GitLab sync, and
              PDF compilation.
            </p>
          </header>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {planList.map((plan) => (
              <Card.Root
                key={plan.name}
                className={plan.featured ? "border-primary" : undefined}
              >
                <Card.Header>
                  <Card.Title>{plan.name}</Card.Title>
                </Card.Header>
                <Card.Content>
                  <div className="text-3xl font-semibold tracking-tight tabular-nums">
                    {plan.price}
                    {plan.unit && (
                      <span className="text-muted-foreground ml-1 text-sm font-normal tracking-normal">
                        {plan.unit}
                      </span>
                    )}
                  </div>
                  <ul className="text-muted-foreground mt-4 flex list-none flex-col gap-2 p-0 text-[0.8125rem]">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check
                          className="text-foreground mt-0.5 size-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </Card.Content>
                <Card.Footer className="mt-auto">
                  <Button
                    render={<PathLink href={plan.href} />}
                    variant={plan.featured ? "default" : "outline"}
                    className="w-full"
                  >
                    {plan.cta}
                  </Button>
                </Card.Footer>
              </Card.Root>
            ))}
          </div>
          <div className="mt-14">
            <Frame.Root>
              <Frame.Header>
                <Frame.Title>Frequently asked questions</Frame.Title>
              </Frame.Header>
              <Frame.Panel>
                <Accordion.Root>
                  {faqs.map((faq) => (
                    <Accordion.Item key={faq.value} value={faq.value}>
                      <Accordion.Header>
                        <Accordion.Trigger>{faq.title}</Accordion.Trigger>
                      </Accordion.Header>
                      <Accordion.Panel>{faq.content}</Accordion.Panel>
                    </Accordion.Item>
                  ))}
                </Accordion.Root>
              </Frame.Panel>
            </Frame.Root>
          </div>
        </div>
      </div>
    </>
  );
}
