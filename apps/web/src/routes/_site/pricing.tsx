import { createFileRoute } from "@tanstack/react-router";
import * as v from "valibot";

import { PlanCards } from "#components/pricing/plan-cards.tsx";
import { PlanTable } from "#components/pricing/plan-table.tsx";
import { PricingQuestions } from "#components/pricing/pricing-questions.tsx";
import { billingIntervals } from "#lib/billing/pricing.ts";

export const Route = createFileRoute("/_site/pricing")({
  validateSearch: v.object({
    interval: v.optional(v.fallback(v.picklist(billingIntervals), "year")),
  }),
  head: () => ({
    meta: [
      { title: "Pricing | Texfolia" },
      {
        name: "description",
        content:
          "Write together for free. Upgrade when you need more room, compile time or AI.",
      },
    ],
  }),
  component: PricingPage,
});

function PricingPage() {
  const { interval = "year" } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <div className="mx-auto w-[min(74rem,100%-clamp(2rem,7vw,6rem))] pt-14 pb-24 sm:pt-20 lg:pb-36">
      <h1 className="text-5xl leading-none font-medium tracking-[-0.03em]">
        Pricing
      </h1>
      <PlanCards
        interval={interval}
        onIntervalChange={(interval) =>
          navigate({
            search: { interval },
            replace: true,
            resetScroll: false,
          })
        }
      />
      <PlanTable interval={interval} />
      <PricingQuestions />
    </div>
  );
}
