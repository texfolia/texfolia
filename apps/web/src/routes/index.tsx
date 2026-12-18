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

function Actions(props: { centered?: boolean }) {
  return (
    <div
      class={[
        "mt-7 flex flex-wrap items-center gap-2.5",
        props.centered ? "justify-center" : "justify-start",
      ]}
    >
      <Button
        size="lg"
        class="h-10 px-5 text-sm font-medium"
        render={(buttonProps) => (
          <a {...buttonProps} href="/projects">
            {buttonProps.children}
          </a>
        )}
      >
        Start writing
      </Button>
      <Button
        size="lg"
        variant="secondary"
        class="h-10 px-5 text-sm font-medium"
        render={(buttonProps) => (
          <a {...buttonProps} href="/pricing">
            {buttonProps.children}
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

            <div class="mt-14 sm:mt-16">
              <WorkspaceShowcase />
            </div>
          </Container>
        </div>

        <Section
          id="agent"
          title="Review edits in the source."
          subtitle="Read proposed LaTeX and approve what belongs in your paper."
          href="https://docs.texfolia.com/ai-assistant/"
          link="AI agent docs"
        >
          <div
            class={[
              marketing.bentoGrid,
              "grid divide-y divide-white/[0.08] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:divide-x lg:divide-y-0",
            ]}
          >
            <div class={marketing.bentoCell}>
              <ReviewSuggestionMiniature />
              <p class={marketing.bentoCaption}>
                <strong>Suggest a change.</strong> Select an equation or
                paragraph to leave a comment, or propose the exact LaTeX
                replacement directly.
              </p>
            </div>

            <div class={marketing.bentoCell}>
              <McpAgentMiniature />
              <p class={marketing.bentoCaption}>
                <strong>Bring your own AI agent.</strong> Connect Claude,
                Cursor, or Codex through MCP and choose which projects your
                agent can access.
              </p>
            </div>
          </div>
        </Section>

        <Section
          id="collaboration"
          title="Two ways to write together."
          subtitle="Edit live in the browser, or sync locally with GitHub and GitLab."
          href="https://docs.texfolia.com/collaboration/"
          link="Collaboration docs"
        >
          <div
            class={[
              marketing.bentoGrid,
              "grid divide-y divide-white/[0.08] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:divide-x lg:divide-y-0",
            ]}
          >
            <div class={marketing.bentoCell}>
              <LiveCoeditMiniature />
              <p class={marketing.bentoCaption}>
                <strong>Edit in real time.</strong> Follow your coauthors’
                cursors as they type and jump between LaTeX source and the
                compiled PDF with SyncTeX.
              </p>
            </div>

            <div class={marketing.bentoCell}>
              <GitSyncMiniature />
              <p class={marketing.bentoCaption}>
                <strong>Sync with Git.</strong> Create a branch for reviewer
                feedback, compare edits before committing, and pull in your
                coauthors’ changes.
              </p>
            </div>
          </div>

          <div class="mt-12 grid gap-x-10 gap-y-8 border-t border-white/[0.06] pt-10 sm:grid-cols-2 lg:grid-cols-4">
            <For each={workspaceCapabilities}>
              {(item) => {
                const Icon = item.icon;
                return (
                  <div class="flex flex-col gap-2">
                    <div class="flex items-center gap-2">
                      <span class={marketing.capabilityIcon} aria-hidden="true">
                        <Icon />
                      </span>
                      <h3 class="text-foreground text-[0.875rem] font-medium tracking-[-0.015em]">
                        {item.title}
                      </h3>
                    </div>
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
          subtitle="Managed TeX Live builds beside your source, ready in seconds."
          href="https://docs.texfolia.com/cloud-compilation/"
          link="Cloud compilation docs"
        >
          <div
            class={[
              marketing.bentoGrid,
              "grid divide-y divide-white/[0.08] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x",
            ]}
          >
            <For each={compilerSpecs}>
              {(spec) => (
                <div class="flex flex-col justify-between gap-8 p-6 sm:p-7">
                  <span class={marketing.metricFigure}>{spec.value}</span>
                  <div>
                    <h3 class="text-foreground text-[0.875rem] font-medium tracking-[-0.015em]">
                      {spec.label}
                    </h3>
                    <p class="text-muted-foreground mt-1.5 text-[0.8125rem] leading-relaxed text-pretty">
                      {spec.detail}
                    </p>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Section>

        <section class="border-t border-white/[0.06] px-5 py-24 text-center lg:py-36">
          <Container narrow>
            <h2 class={marketing.heroTitle} style={{ "margin-inline": "auto" }}>
              Already have a draft?
            </h2>
            <p class="text-muted-foreground mx-auto mt-4 max-w-md text-[0.9375rem] leading-relaxed text-pretty">
              Upload your LaTeX files, import a Git repository, or start with a
              blank project for free.
            </p>
            <Actions centered />
          </Container>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
