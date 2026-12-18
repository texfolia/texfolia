import { For } from "solid-js";

import { Container, Wordmark } from "./site-section";

import marketing from "./site.module.css";

const footerColumns = [
  {
    heading: "Product",
    links: [
      { label: "Editor", href: "/#workspace" },
      { label: "Agent", href: "/#agent" },
      { label: "Compiler", href: "/#compiler" },
      { label: "Pricing", href: "/pricing" },
    ],
  },
  {
    heading: "Developers",
    links: [
      { label: "Documentation", href: "https://docs.texfolia.com/" },
      {
        label: "Language server",
        href: "https://docs.texfolia.com/developers/lsp/",
      },
      {
        label: "CLI & formatter",
        href: "https://docs.texfolia.com/developers/packages/cli/",
      },
      {
        label: "Compile API",
        href: "https://docs.texfolia.com/developers/compile-api/",
      },
      { label: "MCP server", href: "https://docs.texfolia.com/mcp/" },
    ],
  },
  {
    heading: "Open source",
    links: [
      {
        label: "@texfolia/latex",
        href: "https://docs.texfolia.com/developers/packages/latex/",
      },
      {
        label: "@texfolia/lint",
        href: "https://docs.texfolia.com/developers/packages/lint/",
      },
      {
        label: "@texfolia/fmt",
        href: "https://docs.texfolia.com/developers/packages/fmt/",
      },
      {
        label: "@texfolia/synctex",
        href: "https://docs.texfolia.com/developers/packages/synctex/",
      },
      { label: "GitHub", href: "https://github.com/texfolia/texfolia" },
    ],
  },
  {
    heading: "Account & legal",
    links: [
      { label: "Sign in", href: "/login" },
      { label: "Projects", href: "/projects" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer class="mt-auto border-t border-white/[0.06] bg-(--ui-background)">
      <Container>
        <div class="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_repeat(4,minmax(0,1fr))] lg:py-16">
          <div class="flex flex-col justify-between gap-6">
            <div class="grid gap-3">
              <Wordmark />
              <p class="text-muted-foreground max-w-[14.5rem] text-[0.8125rem] leading-relaxed">
                Collaborative LaTeX editing, review, and cloud TeX Live builds.
              </p>
            </div>
            <div class="text-muted-foreground inline-flex items-center gap-2 text-xs">
              <span
                class="bg-success inline-block size-2 rounded-full"
                aria-hidden="true"
              />
              <span>TeX Live cloud &amp; MIT packages</span>
            </div>
          </div>

          <For each={footerColumns}>
            {(column) => (
              <nav aria-label={column.heading}>
                <h2 class="text-foreground mb-3.5 text-xs font-medium">
                  {column.heading}
                </h2>
                <ul class={marketing.footerList}>
                  <For each={column.links}>
                    {(link) => (
                      <li>
                        <a
                          href={link.href}
                          target={
                            link.href.startsWith("/#") ? "_self" : undefined
                          }
                        >
                          {link.label}
                        </a>
                      </li>
                    )}
                  </For>
                </ul>
              </nav>
            )}
          </For>
        </div>

        <div class="text-muted-foreground flex flex-wrap items-center justify-between gap-4 border-t py-6 text-xs">
          <span>© {new Date().getFullYear()} Texfolia</span>
          <div class="flex flex-wrap items-center gap-6">
            <a
              href="/privacy"
              class="text-muted-foreground hover:text-foreground"
            >
              Privacy
            </a>
            <a
              href="/terms"
              class="text-muted-foreground hover:text-foreground"
            >
              Terms
            </a>
            <a
              href="https://github.com/texfolia/texfolia"
              class="text-muted-foreground hover:text-foreground font-mono"
            >
              github.com/texfolia
            </a>
          </div>
        </div>
      </Container>
    </footer>
  );
}
