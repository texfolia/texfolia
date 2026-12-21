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
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import WorkspaceShowcase from "#lib/components/workspace-showcase.svelte";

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

<section id="workspace" class="py-18 lg:py-24">
  <div class="mx-auto w-full max-w-6xl px-5">
    <header class="flex max-w-2xl flex-col items-start gap-4">
      <Badge variant="outline">Collaborative LaTeX + AI Agents</Badge>
      <h1
        class="text-[clamp(2.125rem,4.2vw,3.25rem)] leading-[1.08] font-semibold tracking-[-0.035em]"
      >
        Where researchers and agents write together.
      </h1>
      <p class="text-muted-foreground max-w-xl text-base leading-relaxed">
        Draft your paper with coauthors in real time. Ask an agent to revise a
        section or check citations, then review each change together.
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-2.5">
        <Button href="/projects" size="lg">
          <span>Start writing</span>
          <ArrowRight aria-hidden="true" />
        </Button>
        <Button href="/pricing" variant="outline" size="lg">
          View pricing
        </Button>
      </div>
    </header>

    <div class="mt-14">
      <WorkspaceShowcase />
    </div>
  </div>
</section>

<section id="agent" class="border-border border-t py-18 lg:py-24">
  <div class="mx-auto w-full max-w-6xl px-5">
    <header
      class="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end"
    >
      <div>
        <h2
          class="text-[clamp(1.5rem,2.5vw,2rem)] leading-tight font-semibold tracking-tight"
        >
          Review edits in the source.
        </h2>
        <p class="text-muted-foreground mt-2 max-w-xl text-[0.9375rem]">
          Read proposed LaTeX and approve what belongs in your paper.
        </p>
      </div>
      <Button href="/projects" variant="ghost" size="sm">
        <span>Try the AI agent</span>
        <ArrowRight aria-hidden="true" />
      </Button>
    </header>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card.Root
        ><Card.Content>
          <ProductMiniature kind="review" />
          <p class="text-muted-foreground mt-4 text-sm leading-relaxed">
            <strong class="text-foreground font-semibold">
              Suggest a change.
            </strong>
            Select an equation or paragraph to leave a comment, or propose the exact
            LaTeX replacement directly.
          </p>
        </Card.Content></Card.Root
      >

      <Card.Root
        ><Card.Content>
          <ProductMiniature kind="mcp" />
          <p class="text-muted-foreground mt-4 text-sm leading-relaxed">
            <strong class="text-foreground font-semibold">
              Bring your own AI agent.
            </strong>
            Connect Claude, Cursor, or Codex through MCP and choose which projects
            your agent can access.
          </p>
        </Card.Content></Card.Root
      >
    </div>
  </div>
</section>

<section id="collaboration" class="border-border border-t py-18 lg:py-24">
  <div class="mx-auto w-full max-w-6xl px-5">
    <header
      class="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end"
    >
      <div>
        <h2
          class="text-[clamp(1.5rem,2.5vw,2rem)] leading-tight font-semibold tracking-tight"
        >
          Two ways to write together.
        </h2>
        <p class="text-muted-foreground mt-2 max-w-xl text-[0.9375rem]">
          Edit live in the browser, or sync locally with GitHub and GitLab.
        </p>
      </div>
      <Button href="/projects" variant="ghost" size="sm">
        <span>Start collaborating</span>
        <ArrowRight aria-hidden="true" />
      </Button>
    </header>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card.Root
        ><Card.Content>
          <ProductMiniature kind="coedit" />
          <p class="text-muted-foreground mt-4 text-sm leading-relaxed">
            <strong class="text-foreground font-semibold">
              Edit in real time.
            </strong>
            Follow your coauthors’ cursors as they type and jump between LaTeX source
            and the compiled PDF with SyncTeX.
          </p>
        </Card.Content></Card.Root
      >

      <Card.Root
        ><Card.Content>
          <ProductMiniature kind="git" />
          <p class="text-muted-foreground mt-4 text-sm leading-relaxed">
            <strong class="text-foreground font-semibold">
              Sync with Git.
            </strong>
            Create a branch for reviewer feedback, compare edits before committing,
            and pull in your coauthors’ changes.
          </p>
        </Card.Content></Card.Root
      >
    </div>

    <div
      class="border-border mt-10 grid grid-cols-1 gap-4 border-t pt-10 sm:grid-cols-2 lg:grid-cols-4"
    >
      {#each workspaceCapabilities as item (item.title)}
        <div class="flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <span
              class="border-border bg-card inline-grid size-7 place-items-center rounded-md border"
              aria-hidden="true"
            >
              <item.icon class="size-3.5" />
            </span>
            <h3 class="text-sm font-semibold">{item.title}</h3>
          </div>
          <p class="text-muted-foreground text-[0.8125rem] leading-relaxed">
            {item.body}
          </p>
        </div>
      {/each}
    </div>
  </div>
</section>

<DeveloperSection />

<section id="compiler" class="border-border border-t py-18 lg:py-24">
  <div class="mx-auto w-full max-w-6xl px-5">
    <header
      class="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end"
    >
      <div>
        <h2
          class="text-[clamp(1.5rem,2.5vw,2rem)] leading-tight font-semibold tracking-tight"
        >
          Compile without installing TeX.
        </h2>
        <p class="text-muted-foreground mt-2 max-w-xl text-[0.9375rem]">
          Managed TeX Live builds beside your source, ready in seconds.
        </p>
      </div>
      <Button
        href="https://docs.texfolia.com/cloud-compilation/"
        variant="ghost"
        size="sm"
      >
        <span>Cloud compilation docs</span>
        <ArrowUpRight aria-hidden="true" />
      </Button>
    </header>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {#each compilerSpecs as spec (spec.value)}
        <Card.Root
          ><Card.Content>
            <div class="flex h-full flex-col justify-between gap-6">
              <span class="text-2xl font-semibold tracking-tight tabular-nums">
                {spec.value}
              </span>
              <div>
                <h3 class="text-sm font-semibold">{spec.label}</h3>
                <p
                  class="text-muted-foreground mt-1.5 text-[0.8125rem] leading-relaxed"
                >
                  {spec.detail}
                </p>
              </div>
            </div>
          </Card.Content></Card.Root
        >
      {/each}
    </div>
  </div>
</section>

<section class="border-border border-t py-22 text-center">
  <div class="mx-auto flex w-full max-w-2xl flex-col items-center gap-4 px-5">
    <h2
      class="text-[clamp(2rem,4vw,3rem)] leading-tight font-semibold tracking-[-0.03em]"
    >
      Already have a draft?
    </h2>
    <p class="text-muted-foreground max-w-md text-base leading-relaxed">
      Upload your LaTeX files, import a Git repository, or start with a blank
      project for free.
    </p>
    <div class="mt-2 flex flex-wrap items-center justify-center gap-2.5">
      <Button href="/projects" size="lg">Start writing</Button>
      <Button href="/pricing" variant="outline" size="lg">View pricing</Button>
    </div>
  </div>
</section>
