import { Link } from "@tanstack/react-router";

import { LogoMark } from "./icons/logo-mark.tsx";
import { PathLink } from "./path-link.tsx";

const footerColumns = [
  {
    heading: "Product",
    links: [
      { label: "Editor", href: "/#workspace" },
      { label: "Agent", href: "/#agent" },
      { label: "Collaboration", href: "/#collaboration" },
      { label: "Developers & MCP", href: "/#developers" },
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

export function Footer() {
  return (
    <footer className="border-border bg-background text-foreground mt-auto border-t">
      <div className="mx-auto max-w-6xl px-5">
        <div className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_repeat(4,minmax(0,1fr))] lg:py-16">
          <div className="flex flex-col items-start gap-3 sm:col-span-2 lg:col-span-1">
            <Link
              to="/"
              className="text-foreground inline-flex items-center gap-2 text-[0.9375rem] font-semibold tracking-tight"
            >
              <LogoMark className="size-5" />
              <span>Texfolia</span>
            </Link>
            <span className="text-muted-foreground text-xs">
              © {new Date().getFullYear()} Texfolia
            </span>
          </div>
          {footerColumns.map((column) => (
            <nav key={column.heading} aria-label={column.heading}>
              <h2 className="text-foreground mb-3.5 text-xs font-semibold">
                {column.heading}
              </h2>
              <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[0.8125rem]">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <PathLink
                      href={link.href}
                      className="text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {link.label}
                    </PathLink>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
    </footer>
  );
}
