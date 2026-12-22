<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    ArrowRight,
    ArrowUpRight,
    ChevronsUpDown,
    Menu,
    X,
  } from "@lucide/svelte";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogTitle,
    DialogTrigger,
  } from "@ui-sdk/svelte/dialog";

  import LogoMark from "./icons/logo-mark.svelte";
  import { Button } from "./ui/button/index.ts";
  import * as NavigationMenu from "./ui/navigation-menu/index.ts";
  import { Separator } from "./ui/separator/index.ts";

  let { signedIn = false }: { signedIn?: boolean } = $props();

  let scrolled = $state(false);
  let mobileOpen = $state(false);
  const controller = NavigationMenu.createNavigationMenuController();

  $effect(() => {
    const update = () => {
      scrolled = window.scrollY > 0;
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  });

  type NavItem = { href: string; title: string; detail: string };
  type NavSection = { heading?: string; items: readonly NavItem[] };
  type NavGroup = {
    label: string;
    width: "wide" | "triple";
    sections: readonly NavSection[];
    footer: { note: string; label: string; href: string };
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
              href: "/#collaboration",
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
            {
              href: "/#compiler",
              title: "Cloud compiler",
              detail: "Build saved projects and inspect PDFs or TeX logs.",
            },
          ],
        },
      ],
      footer: {
        note: "Free plan with cloud TeX Live builds",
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
              detail:
                "Write coursework, lab reports, and theses in any browser.",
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

  const isPricing = $derived(page.url.pathname === "/pricing");
</script>

<Button
  href="#main"
  variant="default"
  size="sm"
  class="absolute -top-20 left-4 z-50 focus:top-3"
>
  Skip to content
</Button>

<header
  id="site-header"
  data-scrolled={scrolled ? "" : undefined}
  class="data-scrolled:border-border data-scrolled:bg-background/80 sticky top-0 z-40 border-b border-transparent bg-transparent transition-[background-color,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-scrolled:backdrop-blur-xl motion-reduce:transition-none"
>
  <div
    class="mx-auto grid h-14 w-[min(74rem,100%-clamp(2rem,7vw,6rem))] grid-cols-[1fr_auto] items-center gap-4 sm:grid-cols-[1fr_auto_1fr]"
  >
    <div class="justify-self-start">
      <a
        href="/"
        class="text-foreground inline-flex items-center gap-2 text-[0.9375rem] font-medium tracking-[-0.02em] no-underline transition-opacity duration-150 hover:opacity-85"
      >
        <LogoMark class="size-5" />
        <span>Texfolia</span>
      </a>
    </div>

    <div class="hidden justify-self-center sm:flex">
      <NavigationMenu.Root aria-label="Main" {controller}>
        <NavigationMenu.List>
          {#each groups as group (group.label)}
            <NavigationMenu.Item value={group.label}>
              <NavigationMenu.Trigger class="group">
                <span>{group.label}</span>
                <ChevronsUpDown
                  class="text-muted-foreground group-hover:text-foreground group-data-open:text-foreground size-3.5 shrink-0 transition-colors duration-150"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </NavigationMenu.Trigger>
              <NavigationMenu.Content keepMounted>
                <div
                  class="flex max-w-[calc(100vw-2rem)] flex-col gap-1.5 p-1.5 {group.width ===
                  'triple'
                    ? 'w-[56rem]'
                    : 'w-[45rem]'}"
                >
                  <div
                    class="border-border bg-background flex items-stretch overflow-hidden rounded-lg border"
                  >
                    {#each group.sections as section, index (section.heading ?? index)}
                      {#if index > 0}
                        <Separator
                          orientation="vertical"
                          decorative
                          class="m-0 h-auto self-stretch"
                        />
                      {/if}
                      <div class="flex min-w-0 flex-1 flex-col gap-2 p-3">
                        {#if section.heading}
                          <p
                            class="text-muted-foreground px-2.5 pt-0.5 text-xs leading-4 font-medium"
                          >
                            {section.heading}
                          </p>
                        {/if}
                        <ul
                          class="m-0 flex w-full list-none flex-col gap-0.5 p-0"
                        >
                          {#each section.items as item (item.title)}
                            <li>
                              <NavigationMenu.Link
                                href={item.href}
                                variant="panel"
                              >
                                <span
                                  class="text-foreground block text-sm leading-5 font-medium"
                                >
                                  {item.title}
                                </span>
                                <span
                                  class="text-muted-foreground mt-0.5 block text-[0.8125rem] leading-[1.45]"
                                >
                                  {item.detail}
                                </span>
                              </NavigationMenu.Link>
                            </li>
                          {/each}
                        </ul>
                      </div>
                    {/each}
                  </div>

                  <div
                    class="flex items-center justify-between gap-4 px-2.5 py-1.5"
                  >
                    <span class="text-muted-foreground text-xs leading-4">
                      {group.footer.note}
                    </span>
                    <NavigationMenu.Link
                      href={group.footer.href}
                      variant="footer"
                    >
                      <span>{group.footer.label}</span>
                      {#if group.footer.href.startsWith("https:")}
                        <ArrowUpRight class="size-3.5" aria-hidden="true" />
                      {:else}
                        <ArrowRight class="size-3.5" aria-hidden="true" />
                      {/if}
                    </NavigationMenu.Link>
                  </div>
                </div>
              </NavigationMenu.Content>
            </NavigationMenu.Item>
          {/each}

          <NavigationMenu.Item>
            <NavigationMenu.Link
              href="/pricing"
              current={isPricing}
              onpointerenter={() => controller.close()}
            >
              Pricing
            </NavigationMenu.Link>
          </NavigationMenu.Item>
        </NavigationMenu.List>
        <NavigationMenu.Indicator followHover />
        <NavigationMenu.Viewport
          side="bottom"
          align="center"
          sideOffset={8}
          collisionPadding={16}
          anchor="#site-header"
        />
      </NavigationMenu.Root>
    </div>

    <div class="flex items-center gap-2 justify-self-end">
      <Button
        variant="default"
        onclick={() => goto(signedIn ? "/projects" : "/login")}
      >
        {signedIn ? "Projects" : "Log in"}
      </Button>

      <Dialog bind:open={mobileOpen}>
        <DialogTrigger
          aria-label="Navigation menu"
          class="text-foreground hover:bg-accent inline-flex size-9 items-center justify-center rounded-md border-0 bg-transparent transition-colors duration-140 sm:hidden"
        >
          <Menu class="size-5" strokeWidth={1.75} aria-hidden="true" />
        </DialogTrigger>
        <DialogContent
          class="bg-background text-foreground fixed inset-0 z-60 m-0 flex h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden rounded-none border-0 p-0 shadow-none transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-ending-style:-translate-y-1.5 data-ending-style:opacity-0 data-starting-style:-translate-y-1.5 data-starting-style:opacity-0 motion-reduce:transition-none"
        >
          <DialogTitle class="sr-only">Navigation menu</DialogTitle>
          <div
            class="border-border flex h-14 shrink-0 items-center justify-between border-b px-4"
          >
            <a
              class="text-foreground inline-flex items-center gap-2 text-[0.9375rem] font-medium tracking-[-0.02em] no-underline"
              href="/"
              onclick={() => (mobileOpen = false)}
            >
              <LogoMark class="size-5" />
              <span>Texfolia</span>
            </a>
            <DialogClose
              aria-label="Close navigation"
              class="text-foreground hover:bg-accent inline-flex size-9 items-center justify-center rounded-md border-0 bg-transparent transition-colors duration-140"
            >
              <X class="size-5" strokeWidth={1.75} aria-hidden="true" />
            </DialogClose>
          </div>

          <nav
            aria-label="Mobile"
            class="flex flex-1 flex-col gap-4 overflow-y-auto px-5 pt-2 pb-6"
          >
            {#each groups as group (group.label)}
              <div class="grid gap-0.5">
                <span
                  class="text-muted-foreground px-2 pb-1 text-sm font-medium"
                >
                  {group.label}
                </span>
                {#each group.sections.flatMap(({ items }) => items) as item (item.title)}
                  <a
                    href={item.href}
                    class="text-foreground hover:bg-accent flex min-h-11 shrink-0 items-center justify-between rounded-md px-2 py-2 text-base leading-6 font-medium tracking-[-0.015em] no-underline transition-colors duration-140"
                    onclick={() => (mobileOpen = false)}
                  >
                    <span>{item.title}</span>
                    {#if item.href.startsWith("https:")}
                      <ArrowUpRight
                        class="text-muted-foreground size-4"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    {/if}
                  </a>
                {/each}
              </div>
              <Separator decorative />
            {/each}
            <a
              href="/pricing"
              aria-current={isPricing ? "page" : undefined}
              class="text-foreground hover:bg-accent flex min-h-11 shrink-0 items-center justify-between rounded-md px-2 py-2 text-base leading-6 font-medium tracking-[-0.015em] no-underline transition-colors duration-140"
              onclick={() => (mobileOpen = false)}
            >
              <span>Pricing</span>
            </a>
          </nav>

          <div
            class="border-border bg-background grid shrink-0 gap-2.5 border-t px-5 py-5"
          >
            <Button
              href={signedIn ? "/projects" : "/login"}
              variant="default"
              size="lg"
              class="w-full"
              onclick={() => (mobileOpen = false)}
            >
              {signedIn ? "Projects" : "Log in"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  </div>
</header>
