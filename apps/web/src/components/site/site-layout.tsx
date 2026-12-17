import {
  ArrowUpRight,
  Bot,
  Code2,
  Cpu,
  FileCode2,
  GitBranch,
  Menu,
  Plug,
  Terminal,
  X,
} from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Separator } from "@ui-sdk/solid/separator";
import { createMemo, For, Show, type ParentProps } from "solid-js";

import { Container, Wordmark } from "~/components/site/section";
import { Button } from "~/components/ui/button";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "~/components/ui/navigation-menu";
import { loadAccountId } from "~/data/auth/flows";

import marketing from "~/styles/marketing.module.css";

export { Wordmark };

const productLinks = [
  {
    href: "/#workspace",
    title: "Editor workspace",
    detail: "Split source and SyncTeX PDF with live CRDT cursors.",
    icon: FileCode2,
  },
  {
    href: "/#agent",
    title: "Reviews & AI assistant",
    detail: "Inline suggestions, citation lookups, and verified LaTeX edits.",
    icon: Bot,
  },
  {
    href: "/#collaboration",
    title: "GitHub & GitLab sync",
    detail: "Switch branches, review diffs, and push straight from the IDE.",
    icon: GitBranch,
  },
  {
    href: "/#compiler",
    title: "Cloud TeX Live",
    detail: "Isolated pdfLaTeX, XeLaTeX, and LuaLaTeX build workers.",
    icon: Cpu,
  },
] as const;

const developerLinks = [
  {
    href: "/#developers",
    title: "CLI & formatter",
    detail: "Rust linter and formatter for terminals and CI checks.",
    icon: Terminal,
  },
  {
    href: "https://docs.texfolia.com/developers/lsp/",
    title: "Language server",
    detail: "Diagnostics, outline, and completions in Zed and VS Code.",
    icon: Code2,
    external: true,
  },
  {
    href: "https://docs.texfolia.com/developers/compile-api/",
    title: "Compile API",
    detail: "POST projects from CI and receive PDFs or TeX logs.",
    icon: Cpu,
    external: true,
  },
  {
    href: "https://docs.texfolia.com/mcp/",
    title: "MCP server",
    detail: "Connect Claude, Cursor, or Codex to your manuscripts.",
    icon: Plug,
    external: true,
  },
] as const;

const footerColumns = [
  {
    heading: "Product",
    links: [
      { label: "Editor workspace", href: "/#workspace" },
      { label: "AI agent", href: "/#agent" },
      { label: "Cloud compiler", href: "/#compiler" },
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

function SiteHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const signedIn = createMemo(() => loadAccountId());
  const isPricing = () => location.pathname === "/pricing";

  return (
    <header class={marketing.header}>
      <Container class={marketing.headerInner}>
        <Wordmark />

        <div class={marketing.headerRight}>
          <NavigationMenu aria-label="Main" class="hidden sm:flex">
            <NavigationMenuList>
              <NavigationMenuItem value="product">
                <NavigationMenuTrigger>Product</NavigationMenuTrigger>
                <NavigationMenuContent keepMounted>
                  <ul class={marketing.navGridWide}>
                    <For each={productLinks}>
                      {(item) => {
                        const Icon = item.icon;
                        return (
                          <li>
                            <NavigationMenuLink
                              href={item.href}
                              target="_self"
                              class={marketing.navCardLink}
                            >
                              <NavigationMenuLinkIcon
                                class={marketing.navCardIcon}
                              >
                                <Icon aria-hidden="true" />
                              </NavigationMenuLinkIcon>
                              <span class="min-w-0">
                                <span class={marketing.navCardTitle}>
                                  {item.title}
                                </span>
                                <span class={marketing.navCardDetail}>
                                  {item.detail}
                                </span>
                              </span>
                            </NavigationMenuLink>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </NavigationMenuContent>
              </NavigationMenuItem>

              <NavigationMenuItem value="developers">
                <NavigationMenuTrigger>Developers</NavigationMenuTrigger>
                <NavigationMenuContent keepMounted>
                  <ul class={marketing.navGridWide}>
                    <For each={developerLinks}>
                      {(item) => {
                        const Icon = item.icon;
                        return (
                          <li>
                            <NavigationMenuLink
                              href={item.href}
                              target={
                                "external" in item && item.external
                                  ? undefined
                                  : "_self"
                              }
                              class={marketing.navCardLink}
                            >
                              <NavigationMenuLinkIcon
                                class={marketing.navCardIcon}
                              >
                                <Icon aria-hidden="true" />
                              </NavigationMenuLinkIcon>
                              <span class="min-w-0">
                                <span class={marketing.navCardTitle}>
                                  {item.title}
                                </span>
                                <span class={marketing.navCardDetail}>
                                  {item.detail}
                                </span>
                              </span>
                            </NavigationMenuLink>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </NavigationMenuContent>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink href="/pricing" current={isPricing()}>
                  Pricing
                </NavigationMenuLink>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink href="https://docs.texfolia.com/">
                  <span>Docs</span>
                  <ArrowUpRight
                    class="size-3"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </NavigationMenuLink>
              </NavigationMenuItem>
            </NavigationMenuList>
            <NavigationMenuViewport
              align="end"
              sideOffset={10}
              collisionPadding={12}
            />
          </NavigationMenu>

          <Button
            class="h-8 px-3.5 text-[0.8125rem]"
            onClick={() => navigate(signedIn() ? "/projects" : "/login")}
          >
            {signedIn() ? "Projects" : "Sign in"}
          </Button>

          <Dialog>
            <DialogTrigger
              aria-label="Navigation menu"
              class={marketing.mobileNavTrigger}
            >
              <Menu class="size-5" strokeWidth={1.75} aria-hidden="true" />
            </DialogTrigger>
            <DialogContent class={marketing.mobileMenuDialog}>
              <DialogTitle class="sr-only">Navigation menu</DialogTitle>
              <div class={marketing.mobileMenuTop}>
                <DialogClose
                  render={(closeProps) => (
                    <Wordmark
                      class={[
                        marketing.wordmark,
                        typeof closeProps.class === "string"
                          ? closeProps.class
                          : undefined,
                      ].join(" ")}
                    />
                  )}
                />
                <DialogClose
                  aria-label="Close navigation"
                  class={marketing.mobileMenuClose}
                >
                  <X class="size-5" strokeWidth={1.75} aria-hidden="true" />
                </DialogClose>
              </div>

              <nav aria-label="Mobile" class={marketing.mobileMenuBody}>
                <div class={marketing.mobileMenuGroup}>
                  <span class={marketing.mobileMenuLabel}>Product</span>
                  <For each={productLinks}>
                    {(item) => (
                      <DialogClose
                        render={(closeProps) => (
                          <a
                            {...closeProps}
                            href={item.href}
                            target="_self"
                            class={marketing.mobileMenuLink}
                          >
                            <span>{item.title}</span>
                          </a>
                        )}
                      />
                    )}
                  </For>
                </div>

                <Separator decorative />

                <div class={marketing.mobileMenuGroup}>
                  <span class={marketing.mobileMenuLabel}>Developers</span>
                  <For each={developerLinks}>
                    {(item) => (
                      <DialogClose
                        render={(closeProps) => (
                          <a
                            {...closeProps}
                            href={item.href}
                            target={
                              "external" in item && item.external
                                ? undefined
                                : "_self"
                            }
                            class={marketing.mobileMenuLink}
                          >
                            <span>{item.title}</span>
                            <Show when={"external" in item && item.external}>
                              <ArrowUpRight
                                class="text-muted-foreground size-4"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </Show>
                          </a>
                        )}
                      />
                    )}
                  </For>
                </div>

                <Separator decorative />

                <div class={marketing.mobileMenuGroup}>
                  <DialogClose
                    render={(closeProps) => (
                      <a
                        {...closeProps}
                        href="/pricing"
                        aria-current={isPricing() ? "page" : undefined}
                        class={marketing.mobileMenuLink}
                      >
                        <span>Pricing</span>
                      </a>
                    )}
                  />
                  <DialogClose
                    render={(closeProps) => (
                      <a
                        {...closeProps}
                        href="https://docs.texfolia.com/"
                        class={marketing.mobileMenuLink}
                      >
                        <span>Docs</span>
                        <ArrowUpRight
                          class="text-muted-foreground size-4"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </a>
                    )}
                  />
                </div>
              </nav>

              <div class={marketing.mobileMenuFooter}>
                <DialogClose
                  render={(closeProps) => (
                    <Button
                      {...closeProps}
                      size="lg"
                      class="h-11 w-full"
                      onClick={() => navigate("/projects")}
                    >
                      {signedIn() ? "Projects" : "Open Texfolia"}
                    </Button>
                  )}
                />
                <Show when={!signedIn()}>
                  <DialogClose
                    render={(closeProps) => (
                      <Button
                        {...closeProps}
                        size="lg"
                        variant="secondary"
                        class="h-11 w-full"
                        onClick={() => navigate("/login")}
                      >
                        Sign in
                      </Button>
                    )}
                  />
                </Show>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </Container>
    </header>
  );
}

function SiteFooter() {
  return (
    <footer class={marketing.footer}>
      <Container>
        <div class={marketing.footerGrid}>
          <div class="flex flex-col justify-between gap-6">
            <div class="grid gap-3">
              <Wordmark />
              <p class="text-muted-foreground max-w-[14.5rem] text-[0.8125rem] leading-relaxed">
                Collaborative LaTeX editing, review, and cloud TeX Live builds.
              </p>
            </div>
            <div class="text-muted-foreground inline-flex items-center gap-2 text-xs">
              <span class={marketing.statusDot} aria-hidden="true" />
              <span>TeX Live cloud &amp; MIT packages</span>
            </div>
          </div>

          <For each={footerColumns}>
            {(column) => (
              <nav aria-label={column.heading}>
                <h2 class={marketing.footerHeading}>{column.heading}</h2>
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

        <div class={marketing.footerBottom}>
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

export function SiteLayout(props: ParentProps) {
  return (
    <div class={marketing.site}>
      <Button
        size="sm"
        class="absolute -top-20 left-4 z-50 focus:top-3"
        render={(buttonProps) => (
          <a {...buttonProps} href="#main" target="_self">
            {buttonProps.children}
          </a>
        )}
      >
        Skip to content
      </Button>
      <SiteHeader />
      <div class="flex-1">{props.children}</div>
      <SiteFooter />
    </div>
  );
}
