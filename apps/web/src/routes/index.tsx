import { Keyboard, Link2, SpellCheck, Users } from "@lucide/solid";
import { useHead } from "@solidjs/web";
import { For } from "solid-js";

import { DeveloperSection } from "~/components/home/developer-section";
import {
  GitSyncMiniature,
  LiveCoeditMiniature,
  McpAgentMiniature,
  ReviewSuggestionMiniature,
} from "~/components/home/product-miniatures";
import { WorkspaceShowcase } from "~/components/home/workspace-showcase";
import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { Container, Section } from "~/components/site-section";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";

import workspace from "~/components/home/workspace-theme.module.css";
import marketing from "~/components/site.module.css";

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
    value: "$0.10/hr",
    label: "Extra compile time",
    detail:
      "Every plan includes compile time. Extra time comes out of your prepaid credit.",
  },
] as const;

function Actions() {
  return (
    <div class="mt-7 flex flex-wrap items-center justify-center gap-2">
      <Button
        size="lg"
        class="h-10 px-5 text-sm font-medium"
        render={(props) => (
          <a {...props} href="/projects">
            {props.children}
          </a>
        )}
      >
        Start writing
      </Button>
      <Button
        size="lg"
        variant="secondary"
        class="h-10 px-5 text-sm font-medium"
        render={(props) => (
          <a {...props} href="/pricing">
            {props.children}
          </a>
        )}
      >
        View pricing
      </Button>
    </div>
  );
}

export default function Home() {
  useHead([
    {
      tag: "title",
      props: {
        children: "Texfolia — Where researchers and agents write together.",
      },
    },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Write research papers with coauthors and AI agents. Review suggested edits together, compile LaTeX to PDF and sync with GitHub or GitLab.",
      },
    },
  ]);

  return (
    <>
      <SiteHeader />
      <main id="main" class={[marketing.site, workspace.workspaceTheme]}>
        <div class={marketing.hero}>
          <Container>
            <header class="grid justify-items-start">
              <h1 class={marketing.heroTitle}>
                Where researchers and agents write together.
              </h1>
              <p class={marketing.heroSubtitle}>
                Draft your paper with coauthors in real time. Ask an agent to
                revise a section or check citations, then review each change
                together.
              </p>
              <Actions />
            </header>

            <div class="mt-14 sm:mt-18">
              <WorkspaceShowcase />
            </div>
          </Container>
        </div>

        <Section
          id="agent"
          title="Review edits in the source."
          subtitle="Ask an agent to check a citation or revise a figure in your research paper. Read the proposed LaTeX and decide which changes to keep."
          href="https://docs.texfolia.com/ai-assistant/"
          link="Read AI agent docs"
        >
          <div class="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <Card class="justify-between overflow-hidden">
              <div>
                <h3 class={marketing.cellTitle}>Suggest a change</h3>
                <p class={marketing.cellLead}>
                  Select an equation or paragraph to leave a comment. If you
                  know the fix, suggest the replacement directly.
                </p>
              </div>
              <ReviewSuggestionMiniature />
            </Card>

            <Card class="justify-between overflow-hidden">
              <div>
                <h3 class={marketing.cellTitle}>Bring your own AI agent</h3>
                <p class={marketing.cellLead}>
                  Connect Claude, Cursor or Codex through MCP. Choose which
                  projects your agent can access.
                </p>
              </div>
              <McpAgentMiniature />
            </Card>
          </div>
        </Section>
        <Section
          id="collaboration"
          title="Two ways to write together."
          subtitle="Draft a report together in the browser, or use your local editor and sync through GitHub or GitLab."
          href="https://docs.texfolia.com/collaboration/"
          link="Collaboration docs"
        >
          <div class="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <Card class="justify-between overflow-hidden">
              <div>
                <h3 class={marketing.cellTitle}>Edit in real time</h3>
                <p class={marketing.cellLead}>
                  Follow your coauthors’ cursors as they type. Click a line of
                  LaTeX to find it in the PDF, or jump back from the PDF to the
                  source.
                </p>
              </div>
              <LiveCoeditMiniature />
            </Card>

            <Card class="justify-between overflow-hidden">
              <div>
                <h3 class={marketing.cellTitle}>Sync with Git</h3>
                <p class={marketing.cellLead}>
                  Create a branch for reviewer feedback, compare edits before
                  committing and pull in your coauthors’ changes.
                </p>
              </div>
              <GitSyncMiniature />
            </Card>
          </div>

          <div class="mt-12 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            <For each={workspaceCapabilities}>
              {(item) => {
                const Icon = item.icon;
                return (
                  <div class="flex flex-col gap-2.5">
                    <span class={marketing.capabilityIcon} aria-hidden="true">
                      <Icon />
                    </span>
                    <h3 class="text-foreground text-sm font-medium tracking-[-0.015em]">
                      {item.title}
                    </h3>
                    <p class="text-muted-foreground text-[0.8125rem] leading-relaxed text-pretty">
                      {item.body}
                    </p>
                  </div>
                );
              }}
            </For>
          </div>
        </Section>
        <DeveloperSection />
        <Section
          id="compiler"
          title="Compile without installing TeX."
          subtitle="Build papers, reports and presentation slides with TeX Live in the cloud. The PDF updates beside your source after each build."
          href="https://docs.texfolia.com/cloud-compilation/"
          link="Cloud compilation docs"
        >
          <div class="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <For each={compilerSpecs}>
              {(spec) => (
                <Card class="justify-between">
                  <span class={marketing.metricFigure}>{spec.value}</span>
                  <div>
                    <h3 class="text-foreground text-sm font-medium">
                      {spec.label}
                    </h3>
                    <p class="text-muted-foreground mt-1.5 text-[0.8125rem] leading-relaxed text-pretty">
                      {spec.detail}
                    </p>
                  </div>
                </Card>
              )}
            </For>
          </div>
        </Section>
        <section class="border-t px-5 py-20 text-center lg:py-28">
          <h2 class={marketing.sectionTitle}>Already have a draft?</h2>
          <p class="text-muted-foreground mx-auto mt-4 max-w-lg leading-relaxed">
            Upload your LaTeX files, import a Git repository or start with a
            blank project for free.
          </p>
          <Actions />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
