import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  Keyboard,
  Link2,
  SpellCheck,
  Users,
} from "lucide-react";

import { compileNanosPerHour } from "#lib/billing/pricing.ts";
import { DeveloperSection } from "#lib/components/developer-section.tsx";
import { PathLink } from "#lib/components/path-link.tsx";
import { ProductMiniature } from "#lib/components/product-miniature.tsx";
import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import { WorkspaceShowcase } from "#lib/components/workspace-showcase.tsx";
import { formatUsdFromNanos } from "#lib/usage-summary.ts";

const compileOverageRate = formatUsdFromNanos(Number(compileNanosPerHour));

export const Route = createFileRoute("/_site/")({
  head: () => ({
    meta: [
      { title: "Texfolia — Where researchers and agents write together." },
      {
        name: "description",
        content:
          "Write research papers with coauthors and AI agents. Review suggested edits together, compile LaTeX to PDF and sync with GitHub or GitLab.",
      },
    ],
  }),
  component: HomePage,
});

const workspaceCapabilities = [
  {
    icon: Keyboard,
    title: "Keyboard-first editor",
    body: "Complete labels and citations as you type. Use the command palette or switch to Vim keybindings.",
  },
  {
    icon: SpellCheck,
    title: "LaTeX-aware spell check",
    body: "Check spelling and grammar in your project's language while skipping equations, macros, and commands.",
  },
  {
    icon: Link2,
    title: "Read-only share links",
    body: "Send advisors and reviewers a live link to the source files and latest compiled PDF without adding seats.",
  },
  {
    icon: Users,
    title: "Organization workspaces",
    body: "Share compile hours and AI credits with your group and set permissions by role.",
  },
] as const;

const compilerSpecs = [
  {
    value: "3 engines",
    label: "pdfLaTeX, XeLaTeX, LuaLaTeX",
    detail: "Choose the engine that matches your document class and packages.",
  },
  {
    value: "5 min",
    label: "Priority build timeout",
    detail:
      "Pro and Team plans give long documents and complex figures more time to compile.",
  },
  {
    value: "50 MiB",
    label: "Project size limit",
    detail:
      "Keep chapters, high-resolution figures, custom class files, and bibliographies in one repository.",
  },
  {
    value: `${compileOverageRate}/hr`,
    label: "Extra compile time",
    detail:
      "Every plan includes compile time. Extra time comes out of your prepaid credit.",
  },
];

function SectionHeading({
  title,
  description,
  href,
  label,
}: {
  title: string;
  description: string;
  href: string;
  label: string;
}) {
  const Icon = href.startsWith("https:") ? ArrowUpRight : ArrowRight;
  return (
    <header className="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
      <div>
        <h2 className="text-[clamp(1.5rem,2.5vw,2rem)] leading-tight font-semibold tracking-tight">
          {title}
        </h2>
        <p className="text-muted-foreground mt-2 max-w-xl text-[0.9375rem]">
          {description}
        </p>
      </div>
      <Button render={<PathLink href={href} />} variant="ghost" size="sm">
        <span>{label}</span>
        <Icon aria-hidden="true" />
      </Button>
    </header>
  );
}

function HomePage() {
  return (
    <>
      <section id="workspace" className="py-18 lg:py-24">
        <div className="mx-auto w-full max-w-6xl px-5">
          <header className="flex max-w-2xl flex-col items-start gap-4">
            <Badge variant="outline">Collaborative LaTeX + AI Agents</Badge>
            <h1 className="text-[clamp(2.125rem,4.2vw,3.25rem)] leading-[1.08] font-semibold tracking-[-0.035em]">
              Where researchers and agents write together.
            </h1>
            <p className="text-muted-foreground max-w-xl text-base leading-relaxed">
              Draft your paper with coauthors in real time. Ask an agent to
              revise a section or check citations, then review each change
              together.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <Button render={<Link to="/projects" />} size="lg">
                <span>Start writing</span>
                <ArrowRight aria-hidden="true" />
              </Button>
              <Button
                render={<Link to="/pricing" />}
                variant="outline"
                size="lg"
              >
                View pricing
              </Button>
            </div>
          </header>
          <div className="mt-14">
            <WorkspaceShowcase />
          </div>
        </div>
      </section>

      <section id="agent" className="border-border border-t py-18 lg:py-24">
        <div className="mx-auto w-full max-w-6xl px-5">
          <SectionHeading
            title="Review edits in the source."
            description="Read proposed LaTeX and approve what belongs in your paper."
            href="/projects"
            label="Try the AI agent"
          />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card.Root>
              <Card.Content>
                <ProductMiniature kind="review" />
                <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
                  <strong className="text-foreground font-semibold">
                    Suggest a change.
                  </strong>{" "}
                  Select an equation or paragraph to leave a comment, or propose
                  the exact LaTeX replacement directly.
                </p>
              </Card.Content>
            </Card.Root>
            <Card.Root>
              <Card.Content>
                <ProductMiniature kind="mcp" />
                <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
                  <strong className="text-foreground font-semibold">
                    Bring your own AI agent.
                  </strong>{" "}
                  Connect Claude, Cursor, or Codex through MCP and choose which
                  projects your agent can access.
                </p>
              </Card.Content>
            </Card.Root>
          </div>
        </div>
      </section>
      <section
        id="collaboration"
        className="border-border border-t py-18 lg:py-24"
      >
        <div className="mx-auto w-full max-w-6xl px-5">
          <SectionHeading
            title="Two ways to write together."
            description="Edit live in the browser, or sync locally with GitHub and GitLab."
            href="/projects"
            label="Start collaborating"
          />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card.Root>
              <Card.Content>
                <ProductMiniature kind="coedit" />
                <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
                  <strong className="text-foreground font-semibold">
                    Edit in real time.
                  </strong>{" "}
                  Follow your coauthors’ cursors as they type and jump between
                  LaTeX source and the compiled PDF with SyncTeX.
                </p>
              </Card.Content>
            </Card.Root>
            <Card.Root>
              <Card.Content>
                <ProductMiniature kind="git" />
                <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
                  <strong className="text-foreground font-semibold">
                    Sync with Git.
                  </strong>{" "}
                  Create a branch for reviewer feedback, compare edits before
                  committing, and pull in your coauthors’ changes.
                </p>
              </Card.Content>
            </Card.Root>
          </div>
          <div className="border-border mt-10 grid grid-cols-1 gap-4 border-t pt-10 sm:grid-cols-2 lg:grid-cols-4">
            {workspaceCapabilities.map((item) => (
              <div key={item.title} className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="border-border bg-card inline-grid size-7 place-items-center rounded-md border"
                    aria-hidden="true"
                  >
                    <item.icon className="size-3.5" />
                  </span>
                  <h3 className="text-sm font-semibold">{item.title}</h3>
                </div>
                <p className="text-muted-foreground text-[0.8125rem] leading-relaxed">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <DeveloperSection />
      <section id="compiler" className="border-border border-t py-18 lg:py-24">
        <div className="mx-auto w-full max-w-6xl px-5">
          <SectionHeading
            title="Compile without installing TeX."
            description="Managed TeX Live builds beside your source, ready in seconds."
            href="https://docs.texfolia.com/compiling/"
            label="Cloud compilation docs"
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {compilerSpecs.map((spec) => (
              <Card.Root key={spec.value}>
                <Card.Content>
                  <div className="flex h-full flex-col justify-between gap-6">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums">
                      {spec.value}
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold">{spec.label}</h3>
                      <p className="text-muted-foreground mt-1.5 text-[0.8125rem] leading-relaxed">
                        {spec.detail}
                      </p>
                    </div>
                  </div>
                </Card.Content>
              </Card.Root>
            ))}
          </div>
        </div>
      </section>
      <section className="border-border border-t py-22 text-center">
        <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-4 px-5">
          <h2 className="text-[clamp(2rem,4vw,3rem)] leading-tight font-semibold tracking-[-0.03em]">
            Already have a draft?
          </h2>
          <p className="text-muted-foreground max-w-md text-base leading-relaxed">
            Upload your LaTeX files, import a Git repository, or start with a
            blank project for free.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
            <Button render={<Link to="/projects" />} size="lg">
              Start writing
            </Button>
            <Button render={<Link to="/pricing" />} variant="outline" size="lg">
              View pricing
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
