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
  import {
    createNavigationMenuController,
    NavigationMenu,
    NavigationMenuContent,
    NavigationMenuIndicator,
    NavigationMenuItem,
    NavigationMenuLink,
    NavigationMenuList,
    NavigationMenuTrigger,
    NavigationMenuViewport,
  } from "@ui-sdk/svelte/navigation-menu";
  import { Separator } from "@ui-sdk/svelte/separator";

  import Button from "./ui/button.svelte";
  import LogoMark from "./ui/logo-mark.svelte";

  import marketing from "./site.module.css";
  import buttonStyles from "./ui/button.module.css";
  import navMenuStyles from "./ui/navigation-menu.module.css";
  import navigation from "./ui/site-navigation.module.css";

  let { signedIn = false }: { signedIn?: boolean } = $props();

  let scrolled = $state(false);
  let mobileOpen = $state(false);
  const controller = createNavigationMenuController();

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
    links: readonly NavItem[];
  };

  const productWorkspaceLinks: readonly NavItem[] = [
    {
      href: "/editor",
      title: "Editor",
      detail: "Write with a live PDF preview.",
    },
    {
      href: "/agent",
      title: "Agent",
      detail: "Find citations and review edits.",
    },
    {
      href: "/collaboration",
      title: "Collaboration",
      detail: "Co-edit live and review suggestions.",
    },
    { href: "/git", title: "Git", detail: "Sync with GitHub or GitLab." },
  ];

  const productPlatformLinks: readonly NavItem[] = [
    {
      href: "/mcp-server",
      title: "MCP server",
      detail: "Connect Claude, Cursor, or Codex to your manuscripts.",
    },
    {
      href: "/compile-api",
      title: "Compile API",
      detail: "POST projects from CI and receive PDFs or TeX logs.",
    },
  ];

  const useCaseRoleLinks: readonly NavItem[] = [
    {
      href: "/research",
      title: "Research",
      detail: "Check citations and review changes to a paper.",
    },
    {
      href: "/students",
      title: "Students",
      detail: "Write coursework, lab reports, and theses in any browser.",
    },
    {
      href: "/teams",
      title: "Labs & teams",
      detail: "Share compile hours, templates, and drafts across your group.",
    },
  ];

  const useCaseFormatLinks: readonly NavItem[] = [
    {
      href: "/reports",
      title: "Reports",
      detail: "Draft a report with your team and track revisions.",
    },
    {
      href: "/presentations",
      title: "Presentations",
      detail: "Build slides and preview the PDF as you work.",
    },
    {
      href: "/theses",
      title: "Books & theses",
      detail: "Organize multi-chapter manuscripts with a single bibliography.",
    },
  ];

  const resourceDocsLinks: readonly NavItem[] = [
    {
      href: "https://docs.texfolia.com/",
      title: "Docs",
      detail: "Guides for writing, reviewing, and publishing papers.",
    },
  ];

  const resourcePackageLinks: readonly NavItem[] = [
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
  ];

  const resourceExtensionLinks: readonly NavItem[] = [
    {
      href: "/lsp",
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
  ];

  const groups: readonly NavGroup[] = [
    {
      label: "Product",
      width: "wide",
      sections: [
        { heading: "Workspace", items: productWorkspaceLinks },
        { heading: "Platform", items: productPlatformLinks },
      ],
      footer: {
        note: "Free plan with cloud TeX Live builds",
        label: "Start writing",
        href: "/projects",
      },
      links: [...productWorkspaceLinks, ...productPlatformLinks],
    },
    {
      label: "Solutions",
      width: "wide",
      sections: [
        { heading: "By role", items: useCaseRoleLinks },
        { heading: "By format", items: useCaseFormatLinks },
      ],
      footer: {
        note: "Plans for individuals, students, and research groups",
        label: "Compare plans",
        href: "/pricing",
      },
      links: [...useCaseRoleLinks, ...useCaseFormatLinks],
    },
    {
      label: "Resources",
      width: "triple",
      sections: [
        { heading: "Docs", items: resourceDocsLinks },
        { heading: "Packages", items: resourcePackageLinks },
        { heading: "Extensions", items: resourceExtensionLinks },
      ],
      footer: {
        note: "Open-source LaTeX parser, linter, and formatter",
        label: "GitHub",
        href: "https://github.com/texfolia/texfolia",
      },
      links: [
        ...resourceDocsLinks,
        ...resourcePackageLinks,
        ...resourceExtensionLinks,
      ],
    },
  ];

  const isPricing = $derived(page.url.pathname === "/pricing");
</script>

<a
  href="#main"
  data-variant="default"
  data-size="sm"
  class="{buttonStyles.button} absolute -top-20 left-4 z-50 focus:top-3"
>
  Skip to content
</a>

<header
  id="site-header"
  data-scrolled={scrolled ? "" : undefined}
  class="{marketing.header} sticky top-0 z-40"
>
  <div
    class="{marketing.container} grid h-14 grid-cols-[1fr_auto] items-center gap-4 sm:grid-cols-[1fr_auto_1fr]"
  >
    <div class="justify-self-start">
      <a class={marketing.wordmark} href="/">
        <LogoMark class="size-5" />
        <span>Texfolia</span>
      </a>
    </div>

    <div class="hidden justify-self-center sm:flex">
      <NavigationMenu
        aria-label="Main"
        {controller}
        class={navigation.navigation}
      >
        <NavigationMenuList>
          {#each groups as group (group.label)}
            <NavigationMenuItem value={group.label}>
              <NavigationMenuTrigger class={navMenuStyles.trigger}>
                <span>{group.label}</span>
                <ChevronsUpDown
                  class={navigation.triggerChevron}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </NavigationMenuTrigger>
              <NavigationMenuContent keepMounted>
                <div
                  class="{navigation.navPanel} {group.width === 'triple'
                    ? navigation.navPanelTriple
                    : navigation.navPanelWide}"
                >
                  <div class={navigation.navBody}>
                    {#each group.sections as section, index (section.heading ?? index)}
                      {#if index > 0}
                        <Separator
                          orientation="vertical"
                          decorative
                          class={navigation.navSeparator}
                        />
                      {/if}
                      <div class={navigation.navSection}>
                        {#if section.heading}
                          <p class={navigation.navSectionHeading}>
                            {section.heading}
                          </p>
                        {/if}
                        <ul class={navigation.navColumn}>
                          {#each section.items as item (item.href)}
                            <li>
                              <NavigationMenuLink
                                href={item.href}
                                class={navigation.navLink}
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
                              </NavigationMenuLink>
                            </li>
                          {/each}
                        </ul>
                      </div>
                    {/each}
                  </div>

                  <div class={navigation.navFooter}>
                    <span class={navigation.navFooterNote}>
                      {group.footer.note}
                    </span>
                    <NavigationMenuLink
                      href={group.footer.href}
                      class={navigation.navFooterLink}
                    >
                      <span>{group.footer.label}</span>
                      {#if group.footer.href.startsWith("https:")}
                        <ArrowUpRight class="size-3.5" aria-hidden="true" />
                      {:else}
                        <ArrowRight class="size-3.5" aria-hidden="true" />
                      {/if}
                    </NavigationMenuLink>
                  </div>
                </div>
              </NavigationMenuContent>
            </NavigationMenuItem>
          {/each}

          <NavigationMenuItem>
            <NavigationMenuLink
              href="/pricing"
              current={isPricing}
              onpointerenter={() => controller.close()}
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
          class="{navigation.mobileNavTrigger} sm:hidden"
        >
          <Menu class="size-5" strokeWidth={1.75} aria-hidden="true" />
        </DialogTrigger>
        <DialogContent class={navigation.mobileMenuDialog}>
          <DialogTitle class="sr-only">Navigation menu</DialogTitle>
          <div
            class="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] px-4"
          >
            <a
              class={marketing.wordmark}
              href="/"
              onclick={() => (mobileOpen = false)}
            >
              <LogoMark class="size-5" />
              <span>Texfolia</span>
            </a>
            <DialogClose
              aria-label="Close navigation"
              class={navigation.mobileMenuClose}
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
                {#each group.links as item (item.href)}
                  <a
                    href={item.href}
                    class={navigation.mobileMenuLink}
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
              class={navigation.mobileMenuLink}
              onclick={() => (mobileOpen = false)}
            >
              <span>Pricing</span>
            </a>
          </nav>

          <div
            class="grid shrink-0 gap-2.5 border-t border-white/[0.08] bg-(--ui-background) px-5 py-5"
          >
            <a
              href={signedIn ? "/projects" : "/login"}
              data-variant="default"
              data-size="lg"
              class="{buttonStyles.button} w-full"
              onclick={() => (mobileOpen = false)}
            >
              {signedIn ? "Projects" : "Log in"}
            </a>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  </div>
</header>
