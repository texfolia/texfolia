import { IconArrowRight } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { freePlan, paidPlans } from "@texfolia/contracts/plans";

const plans = [
  {
    plan: freePlan,
    unit: "",
    description: "Live collaboration, comments, and a linked Git repository.",
  },
  {
    plan: paidPlans.pro,
    unit: "/ month",
    description: "Longer compiles and the built-in AI agent.",
  },
  {
    plan: paidPlans.team,
    unit: "/ member / month",
    description:
      "Organization projects, team access, and one bill for every seat.",
  },
];

const headingClass =
  "text-[clamp(2rem,4vw,3rem)] leading-[1.05] font-medium tracking-[-0.028em]";

export function Plans() {
  return (
    <section aria-labelledby="plans-heading" className="border-t">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-12 px-5 py-20 sm:gap-16 sm:px-8 sm:py-28 lg:py-32">
        <div className="grid gap-x-16 gap-y-5 lg:grid-cols-2">
          <h2 id="plans-heading" className={headingClass}>
            Free to start,
            <br />
            <span className="text-muted-foreground">priced for your team</span>
          </h2>
          <div className="flex max-w-[30rem] flex-col items-start gap-4 lg:pt-2">
            <p className="text-base leading-7 text-pretty sm:text-lg sm:leading-7">
              Every plan includes live collaboration and Git. Prices are in USD
              before tax, and AI usage is billed separately.
            </p>
            <Link
              to="/pricing"
              className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
            >
              Compare plans
              <IconArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
        <dl className="grid gap-y-10 border-t pt-10 sm:grid-cols-3 sm:divide-x">
          {plans.map(({ plan, unit, description }) => (
            <div
              key={plan.name}
              className="flex flex-col gap-3 sm:px-6 sm:first:pl-0"
            >
              <dt className="text-sm font-medium">{plan.name}</dt>
              <dd className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-4xl font-medium tracking-[-0.03em] tabular-nums">
                  ${plan.monthlyUsd}
                </span>
                <span className="text-muted-foreground text-sm">{unit}</span>
              </dd>
              <dd className="text-muted-foreground max-w-[18rem] text-sm leading-6">
                {description}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
