<script lang="ts">
  import { page } from "$app/state";
  import {
    ArrowLeft,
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

  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import * as Drawer from "#lib/components/ui/drawer/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Separator } from "#lib/components/ui/separator/index.ts";

  import sidebarStyles from "#lib/components/ui/sidebar.module.css";

  let {
    data,
    children,
  }: {
    data: { user: { name?: string | null; email?: string | null } | null };
    children: Snippet;
  } = $props();

  const userName = $derived(data.user?.name || data.user?.email || "Profile");
  const initials = $derived(
    userName
      .split(/\s+/)
      .map((s) => s[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U",
  );

  let query = $state("");
  let mobileOpen = $state(false);

  $effect(() => {
    const mq = window.matchMedia("(min-width: 48rem)");
    const sync = () => {
      if (mq.matches && mobileOpen) mobileOpen = false;
    };
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  });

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

{#snippet sidebarBody()}
  <nav data-slot="sidebar" aria-label="Settings">
    <div data-slot="sidebar-header">
      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          <a
            href="/projects"
            data-slot="sidebar-link"
            onclick={() => {
              mobileOpen = false;
            }}
          >
            <ArrowLeft aria-hidden="true" />
            <span data-slot="sidebar-label">Back to projects</span>
          </a>
        </li>
      </ul>
      <div class="px-1 pt-1">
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
      </div>
    </div>

    <Separator class={sidebarStyles.separator} />

    <div data-slot="sidebar-content">
      {#if visible.length === 0}
        <p class="text-muted-foreground p-2 text-xs">No settings match.</p>
      {/if}
      {#each visible as group (group.label)}
        <div data-slot="sidebar-group">
          <div data-slot="sidebar-group-label">{group.label}</div>
          <ul data-slot="sidebar-menu">
            {#each group.pages as item (item.id)}
              {const active = $derived(isActive(item.id))}
              <li data-slot="sidebar-item">
                <a
                  href={`/settings/${item.id}`}
                  data-slot="sidebar-link"
                  data-current={active ? "" : undefined}
                  aria-current={active ? "page" : undefined}
                  onclick={() => {
                    mobileOpen = false;
                  }}
                >
                  <item.icon aria-hidden="true" />
                  <span data-slot="sidebar-label">{item.label}</span>
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </div>

    <Separator class={sidebarStyles.separator} />

    <div data-slot="sidebar-footer">
      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          <a
            href="/settings/account"
            data-slot="sidebar-link"
            onclick={() => {
              mobileOpen = false;
            }}
          >
            <Avatar.Root size="xs">
              <Avatar.Fallback>{initials}</Avatar.Fallback>
            </Avatar.Root>
            <span data-slot="sidebar-label">{userName}</span>
          </a>
        </li>
      </ul>
    </div>
  </nav>
{/snippet}

<div class={sidebarStyles.provider} data-variant="inset">
  {@render sidebarBody()}

  <Drawer.Root bind:open={mobileOpen} side="start">
    <Drawer.Backdrop />
    <Drawer.Content data-side="start" class={sidebarStyles.drawer}>
      <Drawer.Header>
        <Drawer.Title>Settings navigation</Drawer.Title>
        <Drawer.Close aria-label="Close" />
      </Drawer.Header>
      <Drawer.Body>
        {@render sidebarBody()}
      </Drawer.Body>
    </Drawer.Content>
  </Drawer.Root>

  <main class={sidebarStyles.inset}>
    <div
      class="border-border bg-chrome flex h-11 shrink-0 items-center gap-2 border-b px-3 md:hidden"
    >
      <button
        type="button"
        aria-label="Open settings navigation"
        class={sidebarStyles.trigger}
        onclick={() => {
          mobileOpen = true;
        }}
      >
        <MenuIcon aria-hidden="true" class={sidebarStyles.triggerIcon} />
      </button>
      <span class="text-sm font-semibold">Settings</span>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-10 md:py-9">
      <div class="mx-auto w-full max-w-3xl">
        {@render children()}
      </div>
    </div>
  </main>
</div>
