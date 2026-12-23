import { createFileRoute } from "@tanstack/react-router";
import { Check } from "lucide-react";

import { compileNanosPerHour } from "#lib/billing/pricing.ts";
import { PathLink } from "#lib/components/path-link.tsx";
import * as Accordion from "#lib/components/ui/accordion.tsx";
import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import * as Frame from "#lib/components/ui/frame.tsx";
import { formatUsdFromNanos } from "#lib/usage-summary.ts";

const compileOverageRate = formatUsdFromNanos(Number(compileNanosPerHour));

export const Route = createFileRoute("/_site/pricing")({
  head: () => ({ meta: [{ title: "Pricing | Texfolia" }] }),
  component: PricingPage,
});

const plans = [
  {
    name: "Free",
    price: "$0",
    unit: "",
    badge: null,
    featured: false,
    cta: "Get started",
    href: "/projects",
    features: [
      "Unlimited LaTeX projects",
      "Real-time collaboration",
      "pdfLaTeX, XeLaTeX, LuaLaTeX",
    ],
  },
  {
    name: "Pro",
    price: "$15",
    unit: "/mo",
    badge: "Popular",
    featured: true,
    cta: "Upgrade to Pro",
    href: "/settings/billing",
    features: [
      "Priority compile queue & 5-min timeout",
      "Git sync",
      "Managed AI assistant credits",
    ],
  },
  {
    name: "Team",
    price: "$20",
    unit: "/user/mo",
    badge: null,
    featured: false,
    cta: "Create team",
    href: "/settings/billing",
    features: [
      "Shared organizations & teams",
      "Centralized billing & seat management",
      "Role-based project permissions",
    ],
  },
] as const;

const faqs = [
  {
    value: "engines",
    title: "Which LaTeX engines are included?",
    content:
      "Every plan includes pdfLaTeX, XeLaTeX, and LuaLaTeX with a full managed TeX Live installation.",
  },
  {
    value: "overage",
    title: "What happens if I exceed included compile time?",
    content: `Extra compile time is billed at ${compileOverageRate}/hr from your prepaid credit balance, and you can set a monthly usage limit in settings.`,
  },
  {
    value: "mcp",
    title: "Can I connect my own AI agent?",
    content:
      "Yes. Connect Claude, Cursor, or Codex via our MCP server and control exactly which projects they can access.",
  },
];

function PricingPage() {
  return (
    <>
      <div className="py-18 lg:py-24">
        <div className="mx-auto w-full max-w-6xl px-5">
          <header className="mb-10 flex max-w-2xl flex-col gap-2">
            <h1 className="text-3xl font-semibold tracking-tight">
              Simple, predictable pricing
            </h1>
            <p className="text-muted-foreground text-[0.9375rem]">
              Start free and upgrade when your research group grows.
            </p>
          </header>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {plans.map((plan) => (
              <Card.Root
                key={plan.name}
                className={plan.featured ? "border-primary" : undefined}
              >
                <Card.Header>
                  <Card.Title>{plan.name}</Card.Title>
                  {plan.badge && (
                    <Card.Action>
                      <Badge variant="default">{plan.badge}</Badge>
                    </Card.Action>
                  )}
                </Card.Header>
                <Card.Content>
                  <div className="text-3xl font-semibold tracking-tight tabular-nums">
                    {plan.price}
                    {plan.unit && (
                      <span className="text-muted-foreground text-[0.8125rem] font-normal">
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
                <Card.Footer>
                  <Button
                    render={<PathLink href={plan.href} />}
                    variant={plan.featured ? "default" : "outline"}
                    size="sm"
                    className="w-full"
                  >
                    {plan.cta}
                  </Button>
                </Card.Footer>
              </Card.Root>
            ))}
          </div>
          <div className="mt-14 max-w-2xl">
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
