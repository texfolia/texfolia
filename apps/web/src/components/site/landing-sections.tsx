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

export function AgentSection() {
  return (
    <Section id="agent">
      <SectionHeader
        title="Review edits in the source."
        subtitle="Ask an agent to check a citation or revise a figure in your research paper. Read the proposed LaTeX and decide which changes to keep."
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
            <h3 class={marketing.cellTitle}>Suggest a change</h3>
            <p class={marketing.cellLead}>
              Select an equation or paragraph to leave a comment. If you know
              the fix, suggest the replacement directly.
            </p>
          </div>
          <ReviewSuggestionMiniature />
        </div>

        <div class={marketing.featureCard}>
          <div>
            <h3 class={marketing.cellTitle}>Bring your own AI assistant</h3>
            <p class={marketing.cellLead}>
              Connect Claude, Cursor or Codex through MCP. Choose which projects
              your assistant can access.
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
        title="Two ways to write together."
        subtitle="Draft a report together in the browser, or use your local editor and sync through GitHub or GitLab."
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
            <h3 class={marketing.cellTitle}>Edit in real time</h3>
            <p class={marketing.cellLead}>
              Follow your coauthors’ cursors as they type. Click a line of LaTeX
              to find it in the PDF, or jump back from the PDF to the source.
            </p>
          </div>
          <LiveCoeditMiniature />
        </div>

        <div class={marketing.featureCard}>
          <div>
            <h3 class={marketing.cellTitle}>Sync with Git</h3>
            <p class={marketing.cellLead}>
              Create a branch for reviewer feedback, compare edits before
              committing and pull in your coauthors’ changes.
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
        title="Check your LaTeX before you commit."
        subtitle="Share formatting and lint rules across the web editor, your terminal and your build pipeline. The tools are open source under the MIT license."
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
                  Catch errors before you compile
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
                <h3 class={marketing.cellTitle}>Connect an MCP client</h3>
                <p class={marketing.cellLead}>
                  Give your assistant permission to read chapters, suggest edits
                  and compile the project.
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
        title="Compile without installing TeX."
        subtitle="Build papers, reports and presentation slides with TeX Live in the cloud. The PDF updates beside your source after each build."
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
          <h2 class={marketing.manifestoTitle}>Already have a draft?</h2>
          <p class="text-muted-foreground mt-5 max-w-lg text-base leading-relaxed text-pretty sm:text-lg">
            Upload your LaTeX files, import a Git repository or start with a
            blank project for free.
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
