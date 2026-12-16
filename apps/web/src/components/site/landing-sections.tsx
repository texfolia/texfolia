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
  ArchFrame,
  Container,
  Section,
  SectionHeader,
} from "~/components/site/section";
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

const thesisPoints = [
  { num: "01", label: "Autonomous authorship" },
  { num: "02", label: "Collective real-time flow" },
  { num: "03", label: "Open-source foundation" },
  { num: "04", label: "Instant cloud momentum" },
] as const;

const workspaceCapabilities = [
  {
    icon: Keyboard,
    title: "Keyboard-first craft",
    body: "Fast LaTeX and BibTeX syntax trees, multi-cursor edits, command palette, and native Vim.",
  },
  {
    icon: SpellCheck,
    title: "Math-aware prose",
    body: "Grammar and spelling checks that read your argument and stay out of equations and macros.",
  },
  {
    icon: Link2,
    title: "Living review links",
    body: "Share a read-only link to your manuscript and latest PDF with advisors without adding seats.",
  },
  {
    icon: Users,
    title: "Built for entire labs",
    body: "Shared billing, pooled compile capacity, and role-based access across every paper in your group.",
  },
] as const;

const packages = [
  {
    name: "@texfolia/latex",
    desc: "Grammar, config parser, and shared diagnostics.",
    href: "https://docs.texfolia.com/developers/packages/latex/",
  },
  {
    name: "@texfolia/lint",
    desc: "Fixable LaTeX lint rules built in Rust.",
    href: "https://docs.texfolia.com/developers/packages/lint/",
  },
  {
    name: "@texfolia/fmt",
    desc: "Deterministic formatter compiled to WebAssembly.",
    href: "https://docs.texfolia.com/developers/packages/fmt/",
  },
  {
    name: "@texfolia/synctex",
    desc: "Zero-dependency SyncTeX source-to-PDF reader.",
    href: "https://docs.texfolia.com/developers/packages/synctex/",
  },
  {
    name: "@texfolia/codemirror-lang-latex",
    desc: "LaTeX and BibTeX support for CodeMirror 6.",
    href: "https://docs.texfolia.com/developers/packages/codemirror-lang-latex/",
  },
] as const;

const momentumMetrics = [
  {
    value: "3",
    label: "Full TeX Live engines",
    detail:
      "Switch cleanly between pdfLaTeX, XeLaTeX, and LuaLaTeX per manuscript with zero local setup.",
  },
  {
    value: "5 min",
    label: "High-priority ceiling",
    detail:
      "Long builds for dense TikZ diagrams, PGFPlots, and multi-chapter theses on Pro and Team.",
  },
  {
    value: "50 MiB",
    label: "Complete paper workspaces",
    detail:
      "Chapters, high-resolution figures, custom class files, and bibliographies in one place.",
  },
  {
    value: "$0.10",
    label: "Per extra compute hour",
    detail:
      "Generous monthly allowances on every plan. Additional compile time draws on prepaid credit at cost.",
  },
] as const;

export function ThesisStrip() {
  return (
    <div class={marketing.thesisStrip}>
      <For each={thesisPoints}>
        {(item) => (
          <div class={marketing.thesisItem}>
            <span class={marketing.thesisNum}>{item.num}</span>
            <span class={marketing.thesisLabel}>{item.label}</span>
          </div>
        )}
      </For>
    </div>
  );
}

function McpHubDiagram() {
  return (
    <svg
      viewBox="0 0 360 220"
      fill="none"
      aria-hidden="true"
      class={marketing.diagramSvg}
    >
      <defs>
        <radialGradient id="mcp-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.16)" />
          <stop offset="100%" stop-color="rgba(255,255,255,0)" />
        </radialGradient>
      </defs>
      <circle cx="180" cy="110" r="96" fill="url(#mcp-halo)" />
      <circle
        cx="180"
        cy="110"
        r="74"
        stroke="rgba(255,255,255,0.08)"
        stroke-dasharray="2 4"
      />
      <path
        d="M68 54 L142 96 M68 166 L142 124 M292 54 L218 96 M292 166 L218 124"
        stroke="rgba(255,255,255,0.18)"
        stroke-width="1"
      />
      <rect
        x="136"
        y="86"
        width="88"
        height="48"
        rx="8"
        fill="#14161a"
        stroke="rgba(255,255,255,0.34)"
      />
      <text
        x="180"
        y="108"
        text-anchor="middle"
        fill="#f4f5f6"
        font-size="11"
        font-family="monospace"
        font-weight="500"
      >
        /mcp
      </text>
      <text
        x="180"
        y="123"
        text-anchor="middle"
        fill="#8f949e"
        font-size="9"
        font-family="sans-serif"
      >
        OAuth 2.1
      </text>

      <rect
        x="16"
        y="36"
        width="76"
        height="34"
        rx="6"
        fill="#101114"
        stroke="rgba(255,255,255,0.14)"
      />
      <text
        x="54"
        y="57"
        text-anchor="middle"
        fill="#d4d7de"
        font-size="11"
        font-family="sans-serif"
      >
        Claude
      </text>

      <rect
        x="268"
        y="36"
        width="76"
        height="34"
        rx="6"
        fill="#101114"
        stroke="rgba(255,255,255,0.14)"
      />
      <text
        x="306"
        y="57"
        text-anchor="middle"
        fill="#d4d7de"
        font-size="11"
        font-family="sans-serif"
      >
        Cursor
      </text>

      <rect
        x="16"
        y="150"
        width="76"
        height="34"
        rx="6"
        fill="#101114"
        stroke="rgba(255,255,255,0.14)"
      />
      <text
        x="54"
        y="171"
        text-anchor="middle"
        fill="#d4d7de"
        font-size="11"
        font-family="sans-serif"
      >
        Codex
      </text>

      <rect
        x="268"
        y="150"
        width="76"
        height="34"
        rx="6"
        fill="#101114"
        stroke="rgba(255,255,255,0.22)"
      />
      <text
        x="306"
        y="171"
        text-anchor="middle"
        fill="#f4f5f6"
        font-size="11"
        font-family="sans-serif"
      >
        Texfolia
      </text>
    </svg>
  );
}

function SyncBeamDiagram() {
  return (
    <svg
      viewBox="0 0 540 168"
      fill="none"
      aria-hidden="true"
      class={marketing.diagramSvg}
    >
      <defs>
        <linearGradient id="sync-beam" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="rgba(255,255,255,0.55)" />
          <stop offset="50%" stop-color="rgba(255,255,255,0.9)" />
          <stop offset="100%" stop-color="rgba(255,255,255,0.35)" />
        </linearGradient>
      </defs>

      <rect
        x="0.5"
        y="8.5"
        width="234"
        height="150"
        rx="6"
        fill="#0b0c0e"
        stroke="rgba(255,255,255,0.1)"
      />
      <text x="14" y="28" fill="#696e78" font-size="10" font-family="monospace">
        sections/proofs.tex
      </text>
      <line x1="1" y1="38" x2="234" y2="38" stroke="rgba(255,255,255,0.07)" />
      <rect
        x="8"
        y="62"
        width="218"
        height="26"
        rx="3"
        fill="rgba(255,255,255,0.065)"
      />
      <rect x="8" y="62" width="2" height="26" fill="rgba(255,255,255,0.8)" />
      <text
        x="18"
        y="79"
        fill="#f4f5f6"
        font-size="10.5"
        font-family="monospace"
      >
        |x(t)| \le A e^{"{"}-\gamma t{"}"}
      </text>
      <rect x="184" y="45" width="38" height="14" rx="3" fill="#66c7a8" />
      <text
        x="203"
        y="55"
        text-anchor="middle"
        fill="#0c0d0f"
        font-size="9"
        font-family="sans-serif"
        font-weight="600"
      >
        Maya
      </text>
      <line
        x1="184"
        y1="59"
        x2="184"
        y2="88"
        stroke="#66c7a8"
        stroke-width="1.5"
      />
      <text
        x="18"
        y="112"
        fill="#5f646e"
        font-size="10"
        font-family="monospace"
      >
        \end{"{"}lemma{"}"}
      </text>
      <text
        x="18"
        y="134"
        fill="#5f646e"
        font-size="10"
        font-family="monospace"
      >
        \begin{"{"}proof{"}"}
      </text>

      <path
        d="M235 75 C268 75, 272 88, 305 88"
        stroke="url(#sync-beam)"
        stroke-width="1.5"
      />
      <circle cx="235" cy="75" r="3" fill="#f4f5f6" />
      <circle cx="305" cy="88" r="3" fill="#f4f5f6" />

      <rect
        x="305.5"
        y="8.5"
        width="234"
        height="150"
        rx="6"
        fill="#131519"
        stroke="rgba(255,255,255,0.12)"
      />
      <text
        x="320"
        y="28"
        fill="#8f949e"
        font-size="10"
        font-family="monospace"
      >
        main.pdf · p.1
      </text>
      <line x1="306" y1="38" x2="539" y2="38" stroke="rgba(255,255,255,0.07)" />
      <rect x="321" y="52" width="202" height="92" rx="3" fill="#ecebe8" />
      <text
        x="335"
        y="71"
        fill="#191b1f"
        font-size="10"
        font-family="Georgia, serif"
        font-weight="700"
      >
        Lemma 1.1 (Exponential bound).
      </text>
      <rect
        x="331"
        y="78"
        width="182"
        height="22"
        rx="2"
        fill="rgba(22,23,26,0.09)"
        stroke="rgba(22,23,26,0.34)"
      />
      <text
        x="338"
        y="93"
        fill="#16171a"
        font-size="10.5"
        font-family="Georgia, serif"
        font-style="italic"
      >
        For every t ≥ 0, |x(t)| ≤ A e⁻ᵞᵗ.
      </text>
      <rect
        x="335"
        y="110"
        width="144"
        height="5"
        rx="2.5"
        fill="rgba(22,23,26,0.16)"
      />
      <rect
        x="335"
        y="122"
        width="112"
        height="5"
        rx="2.5"
        fill="rgba(22,23,26,0.12)"
      />
    </svg>
  );
}

function BranchGraphDiagram() {
  return (
    <svg
      viewBox="0 0 360 168"
      fill="none"
      aria-hidden="true"
      class={marketing.diagramSvg}
    >
      <path
        d="M36 46 H324"
        stroke="rgba(255,255,255,0.22)"
        stroke-width="1.5"
      />
      <path
        d="M96 46 C126 46, 126 112, 158 112 H248 C274 112, 274 46, 304 46"
        stroke="rgba(255,255,255,0.58)"
        stroke-width="1.5"
      />
      <circle
        cx="48"
        cy="46"
        r="5"
        fill="#101114"
        stroke="rgba(255,255,255,0.45)"
        stroke-width="1.5"
      />
      <circle
        cx="96"
        cy="46"
        r="5"
        fill="#101114"
        stroke="rgba(255,255,255,0.65)"
        stroke-width="1.5"
      />
      <circle
        cx="176"
        cy="112"
        r="5"
        fill="#101114"
        stroke="#f4f5f6"
        stroke-width="1.5"
      />
      <circle
        cx="236"
        cy="112"
        r="5"
        fill="#101114"
        stroke="#f4f5f6"
        stroke-width="1.5"
      />
      <circle cx="304" cy="46" r="6" fill="#f4f5f6" />

      <text x="48" y="28" fill="#696e78" font-size="10" font-family="monospace">
        main
      </text>
      <text
        x="158"
        y="136"
        fill="#d4d7de"
        font-size="10"
        font-family="monospace"
      >
        revisions/camera-ready
      </text>
      <text
        x="278"
        y="28"
        fill="#52b788"
        font-size="10"
        font-family="monospace"
      >
        verified
      </text>
    </svg>
  );
}

export function AgentSection() {
  return (
    <Section id="agent">
      <SectionHeader
        index="01"
        label="Agentic authorship"
        title="Write with intelligence that understands the proof."
        subtitle="Software changed when agents entered the editor. Research deserves the same leap. Work beside an agent that reads your manuscript, refines equations and figures, and verifies every change before you accept it."
        action={
          <a
            href="https://docs.texfolia.com/ai-assistant/"
            class={marketing.textLink}
          >
            Explore the agent
            <ArrowUpRight aria-hidden="true" />
          </a>
        }
      />

      <ArchFrame rim>
        <div class={marketing.archSplitWide}>
          <div class={marketing.archCell}>
            <div>
              <h3 class={marketing.cellTitle}>
                Verified reasoning, not chat transcripts
              </h3>
              <p class={marketing.cellLead}>
                Stop copying fragile LaTeX out of a sidebar. The agent edits
                your chapters in place, compiles the manuscript to confirm zero
                errors, and hands you a reversible diff.
              </p>
            </div>

            <div class={marketing.plate} translate="no">
              <div class={marketing.agentStepList}>
                <div class={marketing.agentStep}>
                  <span>01 · Read context</span>
                  <span class={marketing.codeCmd}>main.tex + proofs.tex</span>
                </div>
                <div class={[marketing.agentStep, marketing.agentStepActive]}>
                  <span>02 · Patch table &amp; citations</span>
                  <span class={marketing.codeOk}>+12 -3 lines</span>
                </div>
                <div class={marketing.agentStep}>
                  <span>03 · Verify build</span>
                  <span class={marketing.codeOk}>pdflatex · 0 errors</span>
                </div>
              </div>

              <div class="mt-4 grid gap-1 font-mono text-xs">
                <div class={marketing.codeErr}>
                  - \begin{"{"}tabular{"}"}
                  {"{"}lcc{"}"}
                </div>
                <div class={marketing.codeOk}>
                  + \begin{"{"}tabular{"}"}
                  {"{"}@{"{"}
                  {"}"}l S[table-format=2.2] S[table-format=1.3]@{"{"}
                  {"}"}
                  {"}"}
                </div>
                <div class={marketing.codePrompt}>
                  {"  "}Method &amp; {"{"}PSNR{"}"} &amp; {"{"}Time (s){"}"} \\
                </div>
              </div>
              <div class={marketing.plateFade} aria-hidden="true" />
            </div>
          </div>

          <div class={marketing.archCell}>
            <div>
              <h3 class={marketing.cellTitle}>
                Bring any agent into your paper
              </h3>
              <p class={marketing.cellLead}>
                Connect Claude, Cursor, or Codex directly to your live
                manuscripts over Texfolia&apos;s first-party Model Context
                Protocol endpoint.
              </p>
            </div>

            <div class={[marketing.plate, "flex items-center justify-center"]}>
              <McpHubDiagram />
            </div>
          </div>
        </div>
      </ArchFrame>
    </Section>
  );
}

export function CollaborationSection() {
  return (
    <Section id="collaboration">
      <SectionHeader
        index="02"
        label="Collective flow"
        title="Every coauthor, in the same moment."
        subtitle="Great papers are rarely written alone. Texfolia turns solitary drafts into a shared living canvas where an entire lab moves together across browsers, branches, and time zones."
        action={
          <a
            href="https://docs.texfolia.com/collaboration/"
            class={marketing.textLink}
          >
            Read collaboration guide
            <ArrowUpRight aria-hidden="true" />
          </a>
        }
      />

      <ArchFrame rim>
        <div class={marketing.archSplitWide}>
          <div class={marketing.archCell}>
            <div>
              <h3 class={marketing.cellTitle}>
                Source and page, bound together
              </h3>
              <p class={marketing.cellLead}>
                Keystrokes merge cleanly while live cursors show where every
                coauthor is working. Jump effortlessly between any LaTeX line
                and its exact typeset box.
              </p>
            </div>
            <div class={marketing.plate}>
              <SyncBeamDiagram />
            </div>
          </div>

          <div class={marketing.archCell}>
            <div>
              <h3 class={marketing.cellTitle}>
                Living history beside your code
              </h3>
              <p class={marketing.cellLead}>
                Sync manuscripts two ways with GitHub and GitLab. Branch for
                revisions, inspect diffs, and push camera-ready updates without
                leaving your flow.
              </p>
            </div>
            <div class={[marketing.plate, "flex items-center"]}>
              <BranchGraphDiagram />
            </div>
          </div>
        </div>

        <div class={marketing.capabilityBand}>
          <For each={workspaceCapabilities}>
            {(item) => {
              const Icon = item.icon;
              return (
                <div class={marketing.capabilityCell}>
                  <Icon aria-hidden="true" />
                  <h3 class={marketing.capabilityTitle}>{item.title}</h3>
                  <p class={marketing.capabilityBody}>{item.body}</p>
                </div>
              );
            }}
          </For>
        </div>
      </ArchFrame>
    </Section>
  );
}

export function DeveloperSection() {
  return (
    <Section id="developers">
      <SectionHeader
        index="03"
        label="Open foundation"
        title="Crafted for the tools you already love."
        subtitle="Your manuscripts should never be trapped in one browser tab. One open toolchain powers the web workspace, your local editor, and automated checks in CI."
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
        class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6"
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

        <ArchFrame rim>
          <TabsPanel value="cli">
            <div class="grid gap-8 p-7 sm:p-9 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  Catch manuscript drift in milliseconds
                </h3>
                <p class={marketing.cellLead}>
                  Run the{" "}
                  <code class="text-foreground font-mono text-xs">
                    texfolia
                  </code>{" "}
                  CLI locally or in CI to check formatting, unmatched braces,
                  and broken references before TeX ever starts.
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
            <div class="grid gap-8 p-7 sm:p-9 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  Native intelligence in Zed and VS Code
                </h3>
                <p class={marketing.cellLead}>
                  Define formatting, lint rules, and entry points once in{" "}
                  <code class="text-foreground font-mono text-xs">
                    texfolia.toml
                  </code>{" "}
                  and share identical behavior across local editors and the web.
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
            <div class="grid gap-8 p-7 sm:p-9 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  Typeset manuscripts from any pipeline
                </h3>
                <p class={marketing.cellLead}>
                  Send a project archive over HTTP from CI or custom tools and
                  receive a clean compiled PDF or structured compiler log.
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
            <div class="grid gap-8 p-7 sm:p-9 lg:grid-cols-12 lg:items-center">
              <div class="lg:col-span-5">
                <h3 class={marketing.cellTitle}>
                  An open protocol for writing agents
                </h3>
                <p class={marketing.cellLead}>
                  Attach any MCP-compatible agent to read chapters, make scoped
                  edits, and trigger verified builds under your account.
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

          <div class={marketing.packageRail}>
            <For each={packages}>
              {(pkg) => (
                <a href={pkg.href} class={marketing.packageCell}>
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
        </ArchFrame>
      </Tabs>
    </Section>
  );
}

export function CompilerSection() {
  return (
    <Section id="compiler">
      <SectionHeader
        index="04"
        label="Pure momentum"
        title="Zero setup. Instant momentum."
        subtitle="Open a link and start thinking. Every manuscript compiles on fast, isolated cloud infrastructure that stays quiet until your paper is ready to submit."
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

      <div class={marketing.ledgerFrame}>
        <div class={marketing.archRim} aria-hidden="true" />
        <div class={marketing.ledgerGrid}>
          <For each={momentumMetrics}>
            {(spec) => (
              <div class={marketing.ledgerCell}>
                <span class={marketing.ledgerFigure}>{spec.value}</span>
                <div>
                  <h3 class={marketing.ledgerLabel}>{spec.label}</h3>
                  <p class={marketing.ledgerDetail}>{spec.detail}</p>
                </div>
              </div>
            )}
          </For>
        </div>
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
          <h2 class={marketing.manifestoTitle}>Write what comes next.</h2>
          <p class="text-muted-foreground mt-5 max-w-lg text-base leading-relaxed text-pretty sm:text-lg">
            A new standard for researchers, labs, and the agents writing
            alongside them.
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
              Open Texfolia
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
              Pricing
            </Button>
          </div>
          <div class="text-muted-foreground mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs">
            <span class="inline-flex items-center gap-1.5">
              <ShieldCheck class="size-3.5" aria-hidden="true" />
              <span>GitHub, GitLab, Google, Microsoft, or email code</span>
            </span>
            <span class="inline-flex items-center gap-1.5">
              <BookOpen class="size-3.5" aria-hidden="true" />
              <span>MIT open-source LaTeX foundation</span>
            </span>
          </div>
        </div>
      </Container>
    </section>
  );
}
