import type { ReactNode } from "react";

import { Page } from "./page";

export function WorkflowPage({
  label,
  title,
  description,
  actions,
  workflow,
  steps,
  children,
}: {
  label: string;
  title: string;
  description: string;
  actions: ReactNode;
  workflow: string;
  steps: readonly { title: string; description: string }[];
  children?: ReactNode;
}) {
  return (
    <Page>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-7xl scroll-mt-(--site-header-height) flex-col gap-12 px-5 py-14 sm:gap-16 sm:px-8 sm:py-20 lg:py-28"
      >
        <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16 xl:gap-24">
          <div className="flex flex-col items-start gap-5 sm:gap-6">
            <p className="text-muted-foreground text-sm font-medium">{label}</p>
            <h1 className="max-w-[14em] text-[clamp(2.5rem,5vw,4.5rem)] leading-[1.02] font-medium tracking-[-0.032em] text-balance">
              {title}
            </h1>
            <p className="text-muted-foreground max-w-xl text-lg leading-7 text-pretty">
              {description}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {actions}
            </div>
          </div>
          <section
            aria-labelledby="workflow-heading"
            className="border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8"
          >
            <h2
              id="workflow-heading"
              className="text-xl font-medium tracking-tight"
            >
              {workflow}
            </h2>
            <ol className="divide-border mt-1 list-decimal divide-y pl-5">
              {steps.map((step) => (
                <li
                  key={step.title}
                  className="text-muted-foreground py-4 pl-2 marker:text-sm marker:tabular-nums last:pb-0"
                >
                  <div className="flex flex-col gap-1">
                    <h3 className="text-foreground font-medium">
                      {step.title}
                    </h3>
                    <p className="text-sm leading-6 text-pretty">
                      {step.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
        {children}
      </main>
    </Page>
  );
}
