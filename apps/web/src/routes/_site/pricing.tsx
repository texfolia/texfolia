import { Tick02Icon } from "@hugeicons/core-free-icons";
import { createFileRoute } from "@tanstack/react-router";

import { PathLink } from "#components/path-link.tsx";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#components/ui/accordion.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "#components/ui/card.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { planList } from "#lib/billing/plan-list.ts";
import {
  aiMarkupPercent,
  compileNanosPerHour,
  formatUsdFromNanos,
} from "#lib/billing/pricing.ts";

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
              <Card
                key={plan.name}
                className={plan.featured ? "border-primary" : undefined}
              >
                <CardHeader>
                  <CardTitle>
                    <h2>{plan.name}</h2>
                  </CardTitle>
                </CardHeader>
                <CardContent>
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
                        <Icon
                          icon={Tick02Icon}
                          className="text-foreground mt-0.5 size-4 shrink-0"
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
                <CardFooter className="mt-auto">
                  <Button
                    render={<PathLink href={plan.href} />}
                    variant={plan.featured ? "default" : "outline"}
                    size="lg"
                    className="w-full"
                  >
                    {plan.cta}
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
          <div className="mt-14">
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Frequently asked questions</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Accordion>
                  {faqs.map((faq) => (
                    <AccordionItem key={faq.value} value={faq.value}>
                      <AccordionTrigger>{faq.title}</AccordionTrigger>
                      <AccordionContent>{faq.content}</AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
