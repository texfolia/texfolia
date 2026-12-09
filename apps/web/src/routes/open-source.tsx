import { IconArrowUpRight } from "@tabler/icons-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import {
  ContentPage,
  ContentSection,
  CopyableCode,
  textLink,
} from "#/components/content-page";
import { pageHead } from "#/lib/head";

const repository = "https://github.com/texfolia/texfolia";
const tree = `${repository}/tree/main`;
const blob = `${repository}/blob/main`;

const parts = [
  {
    title: "Web app",
    path: "apps/web",
    description:
      "The editor, real-time collaboration, the AI assistant, the MCP server, and this website.",
  },
  {
    title: "Compiler",
    path: "apps/compiler",
    description: "The Go service that builds PDFs with TeX Live and latexmk.",
  },
  {
    title: "LaTeX toolchain",
    path: "packages",
    description:
      "The formatter, linter, language server, CodeMirror language support, SyncTeX reader, and the other libraries the editor is built on. The Rust core is in crates.",
  },
];

// Keep in step with the alpha note in apps/docs/content/docs/developers/index.mdx.
const tools: {
  name: string;
  description: string;
  docs: string;
  source: string;
  status?: string;
}[] = [
  {
    name: "texfolia",
    description:
      "The command-line tool: format and lint LaTeX, and start a project from a template.",
    docs: "https://docs.texfolia.com/developers/packages/cli/",
    source: `${tree}/packages/cli`,
  },
  {
    name: "texfolia lsp",
    description:
      "Formatting, lint diagnostics, and quick fixes in VS Code, Neovim, Helix, and any other LSP client.",
    docs: "https://docs.texfolia.com/developers/lsp/",
    source: `${tree}/crates/texfolia_lsp`,
  },
  {
    name: "@texfolia/lint",
    description:
      "A LaTeX linter with fixable rules, in place of ChkTeX and lacheck.",
    docs: "https://docs.texfolia.com/developers/packages/lint/",
    source: `${tree}/packages/lint`,
  },
  {
    name: "@texfolia/fmt",
    description: "The Texfolia LaTeX formatter, compiled to WebAssembly.",
    docs: "https://docs.texfolia.com/developers/packages/fmt/",
    source: `${tree}/packages/fmt`,
  },
  {
    name: "@texfolia/latex",
    description:
      "The toolchain’s shared parser, texfolia.toml config, and diagnostics format.",
    docs: "https://docs.texfolia.com/developers/packages/latex/",
    source: `${tree}/packages/latex`,
  },
  {
    name: "@texfolia/codemirror-lang-latex",
    description: "LaTeX, BibTeX, and BibTeX style support for CodeMirror 6.",
    docs: "https://docs.texfolia.com/developers/packages/codemirror-lang-latex/",
    source: `${tree}/packages/codemirror-lang-latex`,
  },
  {
    name: "@texfolia/synctex",
    description:
      "Reads SyncTeX files and searches from source to PDF and back.",
    docs: "https://docs.texfolia.com/developers/packages/synctex/",
    source: `${tree}/packages/synctex`,
    status: "Not on npm yet",
  },
  {
    name: "@texfolia/latex-prose",
    description:
      "Extracts a document’s prose with source ranges, for word counts and spell checking.",
    docs: "https://docs.texfolia.com/developers/packages/latex-prose/",
    source: `${tree}/packages/latex-prose`,
    status: "Not on npm yet",
  },
  {
    name: "texfolia/skills",
    description:
      "Skills that teach coding agents to write, fix, and lay out LaTeX.",
    docs: "/skills",
    source: "https://github.com/texfolia/skills",
  },
];

function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
    >
      {children}
      <IconArrowUpRight aria-hidden="true" className="size-4" />
    </a>
  );
}

function OpenSource() {
  return (
    <ContentPage
      title="Open source"
      lead={
        <>
          Texfolia is built in the open. The web app, the compiler, and the
          LaTeX toolchain are on{" "}
          <a href={repository} className={textLink}>
            GitHub
          </a>{" "}
          under the MIT License.
        </>
      }
    >
      <ContentSection
        id="whats-open"
        title="What’s open source"
        description={
          <>
            Everything in{" "}
            <a href={repository} className={textLink}>
              texfolia/texfolia
            </a>
            .
          </>
        }
      >
        <ul className="divide-y border-y">
          {parts.map((part) => (
            <li
              key={part.path}
              className="grid gap-2 py-5 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-baseline sm:gap-6"
            >
              <h3 className="font-medium">{part.title}</h3>
              <p className="text-muted-foreground text-sm leading-6 text-pretty">
                {part.description}
              </p>
              <ExternalLink href={`${tree}/${part.path}`}>
                <span className="font-mono">{part.path}</span>
              </ExternalLink>
            </li>
          ))}
        </ul>
        <p className="max-w-prose">
          Not included: the hosted service at texfolia.com (its servers,
          databases, and the projects people store there) and the Texfolia name
          and logos. The MIT License covers the code, not the name. Use it to
          refer to Texfolia, not to name your own product, service, or fork. See
          the{" "}
          <Link to="/brand" className={textLink}>
            brand guidelines
          </Link>
          .
        </p>
      </ContentSection>

      <ContentSection
        id="tools"
        title="Tools you can use on their own"
        description="None of them need a Texfolia account or Texfolia’s servers."
      >
        <p className="max-w-prose">
          The command-line tool, which includes the language server, and most of
          the libraries are alpha releases on npm. Install the command with:
        </p>
        <CopyableCode
          label="install command"
          code="npm install -g texfolia@alpha"
        />
        <ul className="divide-y border-y">
          {tools.map((tool) => (
            <li
              key={tool.name}
              className="grid gap-2 py-5 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto] sm:items-baseline sm:gap-6"
            >
              <h3 className="flex flex-col gap-1 font-mono text-sm font-medium break-words">
                {tool.name}
                {tool.status && (
                  <span className="text-muted-foreground font-sans text-xs font-normal">
                    {tool.status}
                  </span>
                )}
              </h3>
              <p className="text-muted-foreground text-sm leading-6 text-pretty">
                {tool.description}
              </p>
              <div className="flex gap-5">
                <a
                  href={tool.docs}
                  className="text-muted-foreground hover:text-foreground rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
                >
                  {tool.docs === "/skills" ? "Overview" : "Docs"}
                  <span className="sr-only"> for {tool.name}</span>
                </a>
                <ExternalLink href={tool.source}>
                  Source
                  <span className="sr-only"> of {tool.name}</span>
                </ExternalLink>
              </div>
            </li>
          ))}
        </ul>
      </ContentSection>

      <ContentSection id="licenses" title="Licenses">
        <p className="max-w-prose">
          Texfolia’s code is under the{" "}
          <a href={`${blob}/LICENSE`} className={textLink}>
            MIT License
          </a>
          , and each published package carries its own copy. Texfolia builds on
          many other open-source projects, such as TeX Live, tex-fmt,
          CodeMirror, and Yjs, each under its own license. They’re listed in{" "}
          <a href={`${blob}/ACKNOWLEDGEMENTS.md`} className={textLink}>
            ACKNOWLEDGEMENTS.md
          </a>
          .
        </p>
      </ContentSection>

      <ContentSection id="contribute" title="Contribute">
        <p className="max-w-prose">
          Texfolia is pre-release and isn’t accepting pull requests yet. Bug
          reports and feature ideas are welcome as{" "}
          <a href={`${repository}/issues/new/choose`} className={textLink}>
            GitHub issues
          </a>
          . Report security problems privately, as described in the{" "}
          <a href={`${blob}/.github/SECURITY.md`} className={textLink}>
            security policy
          </a>
          .
        </p>
        <ul className="flex flex-col gap-2">
          <li>
            <a href={`${blob}/.github/CONTRIBUTING.md`} className={textLink}>
              Contributing guide
            </a>
            : run Texfolia locally and the checks to run before you push.
          </li>
          <li>
            <a href={`${blob}/docs/README.md`} className={textLink}>
              Contributor docs
            </a>
            : architecture, development, CI, and how each feature works.
          </li>
          <li>
            <a href={`${blob}/.github/CODE_OF_CONDUCT.md`} className={textLink}>
              Code of conduct
            </a>
          </li>
        </ul>
      </ContentSection>
    </ContentPage>
  );
}

export const Route = createFileRoute("/open-source")({
  head: () =>
    pageHead({
      title: "Open source | Texfolia",
      description:
        "Texfolia's web app, compiler, and LaTeX toolchain are MIT-licensed on GitHub. Use the formatter, linter, language server, and agent skills on their own.",
    }),
  component: OpenSource,
});
