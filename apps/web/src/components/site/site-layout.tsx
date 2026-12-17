import { Menu, X } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import {
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
  type ParentProps,
} from "solid-js";

import { Container, Wordmark } from "~/components/site/section";
import {
  DesktopNavigation,
  MobileNavigation,
} from "~/components/site/site-navigation";
import { Button } from "~/components/ui/button";
import { loadAccountId } from "~/data/auth/flows";

import marketing from "~/styles/marketing.module.css";

export { Wordmark };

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

function SiteHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const signedIn = createMemo(() => loadAccountId());
  const isPricing = () => location.pathname === "/pricing";
  const [scrolled, setScrolled] = createSignal(false);

  onSettled(() => {
    const updateHeader = () => setScrolled(window.scrollY > 0);
    updateHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });
    return () => window.removeEventListener("scroll", updateHeader);
  });

  return (
    <header class={marketing.header} data-scrolled={scrolled() || undefined}>
      <Container class={marketing.headerInner}>
        <Wordmark />

        <div class={marketing.headerRight}>
          <DesktopNavigation isPricing={isPricing()} />

          <Button
            variant="secondary"
            class="h-10 px-4 text-sm"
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

              <MobileNavigation isPricing={isPricing()} />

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
