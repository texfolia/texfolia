import { IconArrowRight, IconPlus } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { freePlan, paidPlans } from "@texfolia/contracts/plans";

const plans = [
  {
    plan: freePlan,
    unit: "",
    description: "Real-time collaboration and linked Git.",
  },
  {
    plan: paidPlans.pro,
    unit: "/ month",
    description: "Longer compiles and access to the AI agent.",
  },
  {
    plan: paidPlans.team,
    unit: "/ member / month",
    description: "Organization projects, teams and shared billing.",
  },
];

const questions = [
  {
    question: "Can I bring a project from Overleaf?",
    answer:
      "Yes. Download your project’s source from Overleaf, unzip it, then upload the files or folder as a new Texfolia project. If your source is already on GitHub or GitLab.com, import the repository instead.",
  },
  {
    question: "Can we keep control of our source files?",
    answer:
      "Yes. Keep your source in a GitHub or GitLab.com repository your team controls. Your Git host keeps the history, and you can download the project’s source files as a ZIP even without linking a repository.",
  },
  {
    question: "What can the AI agent read or change?",
    answer:
      "The agent works within the current project and follows your permissions. With edit access it can change files and compile. It only changes Git when asked, and it can’t edit the scratchpad. You can review file edits in chat and revert changes that haven’t since been overwritten.",
  },
];

export function PlansAndQuestions() {
  return (
    <>
      <section aria-labelledby="plans-heading" className="bg-muted/45 border-y">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-5 py-16 sm:px-8 sm:py-22">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2
              id="plans-heading"
              className="font-serif text-3xl font-normal tracking-tight text-balance sm:text-4xl"
            >
              Plans for people and teams.
            </h2>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-sm text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
            >
              Compare plans{" "}
              <IconArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
          <dl className="bg-border grid gap-px overflow-hidden rounded-xl border sm:grid-cols-3">
            {plans.map(({ plan, unit, description }) => (
              <div
                key={plan.name}
                className="bg-background flex flex-col gap-2 px-5 py-5 sm:px-6"
              >
                <dt className="text-sm font-medium">{plan.name}</dt>
                <dd className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span className="text-2xl font-medium tracking-tight tabular-nums">
                    ${plan.monthlyUsd}
                  </span>
                  <span className="text-muted-foreground text-xs">{unit}</span>
                </dd>
                <dd className="text-muted-foreground text-sm leading-6">
                  {description}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-muted-foreground text-sm">
            Prices in USD before tax. AI usage is billed separately.
          </p>
        </div>
      </section>
      <section
        aria-labelledby="faq-heading"
        className="mx-auto grid w-full max-w-6xl gap-7 px-5 py-16 sm:px-8 sm:py-24 md:grid-cols-[1fr_1.65fr] md:gap-12"
      >
        <h2
          id="faq-heading"
          className="font-serif text-3xl font-normal tracking-tight sm:text-4xl"
        >
          Common questions.
        </h2>
        <div className="flex flex-col border-t">
          {questions.map(({ question, answer }) => (
            <details key={question} className="group border-b">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-5 py-4.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">
                {question}
                <IconPlus
                  aria-hidden="true"
                  className="size-4 shrink-0 group-open:rotate-45"
                />
              </summary>
              <p className="text-muted-foreground max-w-prose pr-6 pb-5 text-sm leading-6">
                {answer}
              </p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
