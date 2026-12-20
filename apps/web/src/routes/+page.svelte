<script lang="ts">
  import {
    ArrowRight,
    ArrowUpRight,
    Keyboard,
    Link2,
    SpellCheck,
    Users,
  } from "@lucide/svelte";

  import DeveloperSection from "#lib/components/developer-section.svelte";
  import ProductMiniature from "#lib/components/product-miniature.svelte";
  import SiteFooter from "#lib/components/site-footer.svelte";
  import SiteHeader from "#lib/components/site-header.svelte";
  import WorkspaceShowcase from "#lib/components/workspace-showcase.svelte";

  import type { PageData } from "./$types";

  import marketing from "#lib/components/site.module.css";
  import buttonStyles from "#lib/components/ui/button.module.css";
  import workspace from "#lib/components/workspace-theme.module.css";

  let { data }: { data: PageData } = $props();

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
      detail:
        "Choose the engine that matches your document class and packages.",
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
</script>

<svelte:head>
  <title>Texfolia — Where researchers and agents write together.</title>
  <meta
    name="description"
    content="Write research papers with coauthors and AI agents. Review suggested edits together, compile LaTeX to PDF and sync with GitHub or GitLab."
  />
</svelte:head>

<SiteHeader signedIn={Boolean(data.user)} />

<main id="main" class="{marketing.site} {workspace.workspaceTheme}">
  <div class={marketing.hero}>
    <div class={marketing.container}>
      <header class="grid justify-items-start">
        <h1 class={marketing.heroTitle}>
          Where researchers and agents write together.
        </h1>
        <p class={marketing.heroSubtitle}>
          Draft your paper with coauthors in real time. Ask an agent to revise a
          section or check citations, then review each change together.
        </p>
        <div class="mt-7 flex flex-wrap items-center justify-start gap-2.5">
          <a
            href="/projects"
            data-variant="default"
            data-size="lg"
            class={buttonStyles.button}
          >
            Start writing
          </a>
          <a
            href="/pricing"
            data-variant="secondary"
            data-size="lg"
            class={buttonStyles.button}
          >
            View pricing
          </a>
        </div>
      </header>

      <div class="mt-14 sm:mt-16">
        <WorkspaceShowcase />
      </div>
    </div>
  </div>

  <section
    id="agent"
    class="scroll-mt-20 border-t border-white/[0.06] py-20 lg:py-32"
  >
    <div class={marketing.container}>
      <header
        class="mb-10 flex flex-col justify-between gap-4 sm:mb-14 lg:flex-row lg:items-end lg:gap-12"
      >
        <div class="max-w-2xl">
          <h2 class={marketing.sectionTitle}>Review edits in the source.</h2>
          <p class={marketing.sectionLead}>
            Read proposed LaTeX and approve what belongs in your paper.
          </p>
        </div>
        <a class="{marketing.textLink} shrink-0" href="/agent">
          Explore AI agent
          <ArrowRight aria-hidden="true" />
        </a>
      </header>

      <div
        class="{marketing.bentoGrid} grid divide-y divide-white/[0.08] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:divide-x lg:divide-y-0"
      >
        <div class={marketing.bentoCell}>
          <ProductMiniature kind="review" />
          <p class={marketing.bentoCaption}>
            <strong>Suggest a change.</strong> Select an equation or paragraph to
            leave a comment, or propose the exact LaTeX replacement directly.
          </p>
        </div>

        <div class={marketing.bentoCell}>
          <ProductMiniature kind="mcp" />
          <p class={marketing.bentoCaption}>
            <strong>Bring your own AI agent.</strong> Connect Claude, Cursor, or Codex
            through MCP and choose which projects your agent can access.
          </p>
        </div>
      </div>
    </div>
  </section>

  <section
    id="collaboration"
    class="scroll-mt-20 border-t border-white/[0.06] py-20 lg:py-32"
  >
    <div class={marketing.container}>
      <header
        class="mb-10 flex flex-col justify-between gap-4 sm:mb-14 lg:flex-row lg:items-end lg:gap-12"
      >
        <div class="max-w-2xl">
          <h2 class={marketing.sectionTitle}>Two ways to write together.</h2>
          <p class={marketing.sectionLead}>
            Edit live in the browser, or sync locally with GitHub and GitLab.
          </p>
        </div>
        <a class="{marketing.textLink} shrink-0" href="/collaboration">
          Explore collaboration
          <ArrowRight aria-hidden="true" />
        </a>
      </header>

      <div
        class="{marketing.bentoGrid} grid divide-y divide-white/[0.08] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:divide-x lg:divide-y-0"
      >
        <div class={marketing.bentoCell}>
          <ProductMiniature kind="coedit" />
          <p class={marketing.bentoCaption}>
            <strong>Edit in real time.</strong> Follow your coauthors’ cursors as
            they type and jump between LaTeX source and the compiled PDF with SyncTeX.
          </p>
        </div>

        <div class={marketing.bentoCell}>
          <ProductMiniature kind="git" />
          <p class={marketing.bentoCaption}>
            <strong>Sync with Git.</strong> Create a branch for reviewer feedback,
            compare edits before committing, and pull in your coauthors’ changes.
          </p>
        </div>
      </div>

      <div
        class="mt-12 grid gap-x-10 gap-y-8 border-t border-white/[0.06] pt-10 sm:grid-cols-2 lg:grid-cols-4"
      >
        {#each workspaceCapabilities as item (item.title)}
          <div class="flex flex-col gap-2">
            <div class="flex items-center gap-2">
              <span class={marketing.capabilityIcon} aria-hidden="true">
                <item.icon />
              </span>
              <h3
                class="text-foreground text-[0.875rem] font-medium tracking-[-0.015em]"
              >
                {item.title}
              </h3>
            </div>
            <p
              class="text-muted-foreground text-[0.8125rem] leading-relaxed text-pretty"
            >
              {item.body}
            </p>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <DeveloperSection />

  <section
    id="compiler"
    class="scroll-mt-20 border-t border-white/[0.06] py-20 lg:py-32"
  >
    <div class={marketing.container}>
      <header
        class="mb-10 flex flex-col justify-between gap-4 sm:mb-14 lg:flex-row lg:items-end lg:gap-12"
      >
        <div class="max-w-2xl">
          <h2 class={marketing.sectionTitle}>
            Compile without installing TeX.
          </h2>
          <p class={marketing.sectionLead}>
            Managed TeX Live builds beside your source, ready in seconds.
          </p>
        </div>
        <a
          class="{marketing.textLink} shrink-0"
          href="https://docs.texfolia.com/cloud-compilation/"
        >
          Cloud compilation docs
          <ArrowUpRight aria-hidden="true" />
        </a>
      </header>

      <div
        class="{marketing.bentoGrid} grid divide-y divide-white/[0.08] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
      >
        {#each compilerSpecs as spec (spec.value)}
          <div class="flex flex-col justify-between gap-8 p-6 sm:p-7">
            <span class={marketing.metricFigure}>{spec.value}</span>
            <div>
              <h3
                class="text-foreground text-[0.875rem] font-medium tracking-[-0.015em]"
              >
                {spec.label}
              </h3>
              <p
                class="text-muted-foreground mt-1.5 text-[0.8125rem] leading-relaxed text-pretty"
              >
                {spec.detail}
              </p>
            </div>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <section class="border-t border-white/[0.06] px-5 py-24 text-center lg:py-36">
    <div class={marketing.containerNarrow}>
      <h2 class={marketing.heroTitle} style="margin-inline: auto">
        Already have a draft?
      </h2>
      <p
        class="text-muted-foreground mx-auto mt-4 max-w-md text-[0.9375rem] leading-relaxed text-pretty"
      >
        Upload your LaTeX files, import a Git repository, or start with a blank
        project for free.
      </p>
      <div class="mt-7 flex flex-wrap items-center justify-center gap-2.5">
        <a
          href="/projects"
          data-variant="default"
          data-size="lg"
          class={buttonStyles.button}
        >
          Start writing
        </a>
        <a
          href="/pricing"
          data-variant="secondary"
          data-size="lg"
          class={buttonStyles.button}
        >
          View pricing
        </a>
      </div>
    </div>
  </section>
</main>

<SiteFooter />
