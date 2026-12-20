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
    X,
  } from "@lucide/svelte";
  import {
    Drawer,
    DrawerBackdrop,
    DrawerClose,
    DrawerContent,
    DrawerTitle,
  } from "@ui-sdk/svelte/drawer";
  import { Input, InputClear, InputGroup } from "@ui-sdk/svelte/input";
  import { Separator } from "@ui-sdk/svelte/separator";
  import type { Snippet } from "svelte";

  import sidebarStyles from "#lib/components/ui/sidebar.module.css";

  let {
    data,
    children,
  }: { data: { user: { name: string } }; children: Snippet } = $props();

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

  const initials = $derived(
    (data.user?.name || "U")
      .split(/\s+/)
      .map((s) => s[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U",
  );

  function isActive(id: string) {
    const pathname = page.url.pathname;
    const section = page.url.searchParams.get("section");
    if (id === "preferences") {
      return pathname === "/settings/preferences" && !section;
    }
    if (id.startsWith("preferences?section=")) {
      const target = id.slice("preferences?section=".length);
      return pathname === "/settings/preferences" && section === target;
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
        <InputGroup>
          <Search
            class="text-muted-foreground ms-2 size-3.5 shrink-0"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search settings"
            placeholder="Search"
            value={query}
            oninput={(e) => {
              query = e.currentTarget.value;
            }}
          />
          {#if query}
            <InputClear
              aria-label="Clear search"
              onclick={() => {
                query = "";
              }}
            >
              <X class="size-3.5" aria-hidden="true" />
            </InputClear>
          {/if}
        </InputGroup>
      </div>
    </div>

    <Separator decorative class={sidebarStyles.separator} />

    <div data-slot="sidebar-content">
      {#if visible.length === 0}
        <p class="text-muted-foreground px-2 text-xs">No settings match.</p>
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

    <Separator decorative class={sidebarStyles.separator} />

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
            <span
              class="bg-muted text-foreground grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
            >
              {initials}
            </span>
            <span data-slot="sidebar-label">{data.user?.name || "Account"}</span
            >
          </a>
        </li>
      </ul>
    </div>
  </nav>
{/snippet}

<div class={sidebarStyles.provider} data-variant="inset">
  {@render sidebarBody()}

  <Drawer
    open={mobileOpen}
    onOpenChange={(open) => {
      mobileOpen = open;
    }}
    side="start"
  >
    <DrawerBackdrop />
    <DrawerContent class={sidebarStyles.drawer} keepMounted>
      <DrawerTitle class={sidebarStyles.drawerTitle}>
        Settings navigation
      </DrawerTitle>
      <DrawerClose
        aria-label="Close settings navigation"
        class={sidebarStyles.drawerClose}
      >
        <X aria-hidden="true" class={sidebarStyles.triggerIcon} />
      </DrawerClose>
      {@render sidebarBody()}
    </DrawerContent>
  </Drawer>

  <main class={sidebarStyles.inset}>
    <div
      class="border-border bg-chrome flex h-11 shrink-0 items-center gap-2 border-b px-3 md:hidden"
    >
      <button
        type="button"
        aria-label="Open settings navigation"
        class="{sidebarStyles.trigger} size-8"
        onclick={() => {
          mobileOpen = true;
        }}
      >
        <MenuIcon aria-hidden="true" class={sidebarStyles.triggerIcon} />
      </button>
      <span class="text-sm font-semibold">Settings</span>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-10">
      <div class="mx-auto w-full max-w-[50rem]">
        {@render children()}
      </div>
    </div>
  </main>
</div>
