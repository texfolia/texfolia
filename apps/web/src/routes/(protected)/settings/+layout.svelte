<script lang="ts">
  import { page } from "$app/state";
  import {
    Bot,
    Building2,
    ChartColumn,
    CodeXml,
    CreditCard,
    KeyRound,
    Menu as MenuIcon,
    Palette,
    Play,
    Plug,
    Search,
    SpellCheck,
    UserRound,
  } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { getAppShellContext } from "#lib/components/app-shell-context.ts";
  import { Input } from "#lib/components/ui/input/index.ts";

  let { children }: { children: Snippet } = $props();

  const shell = getAppShellContext();
  let query = $state("");

  const groups = [
    {
      label: "Personal",
      pages: [
        {
          id: "account",
          label: "Account",
          keywords: "name email profile avatar delete",
          icon: UserRound,
        },
        {
          id: "connections",
          label: "Connections",
          keywords: "oauth github gitlab google microsoft mcp apps",
          icon: Plug,
        },
      ],
    },
    {
      label: "App",
      pages: [
        {
          id: "preferences",
          label: "Editor",
          keywords: "vim keymap font size wrap lint delay",
          icon: CodeXml,
        },
        {
          id: "appearance",
          label: "Appearance",
          keywords: "theme dark light system colors",
          icon: Palette,
        },
        {
          id: "preferences?section=compile",
          label: "Compile",
          keywords: "engine pdflatex xelatex lualatex tectonic auto compile",
          icon: Play,
        },
        {
          id: "preferences?section=spelling",
          label: "Spelling and grammar",
          keywords: "spell check grammar dictionary harper language",
          icon: SpellCheck,
        },
      ],
    },
    {
      label: "Workspace",
      pages: [
        {
          id: "organizations",
          label: "Organizations",
          keywords: "org team members invitations roles",
          icon: Building2,
        },
        {
          id: "billing",
          label: "Billing",
          keywords: "plan pro team stripe subscription credits top up refill",
          icon: CreditCard,
        },
        {
          id: "usage",
          label: "Usage",
          keywords: "credits spend runs csv export analytics",
          icon: ChartColumn,
        },
      ],
    },
    {
      label: "Tools",
      pages: [
        {
          id: "compile-keys",
          label: "Compile keys",
          keywords: "api key token bearer ci",
          icon: KeyRound,
        },
        {
          id: "ai",
          label: "AI",
          keywords: "model claude gpt gemini agent default",
          icon: Bot,
        },
      ],
    },
  ] as const;

  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return groups
      .map((group) => ({
        ...group,
        pages: group.pages.filter(
          (p) =>
            !q || p.label.toLowerCase().includes(q) || p.keywords.includes(q),
        ),
      }))
      .filter((group) => group.pages.length > 0);
  });

  function isActive(id: string) {
    const pathname = page.url.pathname;
    const section = page.url.searchParams.get("section");
    if (id === "preferences")
      return pathname === "/settings/preferences" && !section;
    if (id.startsWith("preferences?section=")) {
      return (
        pathname === "/settings/preferences" &&
        section === id.slice("preferences?section=".length)
      );
    }
    const path = `/settings/${id}`;
    return pathname === path || pathname.startsWith(`${path}/`);
  }
</script>

<div class="flex min-h-0 flex-1 flex-col overflow-hidden">
  <div
    class="border-border bg-chrome flex h-11 shrink-0 items-center gap-2 border-b px-3 md:hidden"
  >
    {#if shell}
      <button
        type="button"
        aria-label="Open navigation"
        class="text-muted-foreground hover:text-foreground inline-flex size-8 items-center justify-center rounded-md"
        onclick={() => shell.openMobileNav()}
      >
        <MenuIcon aria-hidden="true" class="size-4" />
      </button>
    {/if}
    <span class="text-sm font-semibold">Settings</span>
  </div>

  <div class="flex min-h-0 flex-1 flex-col md:flex-row">
    <nav
      aria-label="Settings"
      class="border-border flex shrink-0 flex-col gap-3 border-b p-3 md:w-56 md:overflow-y-auto md:border-e md:border-b-0 md:p-4"
    >
      <Input
        size="sm"
        type="search"
        clearable
        bind:value={query}
        aria-label="Search settings"
        placeholder="Search settings…"
      >
        {#snippet leading()}
          <Search aria-hidden="true" />
        {/snippet}
      </Input>

      {#if visible.length === 0}
        <p class="text-muted-foreground px-1 text-xs">No settings match.</p>
      {:else}
        <div
          class="flex gap-2 overflow-x-auto md:flex-col md:gap-4 md:overflow-x-visible"
        >
          {#each visible as group (group.label)}
            <div class="flex shrink-0 flex-col gap-1 md:shrink">
              <div
                class="text-muted-foreground hidden px-2 text-[0.6875rem] font-medium tracking-wider uppercase md:block"
              >
                {group.label}
              </div>
              <ul class="flex gap-1 md:flex-col">
                {#each group.pages as item (item.id)}
                  {const active = $derived(isActive(item.id))}
                  <li>
                    <a
                      href={`/settings/${item.id}`}
                      aria-current={active ? "page" : undefined}
                      class="flex items-center gap-2 rounded-md px-2 py-1.5 text-[0.8125rem] whitespace-nowrap transition-colors {active
                        ? 'bg-accent text-accent-foreground font-medium'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'}"
                    >
                      <item.icon aria-hidden="true" class="size-4 shrink-0" />
                      <span>{item.label}</span>
                    </a>
                  </li>
                {/each}
              </ul>
            </div>
          {/each}
        </div>
      {/if}
    </nav>

    <main class="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-10 md:py-9">
      <div class="mx-auto w-full max-w-3xl">
        {@render children()}
      </div>
    </main>
  </div>
</div>
