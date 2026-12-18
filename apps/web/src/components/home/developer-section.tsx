import { ArrowUpRight, Code2, Cpu, Plug, Terminal } from "@lucide/solid";
import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "@ui-sdk/solid/tabs";
import { For } from "solid-js";

import { Section } from "~/components/site-section";
import { Card } from "~/components/ui/card";

import styles from "./developer-section.module.css";
import marketing from "~/components/site.module.css";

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

const tools = [
  {
    id: "cli",
    label: "CLI & Linter",
    Icon: Terminal,
    title: "Catch errors before you compile",
    description:
      "Run the texfolia CLI locally or in GitHub Actions to catch unmatched braces, unused labels, and formatting drift before TeX compiles.",
    links: [
      { label: "CLI reference", path: "developers/packages/cli/" },
      { label: "Lint rules", path: "developers/packages/lint/" },
    ],
    example: `$ texfolia lint main.tex
main.tex:14:22: error[unmatched-brace]: Unclosed brace "{"
main.tex:28:9: warning[unused-label]: Label "eq:old-bound" is never referenced

$ texfolia fmt --check .
Checked 12 files in 4ms · all formatted`,
  },
  {
    id: "lsp",
    label: "Language Server",
    Icon: Code2,
    title: "Diagnostics and completions in VS Code and Zed",
    description:
      "Define formatting, lint rules, and entry points once in texfolia.toml so local editors match the web workspace.",
    links: [{ label: "Language server guide", path: "developers/lsp/" }],
    example: `# texfolia.toml
[project]
main = "main.tex"
engine = "pdflatex"

[lint]
unmatched-brace = "error"
line-length = 100`,
  },
  {
    id: "api",
    label: "Compile API",
    Icon: Cpu,
    title: "Automated PDF builds over HTTP",
    description:
      "Post a project archive from CI or custom scripts and receive a compiled PDF or structured TeX compiler log in one request.",
    links: [
      { label: "Compile API reference", path: "developers/compile-api/" },
    ],
    example: `POST /api/v1/compile
Authorization: Bearer txf_live_••••••••
Content-Type: multipart/form-data

200 OK    application/pdf
422 Unprocessable    text/plain (compiler log)`,
  },
  {
    id: "mcp",
    label: "MCP Server",
    Icon: Plug,
    title: "Connect an MCP client",
    description:
      "Give your agent permission to read chapters, suggest edits and compile the project.",
    links: [{ label: "MCP setup guide", path: "mcp/" }],
    example: `{
  "mcpServers": {
    "texfolia": {
      "url": "https://texfolia.com/mcp"
    }
  }
}`,
  },
];

export function DeveloperSection() {
  return (
    <Section
      id="developers"
      title="Check your LaTeX before you commit."
      subtitle="Share formatting and lint rules across the web editor, your terminal and your build pipeline. The tools are open source under the MIT license."
      href="https://docs.texfolia.com/developers/"
      link="Developer documentation"
    >
      <Tabs
        defaultValue="cli"
        class={[styles.tools, "grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5"]}
      >
        <TabsList aria-label="Developer tools" class="w-fit max-w-full">
          <For each={tools}>
            {(tool) => (
              <TabsTab value={tool.id}>
                <TabsTabIcon>
                  <tool.Icon aria-hidden="true" />
                </TabsTabIcon>
                <span>{tool.label}</span>
              </TabsTab>
            )}
          </For>
          <TabsIndicator />
        </TabsList>
        <Card class="justify-center overflow-hidden lg:min-h-[19.5rem]">
          <For each={tools}>
            {(tool) => (
              <TabsPanel value={tool.id}>
                <div class="grid gap-8 lg:grid-cols-12 lg:items-center">
                  <div class="lg:col-span-5">
                    <h3 class={marketing.cellTitle}>{tool.title}</h3>
                    <p class={marketing.cellLead}>{tool.description}</p>
                    <div class="mt-6 flex flex-wrap gap-5">
                      <For each={tool.links}>
                        {(link) => (
                          <a
                            href={`https://docs.texfolia.com/${link.path}`}
                            class={marketing.textLink}
                          >
                            {link.label}
                            <ArrowUpRight aria-hidden="true" />
                          </a>
                        )}
                      </For>
                    </div>
                  </div>
                  <pre
                    class="bg-background overflow-x-auto rounded-xl border p-5 font-mono text-[0.8125rem] leading-relaxed wrap-anywhere whitespace-pre-wrap lg:col-span-7"
                    translate="no"
                  >
                    <code>{tool.example}</code>
                  </pre>
                </div>
              </TabsPanel>
            )}
          </For>
        </Card>
        <div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <For each={packages}>
            {(pkg) => (
              <a href={pkg.href} class={styles.packageTile}>
                <div class="flex items-center justify-between gap-2">
                  <span class="text-foreground font-mono text-xs font-medium">
                    {pkg.name}
                  </span>
                  <ArrowUpRight
                    class="text-muted-foreground size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>
                <p class="text-muted-foreground text-xs leading-relaxed">
                  {pkg.desc}
                </p>
              </a>
            )}
          </For>
        </div>
      </Tabs>
    </Section>
  );
}
