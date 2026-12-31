import {
  ArrowRight02Icon,
  ArrowUpRight01Icon,
  Cancel01Icon,
  Menu01Icon,
  UnfoldMoreIcon,
} from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { createNavigationMenuController } from "@ui-sdk/react/navigation-menu";
import { cn } from "cn";
import { Fragment, useState, useSyncExternalStore } from "react";

import { Icon } from "#components/ui/icon.tsx";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

import { LogoMark } from "./logo-mark.tsx";
import { PathLink } from "./path-link.tsx";
import { Button } from "./ui/button.tsx";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "./ui/navigation-menu.tsx";
import { Separator } from "./ui/separator.tsx";

type NavItem = { href: string; title: string; detail: string };

type NavSection = { heading?: string; items: readonly NavItem[] };

type NavGroup = {
  label: string;
  width: "wide" | "triple";
  sections: readonly NavSection[];
  footer: { note?: string; label: string; href: string };
};

const groups: readonly NavGroup[] = [
  {
    label: "Product",
    width: "wide",
    sections: [
      {
        heading: "Workspace",
        items: [
          {
            href: "/#workspace",
            title: "Editor",
            detail: "Write with a live PDF preview.",
          },
          {
            href: "/#agent",
            title: "Agent",
            detail: "Find citations and review edits.",
          },
          {
            href: "/#collaboration",
            title: "Collaboration",
            detail: "Co-edit live and review suggestions.",
          },
          {
            href: "/#git",
            title: "Git",
            detail: "Sync with GitHub or GitLab.",
          },
        ],
      },
      {
        heading: "Platform",
        items: [
          {
            href: "/#developers",
            title: "MCP server",
            detail: "Connect Claude, Cursor, or Codex to your manuscripts.",
          },
        ],
      },
    ],
    footer: {
      label: "Start writing",
      href: "/projects",
    },
  },
  {
    label: "Solutions",
    width: "wide",
    sections: [
      {
        heading: "By role",
        items: [
          {
            href: "/#agent",
            title: "Research",
            detail: "Check citations and review changes to a paper.",
          },
          {
            href: "/pricing",
            title: "Students",
            detail: "Write coursework, lab reports, and theses in any browser.",
          },
          {
            href: "/#collaboration",
            title: "Labs & teams",
            detail:
              "Share compile hours, templates, and drafts across your group.",
          },
        ],
      },
      {
        heading: "By format",
        items: [
          {
            href: "/#collaboration",
            title: "Reports",
            detail: "Draft a report with your team and track revisions.",
          },
          {
            href: "/#workspace",
            title: "Presentations",
            detail: "Build slides and preview the PDF as you work.",
          },
          {
            href: "/#compiler",
            title: "Books & theses",
            detail:
              "Organize multi-chapter manuscripts with a single bibliography.",
          },
        ],
      },
    ],
    footer: {
      note: "Plans for individuals, students, and research groups",
      label: "Compare plans",
      href: "/pricing",
    },
  },
  {
    label: "Resources",
    width: "triple",
    sections: [
      {
        heading: "Docs",
        items: [
          {
            href: "https://docs.texfolia.com/",
            title: "Docs",
            detail: "Guides for writing, reviewing, and publishing papers.",
          },
        ],
      },
      {
        heading: "Packages",
        items: [
          {
            href: "https://docs.texfolia.com/developers/packages/cli/",
            title: "CLI",
            detail: "Lint and format LaTeX from your terminal or CI.",
          },
          {
            href: "https://docs.texfolia.com/developers/packages/lint/",
            title: "Linter",
            detail: "Fast Rust LaTeX linter with safe and unsafe fixes.",
          },
          {
            href: "https://docs.texfolia.com/developers/packages/fmt/",
            title: "Formatter",
            detail: "Deterministic LaTeX formatter compiled to WebAssembly.",
          },
          {
            href: "https://docs.texfolia.com/developers/packages/latex/",
            title: "Parser",
            detail: "Lezer LaTeX parser, config, and shared diagnostics.",
          },
          {
            href: "https://docs.texfolia.com/developers/packages/synctex/",
            title: "SyncTeX",
            detail: "Zero-dependency source-to-PDF position mapping.",
          },
        ],
      },
      {
        heading: "Extensions",
        items: [
          {
            href: "https://docs.texfolia.com/developers/lsp/",
            title: "Language server",
            detail: "Diagnostics, outline, and completions for editors.",
          },
          {
            href: "https://docs.texfolia.com/developers/lsp/#vs-code",
            title: "VS Code",
            detail: "Official Texfolia extension for VS Code.",
          },
          {
            href: "https://docs.texfolia.com/developers/lsp/#zed",
            title: "Zed",
            detail: "Native LaTeX language support in Zed.",
          },
          {
            href: "https://docs.texfolia.com/developers/packages/codemirror-lang-latex/",
            title: "CodeMirror LaTeX",
            detail: "LaTeX and BibTeX language support for CodeMirror 6.",
          },
        ],
      },
    ],
    footer: {
      note: "Open-source LaTeX parser, linter, and formatter",
      label: "GitHub",
      href: "https://github.com/texfolia/texfolia",
    },
  },
];

function onScroll(listener: () => void) {
  window.addEventListener("scroll", listener, { passive: true });
  return () => window.removeEventListener("scroll", listener);
}

export function Header() {
  const signedIn = Boolean(useQuery(viewerQuery).data?.user);
  const isPricing = useLocation({
    select: ({ pathname }) => pathname === "/pricing",
  });
  const scrolled = useSyncExternalStore(
    onScroll,
    () => window.scrollY > 0,
    () => false,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [controller] = useState(createNavigationMenuController);
  const account = signedIn
    ? ({ to: "/projects", label: "Projects" } as const)
    : ({ to: "/login", label: "Log in" } as const);

  return (
    <>
      <Button
        render={<a href="#main" />}
        size="sm"
        className="absolute -top-20 left-4 z-50 focus:top-3"
      >
        Skip to content
      </Button>
      <header
        id="site-header"
        data-scrolled={scrolled ? "" : undefined}
        className="data-scrolled:border-border data-scrolled:bg-background/80 sticky top-0 z-40 border-b border-transparent bg-transparent transition-[background-color,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-scrolled:backdrop-blur-xl motion-reduce:transition-none"
      >
        <div className="mx-auto grid h-14 w-[min(74rem,100%-clamp(2rem,7vw,6rem))] grid-cols-[1fr_auto] items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
          <div className="flex justify-self-start">
            <Link
              to="/"
              className="text-foreground inline-flex items-center gap-2 text-[0.9375rem] font-medium tracking-[-0.02em] no-underline transition-opacity duration-150 hover:opacity-85"
            >
              <LogoMark className="size-5" />
              <span>Texfolia</span>
            </Link>
          </div>
          <div className="hidden justify-self-center sm:flex">
            <NavigationMenu aria-label="Main" controller={controller}>
              <NavigationMenuList>
                {groups.map((group) => (
                  <NavigationMenuItem key={group.label} value={group.label}>
                    <NavigationMenuTrigger className="group">
                      <span>{group.label}</span>
                      <Icon
                        icon={UnfoldMoreIcon}
                        className="text-muted-foreground group-hover:text-foreground group-data-open:text-foreground size-3.5 shrink-0 transition-colors duration-150"
                        strokeWidth={1.75}
                      />
                    </NavigationMenuTrigger>
                    <NavigationMenuContent keepMounted>
                      <div
                        className={cn(
                          "flex max-w-[calc(100vw-2rem)] flex-col gap-1.5 p-1.5",
                          group.width === "triple" ? "w-[56rem]" : "w-[45rem]",
                        )}
                      >
                        <div className="border-border bg-background flex items-stretch overflow-hidden rounded-lg border">
                          {group.sections.map((section, index) => (
                            <Fragment key={section.heading ?? index}>
                              {index > 0 && (
                                <Separator
                                  orientation="vertical"
                                  decorative
                                  className="m-0 h-auto self-stretch"
                                />
                              )}
                              <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
                                {section.heading && (
                                  <p className="text-muted-foreground px-2.5 pt-0.5 text-xs leading-4 font-medium">
                                    {section.heading}
                                  </p>
                                )}
                                <ul className="m-0 flex w-full list-none flex-col gap-0.5 p-0">
                                  {section.items.map((item) => (
                                    <li key={item.title}>
                                      <NavigationMenuLink
                                        render={<PathLink href={item.href} />}
                                        variant="panel"
                                      >
                                        <span className="text-foreground block text-sm leading-5 font-medium">
                                          {item.title}
                                        </span>
                                        <span className="text-muted-foreground mt-0.5 block text-[0.8125rem] leading-[1.45]">
                                          {item.detail}
                                        </span>
                                      </NavigationMenuLink>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            </Fragment>
                          ))}
                        </div>
                        <div className="flex items-center justify-end gap-4 px-2.5 py-1.5">
                          {group.footer.note && (
                            <span className="text-muted-foreground mr-auto text-xs leading-4">
                              {group.footer.note}
                            </span>
                          )}
                          <NavigationMenuLink
                            render={<PathLink href={group.footer.href} />}
                            variant="footer"
                          >
                            <span>{group.footer.label}</span>
                            {group.footer.href.startsWith("https:") ? (
                              <Icon
                                icon={ArrowUpRight01Icon}
                                className="size-3.5"
                              />
                            ) : (
                              <Icon
                                icon={ArrowRight02Icon}
                                className="size-3.5"
                              />
                            )}
                          </NavigationMenuLink>
                        </div>
                      </div>
                    </NavigationMenuContent>
                  </NavigationMenuItem>
                ))}
                <NavigationMenuItem>
                  <NavigationMenuLink
                    render={<Link to="/pricing" />}
                    current={isPricing}
                    onPointerEnter={() => controller.close()}
                  >
                    Pricing
                  </NavigationMenuLink>
                </NavigationMenuItem>
              </NavigationMenuList>
              <NavigationMenuIndicator followHover />
              <NavigationMenuViewport
                side="bottom"
                align="center"
                sideOffset={8}
                collisionPadding={16}
                anchor="#site-header"
              />
            </NavigationMenu>
          </div>
          <div className="flex items-center gap-2 justify-self-end">
            <Button size="lg" render={<Link to={account.to} />}>
              {account.label}
            </Button>
            <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
              <DialogTrigger
                aria-label="Navigation menu"
                className="text-foreground hover:bg-accent inline-flex size-9 items-center justify-center rounded-md border-0 bg-transparent transition-colors duration-140 sm:hidden"
              >
                <Icon icon={Menu01Icon} className="size-5" strokeWidth={1.75} />
              </DialogTrigger>
              <DialogContent className="bg-background text-foreground fixed inset-0 z-60 m-0 flex h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden rounded-none border-0 p-0 shadow-none transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-ending-style:-translate-y-1.5 data-ending-style:opacity-0 data-starting-style:-translate-y-1.5 data-starting-style:opacity-0 motion-reduce:transition-none">
                <DialogTitle className="sr-only">Navigation menu</DialogTitle>
                <div className="border-border flex h-14 shrink-0 items-center justify-between border-b px-4">
                  <Link
                    className="text-foreground inline-flex items-center gap-2 text-[0.9375rem] font-medium tracking-[-0.02em] no-underline"
                    to="/"
                    onClick={() => setMobileOpen(false)}
                  >
                    <LogoMark className="size-5" />
                    <span>Texfolia</span>
                  </Link>
                  <DialogClose
                    aria-label="Close navigation"
                    className="text-foreground hover:bg-accent inline-flex size-9 items-center justify-center rounded-md border-0 bg-transparent transition-colors duration-140"
                  >
                    <Icon
                      icon={Cancel01Icon}
                      className="size-5"
                      strokeWidth={1.75}
                    />
                  </DialogClose>
                </div>
                <nav
                  aria-label="Mobile"
                  className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 pt-2 pb-6"
                >
                  {groups.map((group) => (
                    <Fragment key={group.label}>
                      <div className="grid gap-0.5">
                        <span className="text-muted-foreground px-2 pb-1 text-sm font-medium">
                          {group.label}
                        </span>
                        {group.sections
                          .flatMap(({ items }) => items)
                          .map((item) => (
                            <PathLink
                              key={item.title}
                              href={item.href}
                              className="text-foreground hover:bg-accent flex min-h-11 shrink-0 items-center justify-between rounded-md px-2 py-2 text-base leading-6 font-medium tracking-[-0.015em] no-underline transition-colors duration-140"
                              onClick={() => setMobileOpen(false)}
                            >
                              <span>{item.title}</span>
                              {item.href.startsWith("https:") && (
                                <Icon
                                  icon={ArrowUpRight01Icon}
                                  className="text-muted-foreground size-4"
                                  strokeWidth={1.75}
                                />
                              )}
                            </PathLink>
                          ))}
                      </div>
                      <Separator decorative />
                    </Fragment>
                  ))}
                  <Link
                    to="/pricing"
                    className="text-foreground hover:bg-accent flex min-h-11 shrink-0 items-center justify-between rounded-md px-2 py-2 text-base leading-6 font-medium tracking-[-0.015em] no-underline transition-colors duration-140"
                    onClick={() => setMobileOpen(false)}
                  >
                    <span>Pricing</span>
                  </Link>
                </nav>
                <div className="border-border bg-background grid shrink-0 gap-2.5 border-t px-5 py-5">
                  <Button
                    render={<Link to={account.to} />}
                    size="lg"
                    className="w-full"
                    onClick={() => setMobileOpen(false)}
                  >
                    {account.label}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </header>
    </>
  );
}
