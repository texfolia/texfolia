import {
  ArrowUpRight,
  BookOpen,
  Code2,
  Cpu,
  Keyboard,
  Link2,
  Plug,
  ShieldCheck,
  SpellCheck,
  Terminal,
  Users,
} from "@lucide/solid";
import { For } from "solid-js";

import {
  GitSyncMiniature,
  LiveCoeditMiniature,
  McpAgentMiniature,
  ReviewSuggestionMiniature,
} from "~/components/site/product-miniatures";
import { Container, Section, SectionHeader } from "~/components/site/section";
import { Button } from "~/components/ui/button";
import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "~/components/ui/tabs";

import marketing from "~/styles/marketing.module.css";

const workspaceCapabilities = [
  {
    icon: Keyboard,
    title: "Keyboard-first editor",
    body: "Fast LaTeX and BibTeX syntax trees, completions for labels and citations, command palette, and Vim mode.",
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
    body: "Shared billing, pooled compile hours and AI credits, and role-based permissions across every paper in your group.",
  },
] as const;

const packages = [
  {
    name: "@texfolia/latex",
    desc: "Lezer parser, texfolia.toml config, and shared diagnostics.",
    href: "https://docs.texfolia.com/developers/packages/latex/",
  },
  {
    name: "@texfolia/lint",
    desc: "LaTeX linter with safe and unsafe fixes written in Rust.",
    href: "https://docs.texfolia.com/developers/packages/lint/",
  },
  {
    name: "@texfolia/fmt",
    desc: "Deterministic LaTeX formatter compiled to WebAssembly.",
    href: "https://docs.texfolia.com/developers/packages/fmt/",
  },
  {
    name: "@texfolia/synctex",
    desc: "Zero-dependency SyncTeX source-to-PDF mapping library.",
    href: "https://docs.texfolia.com/developers/packages/synctex/",
  },
  {
    name: "@texfolia/codemirror-lang-latex",
    desc: "LaTeX and BibTeX language support for CodeMirror 6.",
    href: "https://docs.texfolia.com/developers/packages/codemirror-lang-latex/",
  },
] as const;

const compilerSpecs = [
  {
    value: "3 engines",
    label: "pdfLaTeX, XeLaTeX, LuaLaTeX",
    detail:
      "Choose the TeX Live engine per project without installing local distributions or managing packages.",
  },
  {
    value: "5 min",
    label: "Priority build timeout",
    detail:
      "Headroom for dense TikZ diagrams, PGFPlots figures, and multi-chapter theses on Pro and Team.",
  },
  {
    value: "50 MiB",
    label: "Source workspace limit",
    detail:
      "Keep chapters, high-resolution figures, custom class files, and bibliographies in one repository.",
  },
  {
    value: "$0.10/hr",
    label: "Transparent overage rate",
    detail:
      "Monthly compile allowances are included on every plan; extra compute draws from prepaid credit.",
  },
] as const;

export function AgentSection() {
  return (
    <Section id="agent">
      <SectionHeader
        title="Review changes faster with built-in AI and inline suggestions."
        subtitle="Propose direct LaTeX replacements, delegate citation and figure updates, and confirm every edit compiles cleanly before it lands in your manuscript."
        action={
          <a
            href="https://docs.texfolia.com/ai-assistant/"
            class={marketing.textLink}
          >
            Read AI assistant docs
            <ArrowUpRight aria-hidden="true" />
          </a>
        }
      />

      <div class={marketing.featurePair}>
        <div class={marketing.featureCard}>
          <div>
            <h3 class={marketing.cellTitle}>
              Inline reviews and suggested changes
            </h3>
            <p class={marketing.cellLead}>
              Highlight any equation, table, or paragraph to leave a comment or
              propose an exact LaTeX edit. Accept suggestions in one click and
              keep the build green.
            </p>
          </div>
          <ReviewSuggestionMiniature />
        </div>

        <div class={marketing.featureCard}>
          <div>
            <h3 class={marketing.cellTitle}>
              Connect Claude, Cursor, and Codex over MCP
            </h3>
            <p class={marketing.cellLead}>
              Give external coding agents scoped access to your live projects
              over Texfolia&apos;s OAuth 2.1 Model Context Protocol server.
            </p>
          </div>
          <McpAgentMiniature />
        </div>
      </div>
    </Section>
  );
}

export function CollaborationSection() {
  return (
    <Section id="collaboration">
      <SectionHeader
        title="Collaborate in real time. Stay synced with Git."
        subtitle="Edit the same manuscript together without merge conflicts, jump between source and PDF with SyncTeX, and push clean revisions to GitHub or GitLab."
        action={
          <a
            href="https://docs.texfolia.com/collaboration/"
            class={marketing.textLink}
          >
            Collaboration docs
            <ArrowUpRight aria-hidden="true" />
          </a>
        }
      />

      <div class={marketing.featurePair}>
        <div class={marketing.featureCard}>
          <div>
            <h3 class={marketing.cellTitle}>
              Multiplayer editing with instant SyncTeX
            </h3>
            <p class={marketing.cellLead}>
              CRDT-backed editing merges keystrokes across browsers while live
              cursors show where coauthors are working. Click any LaTeX line to
              highlight its matching block in the PDF.
            </p>
          </div>
          <LiveCoeditMiniature />
        </div>

        <div class={marketing.featureCard}>
          <div>
            <h3 class={marketing.cellTitle}>Two-way GitHub and GitLab sync</h3>
            <p class={marketing.cellLead}>
              Branch for peer-review revisions, review file diffs before
              committing, and pull updates from teammates working locally.
            </p>
          </div>
          <GitSyncMiniature />
        </div>
      </div>

      <div class={marketing.capabilityList}>
        <For each={workspaceCapabilities}>
          {(item) => {
            const Icon = item.icon;
            return (
              <div class={marketing.capabilityItem}>
                <span class={marketing.capabilityIcon} aria-hidden="true">
                  <Icon />
                </span>
                <h3 class={marketing.capabilityTitle}>{item.title}</h3>
                <p class={marketing.capabilityBody}>{item.body}</p>
              </div>
            );
          }}
        </For>
      </div>
    </Section>
  );
}

export function DeveloperSection() {
  return (
    <Section id="developers">
      <SectionHeader
        title="One open toolchain, from browser to CI."
        subtitle="Format, lint, and compile with the same configuration locally, in your editor, and in automated pipelines—powered by MIT-licensed packages."
        action={
          <a
            href="https://docs.texfolia.com/developers/"
            class={marketing.textLink}
          >
            Developer documentation
            <ArrowUpRight aria-hidden="true" />
          </a>
        }
      />

      <Tabs
        variant="pill"
        defaultValue="cli"
        class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5"
      >
        <div class="flex min-w-0 items-center justify-between gap-4">
          <TabsList aria-label="Developer tools" class="max-w-full">
            <TabsTab value="cli">
              <TabsTabIcon>
                <Terminal aria-hidden="true" />
              </TabsTabIcon>
              <span>CLI &amp; Linter</span>
            </TabsTab>
            <TabsTab value="lsp">
              <TabsTabIcon>
                <Code2 aria-hidden="true" />
              </TabsTabIcon>
              <span>Language Server</span>
            </TabsTab>
            <TabsTab value="api">
              <TabsTabIcon>
                <Cpu aria-hidden="true" />
              </TabsTabIcon>
              <span>Compile API</span>
            </TabsTab>
            <TabsTab value="mcp">
              <TabsTabIcon>
                <Plug aria-hidden="true" />
              </TabsTabIcon>
              <span>MCP Server</span>
            </TabsTab>
            <TabsIndicator />
          </TabsList>
        </div>

        <div class={marketing.devPanel}>
          <TabsPanel value="cli">
            <div class="grid gap-8 p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  Enforce clean LaTeX in terminal and CI
                </h3>
                <p class={marketing.cellLead}>
                  Run the{" "}
                  <code class="text-foreground font-mono text-xs">
                    texfolia
                  </code>{" "}
                  CLI locally or in GitHub Actions to catch unmatched braces,
                  unused labels, and formatting drift before TeX compiles.
                </p>
                <div class="mt-6 flex flex-wrap gap-5">
                  <a
                    href="https://docs.texfolia.com/developers/packages/cli/"
                    class={marketing.textLink}
                  >
                    CLI reference
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                  <a
                    href="https://docs.texfolia.com/developers/packages/lint/"
                    class={marketing.textLink}
                  >
                    Lint rules
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
              </div>
              <div
                class={[marketing.codeWell, "grid gap-2 lg:col-span-7"]}
                translate="no"
              >
                <div>
                  <span class={marketing.codePrompt}>$ </span>
                  <span class={marketing.codeCmd}>texfolia lint main.tex</span>
                </div>
                <div>
                  main.tex:14:22:{" "}
                  <span class={marketing.codeErr}>error[unmatched-brace]</span>:
                  Unclosed brace &quot;{"{"}&quot;
                </div>
                <div>
                  main.tex:28:9:{" "}
                  <span class={marketing.codeWarn}>warning[unused-label]</span>:
                  Label &quot;eq:old-bound&quot; is never referenced
                </div>
                <div class="border-border mt-2 border-t pt-2">
                  <span class={marketing.codePrompt}>$ </span>
                  <span class={marketing.codeCmd}>texfolia fmt --check .</span>
                </div>
                <div class={marketing.codeOk}>
                  Checked 12 files in 4ms · all formatted
                </div>
              </div>
            </div>
          </TabsPanel>

          <TabsPanel value="lsp">
            <div class="grid gap-8 p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  Diagnostics and completions in VS Code and Zed
                </h3>
                <p class={marketing.cellLead}>
                  Define formatting, lint rules, and entry points once in{" "}
                  <code class="text-foreground font-mono text-xs">
                    texfolia.toml
                  </code>{" "}
                  so local editors match the web workspace.
                </p>
                <div class="mt-6">
                  <a
                    href="https://docs.texfolia.com/developers/lsp/"
                    class={marketing.textLink}
                  >
                    Language server guide
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
              </div>
              <div
                class={[marketing.codeWell, "grid gap-1 lg:col-span-7"]}
                translate="no"
              >
                <div class="border-border text-foreground mb-1 border-b pb-2 text-xs">
                  texfolia.toml
                </div>
                <div>
                  <span class={marketing.codeAccent}>[project]</span>
                </div>
                <div>
                  main ={" "}
                  <span class={marketing.codeOk}>&quot;main.tex&quot;</span>
                </div>
                <div>
                  engine ={" "}
                  <span class={marketing.codeOk}>&quot;pdflatex&quot;</span>
                </div>
                <div class="mt-2">
                  <span class={marketing.codeAccent}>[lint]</span>
                </div>
                <div>
                  unmatched-brace ={" "}
                  <span class={marketing.codeOk}>&quot;error&quot;</span>
                </div>
                <div>
                  line-length = <span class={marketing.codeWarn}>100</span>
                </div>
              </div>
            </div>
          </TabsPanel>

          <TabsPanel value="api">
            <div class="grid gap-8 p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  Automated PDF builds over HTTP
                </h3>
                <p class={marketing.cellLead}>
                  Post a project archive from CI or custom scripts and receive a
                  compiled PDF or structured TeX compiler log in one request.
                </p>
                <div class="mt-6">
                  <a
                    href="https://docs.texfolia.com/developers/compile-api/"
                    class={marketing.textLink}
                  >
                    Compile API reference
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
              </div>
              <div
                class={[marketing.codeWell, "grid gap-2 lg:col-span-7"]}
                translate="no"
              >
                <div>
                  <span class={marketing.codeAccent}>POST</span>{" "}
                  <span class={marketing.codeCmd}>/api/v1/compile</span>
                </div>
                <div>
                  <span class={marketing.codePrompt}>Authorization: </span>
                  Bearer txf_live_••••••••
                </div>
                <div>
                  <span class={marketing.codePrompt}>Content-Type: </span>
                  multipart/form-data
                </div>
                <div class="border-border mt-2 grid gap-1 border-t pt-2">
                  <div class="flex gap-6">
                    <span class={marketing.codeOk}>200 OK</span>
                    <span>application/pdf</span>
                  </div>
                  <div class="flex gap-6">
                    <span class={marketing.codeErr}>422 Unprocessable</span>
                    <span>text/plain (compiler log)</span>
                  </div>
                </div>
              </div>
            </div>
          </TabsPanel>

          <TabsPanel value="mcp">
            <div class="grid gap-8 p-6 sm:p-8 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  First-party Model Context Protocol endpoint
                </h3>
                <p class={marketing.cellLead}>
                  Authorize any MCP-compatible client to inspect chapters, apply
                  scoped edits, and trigger verified builds under your account
                  permissions.
                </p>
                <div class="mt-6">
                  <a
                    href="https://docs.texfolia.com/mcp/"
                    class={marketing.textLink}
                  >
                    MCP setup guide
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
              </div>
              <div
                class={[marketing.codeWell, "grid gap-1 lg:col-span-7"]}
                translate="no"
              >
                <div>{"{"}</div>
                <div>
                  {"  "}&quot;mcpServers&quot;: {"{"}
                </div>
                <div>
                  {"    "}&quot;texfolia&quot;: {"{"}
                </div>
                <div>
                  {"      "}&quot;url&quot;:{" "}
                  <span class={marketing.codeOk}>
                    &quot;https://texfolia.com/mcp&quot;
                  </span>
                </div>
                <div>{"    }"}</div>
                <div>{"  }"}</div>
                <div>{"}"}</div>
              </div>
            </div>
          </TabsPanel>
        </div>

        <div class={marketing.packageList}>
          <For each={packages}>
            {(pkg) => (
              <a href={pkg.href} class={marketing.packageTile}>
                <div class="flex items-center justify-between gap-2">
                  <span class={marketing.packageName}>{pkg.name}</span>
                  <ArrowUpRight
                    class="text-muted-foreground size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>
                <p class={marketing.packageDesc}>{pkg.desc}</p>
              </a>
            )}
          </For>
        </div>
      </Tabs>
    </Section>
  );
}

export function CompilerSection() {
  return (
    <Section id="compiler">
      <SectionHeader
        title="Cloud TeX Live without local setup."
        subtitle="Compile on isolated cloud workers with pdfLaTeX, XeLaTeX, and LuaLaTeX preinstalled. Stream updated PDFs straight to the preview as soon as builds finish."
        action={
          <a
            href="https://docs.texfolia.com/cloud-compilation/"
            class={marketing.textLink}
          >
            Cloud compilation docs
            <ArrowUpRight aria-hidden="true" />
          </a>
        }
      />

      <div class={marketing.metricGrid}>
        <For each={compilerSpecs}>
          {(spec) => (
            <div class={marketing.metricCard}>
              <span class={marketing.metricFigure}>{spec.value}</span>
              <div>
                <h3 class={marketing.ledgerLabel}>{spec.label}</h3>
                <p class={marketing.ledgerDetail}>{spec.detail}</p>
              </div>
            </div>
          )}
        </For>
      </div>
    </Section>
  );
}

export function ClosingCta() {
  return (
    <section class={marketing.manifestoBand}>
      <div class={marketing.manifestoGlow} aria-hidden="true" />
      <Container class="relative z-10">
        <div class="mx-auto flex max-w-2xl flex-col items-center">
          <h2 class={marketing.manifestoTitle}>
            Start your next paper in seconds.
          </h2>
          <p class="text-muted-foreground mt-5 max-w-lg text-base leading-relaxed text-pretty sm:text-lg">
            Create a project from scratch, link a Git repository, or upload an
            existing LaTeX folder—free to start.
          </p>
          <div class="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Button
              size="lg"
              class="h-11 px-6"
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
              variant="ghost"
              class="text-muted-foreground hover:text-foreground h-11 px-5"
              render={(props) => (
                <a {...props} href="/pricing">
                  {props.children}
                </a>
              )}
            >
              View pricing
            </Button>
          </div>
          <div class="text-muted-foreground mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs">
            <span class="inline-flex items-center gap-1.5">
              <ShieldCheck class="size-3.5" aria-hidden="true" />
              <span>
                Sign in with GitHub, GitLab, Google, Microsoft, or email
              </span>
            </span>
            <span class="inline-flex items-center gap-1.5">
              <BookOpen class="size-3.5" aria-hidden="true" />
              <span>MIT open-source LaTeX packages</span>
            </span>
          </div>
        </div>
      </Container>
    </section>
  );
}
