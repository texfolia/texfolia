import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { planList } from "#lib/billing/plan-list.ts";
import { Button } from "#lib/components/ui/button.tsx";
import { cn } from "#lib/components/ui/cn.ts";

export const Route = createFileRoute("/_site/")({
  head: () => ({
    meta: [
      { title: "Texfolia | Where researchers and agents write together" },
      {
        name: "description",
        content:
          "Write papers with your coauthors in real time, ask an agent for help, and decide what makes it into the final PDF.",
      },
    ],
  }),
  component: HomePage,
});

const docs = "https://docs.texfolia.com";

/** The column that the header lines up with. */
const column = "mx-auto w-[min(74rem,100%-clamp(2rem,7vw,6rem))]";
/** Reaches past the column, so that text inside lines up with the headings. */
const panel =
  "border-border grid overflow-hidden rounded-2xl border max-md:divide-y lg:-mx-7";

/** Holds the place of a product visual until the editor's redesign is done. */
function Placeholder({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-placeholder=""
      className={cn("bg-muted aspect-3/2", className)}
    />
  );
}

function Heading({ children, rest }: { children: string; rest: string }) {
  return (
    <h2 className="text-[clamp(1.75rem,1.3rem+1.6vw,2.625rem)] leading-[1.12] font-medium tracking-[-0.035em] text-balance">
      {children} <span className="text-muted-foreground block">{rest}</span>
    </h2>
  );
}

function Section({
  id,
  title,
  rest,
  children,
}: {
  id?: string;
  title: string;
  rest: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={`${column} scroll-mt-14 py-14 sm:py-20 lg:py-24`}
    >
      <Heading rest={rest}>{title}</Heading>
      <div className="mt-10 lg:mt-16">{children}</div>
    </section>
  );
}

function DocsLink({ path, children }: { path: string; children: string }) {
  return (
    <a
      href={`${docs}/${path}`}
      className="decoration-border hover:decoration-foreground text-foreground text-[0.9375rem] font-medium underline underline-offset-[5px] transition-colors"
    >
      {children}
    </a>
  );
}

/** A visual with what it shows written underneath. */
function Cell({
  name,
  link,
  className,
  visualClassName,
  children,
}: {
  name: string;
  link?: [label: string, path: string];
  className?: string;
  visualClassName?: string;
  children: string;
}) {
  return (
    <div className={cn("border-border flex min-w-0 flex-col", className)}>
      <Placeholder className={visualClassName} />
      <div className="flex grow flex-col items-start gap-5 p-5 sm:p-7">
        <p className="text-muted-foreground max-w-[34rem] text-[1.0625rem] leading-normal tracking-[-0.012em] text-pretty">
          <strong className="text-foreground font-medium">{name}.</strong>{" "}
          {children}
        </p>
        {link && (
          <div className="mt-auto">
            <DocsLink path={link[1]}>{link[0]}</DocsLink>
          </div>
        )}
      </div>
    </div>
  );
}

const steps = [
  ["Start", "Open a blank project, or bring in the files you already have."],
  ["Draft", "Write with your coauthors. Everyone sees the latest text."],
  ["Review", "Leave comments, suggest edits, and settle questions together."],
  ["Submit", "Download the PDF, or the whole project as a ZIP."],
] as const;

const editorDetails = [
  [
    "Spelling and grammar",
    "Mistakes are underlined as you type. The check runs in your browser.",
  ],
  [
    "Figures and tables",
    "Fill in a short form, and the right LaTeX goes into your paper.",
  ],
  ["Themes", "Choose from light and dark themes for the whole workspace."],
  ["Shortcuts", "Change the keys to suit you, or turn on Vim keybindings."],
] as const;

const modes = [
  [
    "Research",
    "Find papers in Crossref, arXiv, and Semantic Scholar, with a link to every source it used.",
  ],
  [
    "Edit",
    "Rework a paragraph, or find out why the PDF won’t build and fix it.",
  ],
  [
    "Review",
    "Get notes on specific passages before a referee does. Your text stays as it is.",
  ],
] as const;

const tools = [
  {
    name: "Claude and Cursor",
    body: "Connect the AI app you already use. It works in the same live files as your coauthors, and you choose whether it can make changes.",
    link: ["Connect an AI app", "mcp/"],
  },
  {
    name: "VS Code and Zed",
    body: "Prefer your own editor? Get Texfolia’s formatting and error checking there too.",
    link: ["Set up your editor", "developers/lsp/"],
  },
  {
    name: "Open-source packages",
    body: "The parser, formatter, and linter behind the editor are free to use in your own projects.",
    link: ["Browse the packages", "developers/"],
  },
] satisfies {
  name: string;
  body: string;
  link: [label: string, path: string];
}[];

function HomePage() {
  return (
    <>
      <section className={`${column} pt-16 pb-14 sm:pt-24 lg:pb-24`}>
        <h1 className="max-w-[10.5em] text-[clamp(1.75rem,9.2vw,5rem)] leading-[0.98] font-medium tracking-[-0.04em] text-balance">
          Where researchers and agents write together.
        </h1>
        <div className="mt-7 flex flex-col items-start justify-between gap-x-12 gap-y-7 lg:mt-9 lg:flex-row lg:items-end">
          <p className="text-muted-foreground max-w-[33rem] text-lg leading-normal tracking-[-0.015em] text-pretty sm:text-xl sm:leading-normal">
            Write with your coauthors in real time, ask an agent for help, and
            decide what makes it into the paper.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button render={<Link to="/projects" />} size="xl">
              Start writing
            </Button>
            <Button render={<Link to="/pricing" />} variant="outline" size="xl">
              View pricing
            </Button>
          </div>
        </div>
        {/* The whole workspace: source, PDF, and the agent. */}
        <Placeholder className="border-border mt-12 rounded-2xl border sm:aspect-16/10 lg:-mx-7 lg:mt-16" />
      </section>

      <Section
        title="One place for the whole paper."
        rest="From the first outline to the PDF you send."
      >
        <ol className="grid gap-x-8 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([name, body]) => (
            <li
              key={name}
              className="border-border sm:border-foreground border-t pt-5"
            >
              <h3 className="text-xl font-medium tracking-[-0.025em]">
                {name}
              </h3>
              <p className="text-muted-foreground mt-2 max-w-[30ch] text-base leading-normal text-pretty">
                {body}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        id="workspace"
        title="Write the way you like."
        rest="Formatted text or LaTeX, in the same file."
      >
        <div className={`${panel} md:grid-cols-[3fr_2fr]`}>
          {/* The visual editor, with a heading, a citation and some math. */}
          <Cell
            name="Visual editor"
            link={[
              "Using the visual editor",
              "editor-workspace/#visual-editor",
            ]}
            visualClassName="md:aspect-auto md:h-[27rem]"
          >
            Write as you would in a word processor. Headings, lists, citations,
            and math look finished while you work.
          </Cell>
          {/* The same passage as LaTeX. */}
          <Cell
            name="Source editor"
            link={["Tour the workspace", "editor-workspace/"]}
            className="md:border-l"
            visualClassName="md:aspect-auto md:h-[27rem]"
          >
            Know LaTeX already? Work in it directly, and switch back whenever
            you want.
          </Cell>
        </div>
        <dl className="mt-10 grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4">
          {editorDetails.map(([name, body]) => (
            <div key={name}>
              <dt className="text-base font-medium tracking-[-0.012em]">
                {name}
              </dt>
              <dd className="text-muted-foreground mt-1.5 max-w-[34ch] text-[0.9375rem] leading-normal text-pretty">
                {body}
              </dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        id="collaboration"
        title="Everyone in the same draft."
        rest="No copies to merge by hand."
      >
        <div className={`${panel} md:grid-cols-[2fr_1fr] md:grid-rows-2`}>
          {/* Two people typing in one paragraph. */}
          <Cell
            name="Live editing"
            link={["How live editing works", "collaboration/"]}
            className="md:row-span-2"
            visualClassName="md:aspect-auto md:min-h-96 md:grow-[999]"
          >
            See your coauthors’ cursors and changes as they type. If your
            connection drops, keep writing. Your edits merge when you’re back.
          </Cell>
          {/* A comment thread beside a suggested edit. */}
          <Cell
            name="Comments and suggestions"
            className="md:border-b md:border-l"
            visualClassName="md:aspect-auto md:h-56"
          >
            Discuss a passage next to the text, then accept the edit or turn it
            down.
          </Cell>
          {/* The share dialog. */}
          <Cell
            name="Sharing"
            link={["Sharing a project", "sharing/"]}
            className="md:border-l"
            visualClassName="md:aspect-auto md:h-56"
          >
            Invite people by email, or send a view-only link that needs no
            account.
          </Cell>
        </div>
      </Section>

      <section
        id="agent"
        className={`${column} grid scroll-mt-14 gap-x-16 gap-y-10 py-14 sm:py-20 lg:grid-cols-[5fr_7fr] lg:py-24`}
      >
        <div className="flex flex-col">
          <Heading rest="You decide what it can change.">
            An agent that knows your paper.
          </Heading>
          <p className="text-muted-foreground mt-6 max-w-[30rem] text-[1.0625rem] leading-normal tracking-[-0.012em] text-pretty">
            Have it ask first, and you see the exact edit before you approve it.
            Changed your mind later? Undo what it did to the text.
          </p>
          <dl className="divide-border border-border mt-10 divide-y border-y lg:mt-auto">
            {modes.map(([name, body]) => (
              <div
                key={name}
                className="grid gap-x-6 gap-y-1 py-5 sm:grid-cols-[6rem_1fr]"
              >
                <dt className="text-[1.0625rem] font-medium tracking-[-0.012em]">
                  {name}
                </dt>
                <dd className="text-muted-foreground text-[0.9375rem] leading-normal text-pretty">
                  {body}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-6">
            <DocsLink path="ai-assistant/">Working with the agent</DocsLink>
          </div>
        </div>
        {/* A chat in which the agent proposes an edit and asks for approval. */}
        <Placeholder className="border-border rounded-2xl border lg:-mr-7 lg:aspect-auto lg:min-h-[42rem]" />
      </section>

      <Section
        id="compiler"
        title="See the page your readers will."
        rest="There’s nothing to install."
      >
        <div className={`${panel} md:grid-cols-2`}>
          {/* A finished page with a figure. */}
          <Cell
            name="The PDF, beside your text"
            link={["Compiling your paper", "compiling/"]}
            visualClassName="md:aspect-auto md:h-[25rem]"
          >
            Save, and the page updates without losing your place. Works for a
            short report or a thesis in many files.
          </Cell>
          {/* An error with its line, and the option to fix it. */}
          <Cell
            name="Errors you can act on"
            link={["Finding problems", "compiling/#problems-and-logs"]}
            className="md:border-l"
            visualClassName="md:aspect-auto md:h-[25rem]"
          >
            Go straight to the line that broke, or ask the agent to fix it. Your
            last good PDF stays open.
          </Cell>
        </div>
      </Section>

      <Section
        id="git"
        title="Keep your paper on GitHub or GitLab."
        rest="Or never think about Git at all."
      >
        <div className={`${panel} md:grid-cols-[1fr_2fr]`}>
          {/* Choosing a repository to import. */}
          <Cell
            name="Import"
            link={[
              "Import a repository",
              "git-integration/#import-a-repository",
            ]}
            visualClassName="md:aspect-auto md:h-[24rem]"
          >
            Open a paper you already keep in a repository and carry on from
            there.
          </Cell>
          {/* The list of changed files next to a comparison. */}
          <Cell
            name="Changes"
            link={[
              "Commit, push, and pull",
              "git-integration/#commit-push-and-pull",
            ]}
            className="md:border-l"
            visualClassName="md:aspect-auto md:h-[24rem]"
          >
            See what’s different since the last commit, choose what to include,
            and push it without leaving the page.
          </Cell>
        </div>
      </Section>

      <Section
        id="developers"
        title="Works with your other tools."
        rest="Bring your own AI app or editor."
      >
        <div className="divide-border grid gap-y-8 max-md:divide-y md:grid-cols-3 md:divide-x">
          {tools.map(({ name, body, link: [label, path] }) => (
            <div
              key={name}
              className="flex flex-col items-start max-md:pb-8 max-md:last:pb-0 md:px-6 md:first:pl-0 md:last:pr-0 lg:px-8"
            >
              <h3 className="text-xl font-medium tracking-[-0.025em]">
                {name}
              </h3>
              <p className="text-muted-foreground mt-2.5 mb-6 max-w-[38ch] text-base leading-normal text-pretty">
                {body}
              </p>
              <div className="mt-auto">
                <DocsLink path={path}>{label}</DocsLink>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Start for free." rest="Upgrade when you need more room.">
        <div className={`${panel} md:grid-cols-3 md:divide-x`}>
          {planList.map(({ name, price, unit, features }) => (
            <div key={name} className="p-5 sm:p-7">
              <h3 className="text-base font-medium">{name}</h3>
              <p className="mt-3 text-4xl font-medium tracking-[-0.04em] tabular-nums">
                {price}
                {unit && (
                  <span className="text-muted-foreground ml-1.5 text-base font-normal tracking-normal">
                    {unit}
                  </span>
                )}
              </p>
              <ul className="text-muted-foreground mt-6 flex flex-col gap-1.5 text-[0.9375rem]">
                {features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <Link
          to="/pricing"
          className="decoration-border hover:decoration-foreground mt-7 inline-block text-[0.9375rem] font-medium underline underline-offset-[5px] transition-colors"
        >
          Compare plans
        </Link>
      </Section>

      <section
        className={`${column} flex flex-col items-center py-28 text-center sm:py-36 lg:py-48`}
      >
        <h2 className="text-[clamp(2.75rem,1.4rem+6vw,5.75rem)] leading-[0.98] font-medium tracking-[-0.04em] text-balance">
          Start your next paper.
        </h2>
        <div className="mt-9 flex flex-wrap justify-center gap-2.5">
          <Button render={<Link to="/projects" />} size="xl">
            Start writing
          </Button>
          <Button
            render={<a href={`${docs}/getting-started/`} />}
            variant="outline"
            size="xl"
          >
            Read the guide
          </Button>
        </div>
      </section>
    </>
  );
}
