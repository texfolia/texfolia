import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@texfolia/ui/components/code-block";
import type { ReactNode } from "react";

import { Page } from "./page";

/** Underlined inline link, for links inside running text. */
export const textLink =
  "rounded-sm underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current";

/** Marketing page with a heading, a one-paragraph lead, and sections. */
export function ContentPage({
  title,
  lead,
  children,
}: {
  title: string;
  lead: ReactNode;
  children: ReactNode;
}) {
  return (
    <Page>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl scroll-mt-(--site-header-height) px-5 pt-16 pb-16 sm:px-8 sm:pt-24 sm:pb-24"
      >
        <div className="flex max-w-3xl flex-col gap-5 pb-12 sm:pb-16">
          <h1 className="text-[clamp(2.25rem,5vw,3.5rem)] leading-[1.05] font-medium tracking-[-0.03em] text-balance">
            {title}
          </h1>
          <p className="text-muted-foreground text-lg leading-7 text-pretty">
            {lead}
          </p>
        </div>
        {children}
      </main>
    </Page>
  );
}

/** A titled section: heading on the left from `lg`, content on the right. */
export function ContentSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="grid scroll-mt-(--site-header-height) gap-6 border-t py-10 sm:py-14 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-12"
    >
      <div className="flex flex-col gap-2">
        <h2
          id={`${id}-heading`}
          className="text-xl font-medium tracking-tight text-balance"
        >
          {title}
        </h2>
        {description && (
          <p className="text-muted-foreground text-sm leading-6 text-pretty">
            {description}
          </p>
        )}
      </div>
      <div className="[&_:not(pre)>code]:bg-muted flex min-w-0 flex-col gap-6 leading-7 [&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.875em]">
        {children}
      </div>
    </section>
  );
}

/** A shell command or other snippet, with a copy button. */
export function CopyableCode({
  code,
  label,
  wrap,
}: {
  code: string;
  label: string;
  wrap?: boolean;
}) {
  return (
    <CodeBlock>
      <CodeBlockActions>
        {/* The button announces "Copied" through its own live region. */}
        <CodeBlockCopyButton value={code} aria-label={`Copy ${label}`} />
      </CodeBlockActions>
      <CodeBlockContent aria-label={label} className="pe-14" wrap={wrap}>
        {code}
      </CodeBlockContent>
    </CodeBlock>
  );
}
