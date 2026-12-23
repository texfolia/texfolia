import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "@ui-sdk/react/tabs";
import { ArrowRight, ArrowUpRight, Code2, Plug, Terminal } from "lucide-react";

import { PathLink } from "./path-link.tsx";

import styles from "./developer-section.module.css";
import marketing from "./site.module.css";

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
      {
        label: "CLI reference",
        href: "https://docs.texfolia.com/developers/packages/cli/",
      },
      {
        label: "Lint rules",
        href: "https://docs.texfolia.com/developers/packages/lint/",
      },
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
    links: [
      {
        label: "Language server docs",
        href: "https://docs.texfolia.com/developers/lsp/",
      },
    ],
    example: `# texfolia.toml
[project]
main = "main.tex"
engine = "pdflatex"

[lint]
unmatched-brace = "error"
line-length = 100`,
  },
  {
    id: "mcp",
    label: "MCP Server",
    Icon: Plug,
    title: "Connect an MCP client",
    description:
      "Give your agent permission to read chapters, suggest edits and compile the project.",
    links: [
      {
        label: "Manage MCP connections",
        href: "/settings/connections",
      },
    ],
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
    <section
      id="developers"
      className="scroll-mt-20 border-t border-white/[0.06] py-20 lg:py-32"
    >
      <div className={marketing.container}>
        <header className="mb-10 flex flex-col justify-between gap-4 sm:mb-14 lg:flex-row lg:items-end lg:gap-12">
          <div className="max-w-2xl">
            <h2 className={marketing.sectionTitle}>
              Check your LaTeX before you commit.
            </h2>
            <p className={marketing.sectionLead}>
              Open-source tooling shared across the editor, terminal, and CI.
            </p>
          </div>
          <a
            className={`${marketing.textLink} shrink-0`}
            href="https://docs.texfolia.com/developers/"
          >
            Developer documentation <ArrowUpRight aria-hidden="true" />
          </a>
        </header>
        <Tabs
          defaultValue="cli"
          className={`${styles.tools} grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5`}
        >
          <TabsList aria-label="Developer tools" className="w-fit max-w-full">
            {tools.map((tool) => (
              <TabsTab key={tool.id} value={tool.id}>
                <TabsTabIcon>
                  <tool.Icon aria-hidden="true" />
                </TabsTabIcon>
                <span>{tool.label}</span>
              </TabsTab>
            ))}
            <TabsIndicator />
          </TabsList>
          <div className={marketing.bentoGrid}>
            <div className="p-6 sm:p-8 lg:min-h-[18.5rem]">
              {tools.map((tool) => (
                <TabsPanel key={tool.id} value={tool.id}>
                  <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
                    <div className="lg:col-span-5">
                      <h3 className={marketing.cellTitle}>{tool.title}</h3>
                      <p className={marketing.cellLead}>{tool.description}</p>
                      <div className="mt-6 flex flex-wrap gap-5">
                        {tool.links.map((link) => (
                          <PathLink
                            key={link.href}
                            href={link.href}
                            className={marketing.textLink}
                          >
                            {link.label}
                            {link.href.startsWith("https:") ? (
                              <ArrowUpRight aria-hidden="true" />
                            ) : (
                              <ArrowRight aria-hidden="true" />
                            )}
                          </PathLink>
                        ))}
                      </div>
                    </div>
                    <pre
                      className={`${styles.codeBlock} lg:col-span-7`}
                      translate="no"
                    >
                      {tool.example}
                    </pre>
                  </div>
                </TabsPanel>
              ))}
            </div>
            <div className="grid divide-y divide-white/[0.07] border-t border-white/[0.07] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
              {packages.map((pkg) => (
                <a
                  key={pkg.name}
                  href={pkg.href}
                  className={styles.packageTile}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-foreground font-mono text-[11.5px] font-medium">
                      {pkg.name}
                    </span>
                    <ArrowUpRight
                      className="text-muted-foreground size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-muted-foreground text-[12px] leading-relaxed">
                    {pkg.desc}
                  </p>
                </a>
              ))}
            </div>
          </div>
        </Tabs>
      </div>
    </section>
  );
}
