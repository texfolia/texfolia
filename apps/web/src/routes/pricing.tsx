import { createFileRoute, Link } from "@tanstack/react-router";
import {
  freePlan,
  mebibyte,
  paidPlans,
  type ProductPlan,
  publicPlanLimits,
} from "@texfolia/contracts/plans";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@texfolia/ui/components/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@texfolia/ui/components/table";

import { Page } from "#/components/page";
import { pageHead } from "#/lib/head";
import { linkButton } from "#/lib/link-button";

function storagePolicy(plan: ProductPlan) {
  const limits = publicPlanLimits[plan];
  return [
    limits.sourceFileBytes / mebibyte,
    limits.sourceProjectBytes / mebibyte,
  ];
}

function collaboratorPolicy(plan: ProductPlan) {
  const limit = publicPlanLimits[plan].collaborators;
  return limit === null ? "No count limit" : String(limit);
}

function compileTimeout(plan: ProductPlan) {
  const seconds = publicPlanLimits[plan].compileTimeoutMs / 1000;
  return seconds >= 60 && seconds % 60 === 0
    ? `${seconds / 60} minutes`
    : `${seconds} seconds`;
}

function limitFeatures(plan: ProductPlan) {
  const [file, project] = storagePolicy(plan);
  const limit = publicPlanLimits[plan].collaborators;
  return [
    "Unlimited projects",
    limit === null
      ? "Unlimited collaborators"
      : `Up to ${limit} collaborators per project`,
    `${file} MiB per source file, ${project} MiB per project`,
    `Compile timeout of ${compileTimeout(plan)}`,
  ];
}

const plans = [
  {
    name: freePlan.name,
    description: "For learning LaTeX and writing together.",
    price: freePlan.monthlyUsd,
    priceUnit: "",
    primary: false,
    buttonText: "Get started for free",
    link: { to: "/projects" as const },
    features: [
      ...limitFeatures("free"),
      "GitHub and GitLab integration",
      "No AI agent",
    ],
  },
  {
    name: paidPlans.pro.name,
    description:
      "For longer compiles and an AI agent that edits LaTeX, checks builds, and looks up citations.",
    price: paidPlans.pro.monthlyUsd,
    priceUnit: "/month",
    primary: true,
    buttonText: "Upgrade to Pro",
    link: {
      to: "/settings/billing" as const,
      search: { plan: "pro" as const },
    },
    features: [
      ...limitFeatures("pro"),
      "GitHub and GitLab integration",
      "AI agent, billed separately at model cost + 20%",
      "Monthly metered AI billing with a per-user spend cap",
    ],
  },
  {
    name: paidPlans.team.name,
    description: "Pro for your organization's projects, on one shared bill.",
    price: paidPlans.team.monthlyUsd,
    priceUnit: "/user/month",
    primary: false,
    buttonText: "Upgrade to Team",
    link: {
      to: "/settings/billing" as const,
      search: { plan: "team" as const },
    },
    features: [
      "Pro compiles for every member, in any project",
      ...limitFeatures("team"),
      "GitHub and GitLab integration",
      "AI agent in organization projects, billed separately at model cost + 20%",
      "Monthly metered AI billing with per-user and organization spend caps",
      "Shared billing; seats follow membership",
    ],
  },
];

const comparison = [
  ["Projects", "No count limit", "No count limit", "No count limit"],
  [
    "Collaborators per project",
    ...(["free", "pro", "team"] as const).map(collaboratorPolicy),
  ],
  [
    "Source storage",
    ...(["free", "pro", "team"] as const).map((plan) => {
      const [file, project] = storagePolicy(plan);
      return `${file} MiB per source file, ${project} MiB per project`;
    }),
  ],
  [
    "Git version history",
    "GitHub and GitLab integration",
    "GitHub and GitLab integration",
    "GitHub and GitLab integration",
  ],
  [
    "Compile timeout",
    ...(["free", "pro", "team"] as const).map(compileTimeout),
  ],
  [
    "AI agent",
    "Not included",
    "Model cost + 20%",
    "Organization projects; model cost + 20%",
  ],
  [
    "AI billing",
    "Not available",
    "Metered; invoiced monthly",
    "Metered; shared monthly invoice",
  ],
  [
    "AI spend cap",
    "Not available",
    "Per user; default $20/month (pre-tax)",
    "Per user, default $20/month; organization, default $100/month (pre-tax)",
  ],
  [
    "Subscription billing",
    "Free",
    "Personal",
    "$20/user/month; shared organization bill",
  ],
] as const;

function Pricing() {
  return (
    <Page>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl scroll-mt-(--site-header-height) px-6 py-16 sm:px-8 sm:py-24"
      >
        <h1 className="font-heading text-5xl font-semibold tracking-tight sm:text-6xl">
          Space to do your best work.
        </h1>
        <p className="text-muted-foreground mt-6 max-w-xl text-lg leading-relaxed">
          Choose the plan that's right for you and your team.
        </p>
        <div className="mt-14 grid gap-5 md:grid-cols-3">
          {plans.map((plan) => (
            <article key={plan.name}>
              <Card className="h-full [--card-spacing:--spacing(6)]">
                <CardHeader className="gap-4">
                  <CardTitle className="text-xl font-semibold">
                    <h2>{plan.name}</h2>
                  </CardTitle>
                  <CardDescription className="min-h-12 text-base leading-6">
                    <p>{plan.description}</p>
                  </CardDescription>
                  <p className="text-5xl font-medium tracking-tight tabular-nums">
                    ${plan.price}
                    {plan.priceUnit && (
                      <span className="text-muted-foreground ml-1 text-sm font-normal tracking-normal">
                        {plan.priceUnit}
                      </span>
                    )}
                  </p>
                </CardHeader>
                <CardContent>
                  <Link
                    {...plan.link}
                    className={linkButton({
                      variant: plan.primary ? "default" : "outline",
                      size: "lg",
                      className: "w-full",
                    })}
                  >
                    {plan.buttonText}
                  </Link>
                </CardContent>
                <CardContent className="mt-auto">
                  <ul className="flex flex-col gap-4">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-3">
                        <span
                          className="text-muted-foreground mt-0.5"
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                        {feature}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </article>
          ))}
        </div>
        <p className="text-muted-foreground mt-5 text-sm">
          Prices are in USD, excluding applicable tax. AI usage is extra,
          reported to Stripe after each run and invoiced monthly. The launch
          markup is 20%; each user can adjust their monthly AI spend cap
          (pre-tax), including setting it to $0 to pause AI. Applicable tax is
          calculated at checkout and on invoices.
        </p>
        <section className="mt-12">
          <Card className="[--card-spacing:--spacing(6)]">
            <CardContent>
              <h2 className="mb-4 text-xl font-semibold">Compare plans</h2>
              <p className="text-muted-foreground mb-4 text-sm md:hidden">
                Scroll horizontally to compare all plans.
              </p>
              <Table className="min-w-3xl" aria-label="Plan comparison">
                <TableCaption className="text-left">
                  Plan limits apply equally to personal and organization
                  projects. Compilation is subject to fair use.
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Feature</TableHead>
                    <TableHead>Free</TableHead>
                    <TableHead>Pro</TableHead>
                    <TableHead>Team</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {comparison.map(([feature, ...values]) => (
                    <TableRow key={feature}>
                      <TableHead scope="row" className="py-3 whitespace-normal">
                        {feature}
                      </TableHead>
                      {values.map((value, index) => (
                        <TableCell
                          key={index}
                          className="py-3 whitespace-normal"
                        >
                          {value}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </section>
        <p className="text-muted-foreground mt-8 text-sm">
          Compilation on every plan is subject to{" "}
          <Link to="/terms" className="underline underline-offset-4">
            fair use
          </Link>
          .
        </p>
      </main>
    </Page>
  );
}

export const Route = createFileRoute("/pricing")({
  head: () => pageHead({ title: "Pricing | Texfolia" }),
  component: Pricing,
});
