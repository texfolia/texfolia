<script lang="ts">
  import { Folders, Settings, Trash2, X } from "@lucide/svelte";
  import {
    Drawer,
    DrawerBackdrop,
    DrawerClose,
    DrawerContent,
    DrawerTitle,
  } from "@ui-sdk/svelte/drawer";
  import { Separator } from "@ui-sdk/svelte/separator";
  import { onMount } from "svelte";

  import LogoMark from "#lib/components/ui/logo-mark.svelte";
  import { formatDisplayShortcut } from "#lib/projects/workspace-state.svelte.ts";

  import sidebarStyles from "#lib/components/ui/sidebar.module.css";

  let {
    view = "all",
    recentProjects = [] as { id: string; name: string }[],
    userName = "User",
    mobileOpen = $bindable(false),
  }: {
    view?: "all" | "trash";
    recentProjects?: { id: string; name: string }[];
    userName?: string;
    mobileOpen?: boolean;
  } = $props();

  const recent = $derived(recentProjects.slice(0, 9));
  const initials = $derived(
    userName
      .split(/\s+/)
      .map((s) => s[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U",
  );

  $effect(() => {
    const query = window.matchMedia("(min-width: 48rem)");
    const sync = () => {
      if (query.matches && mobileOpen) mobileOpen = false;
    };
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  });

  onMount(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const num = Number(e.key);
      if (num >= 1 && num <= 9) {
        const target = recent[num - 1];
        if (target) {
          e.preventDefault();
          window.location.href = `/project/${target.id}`;
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
</script>

{#snippet sidebarBody()}
  <nav data-slot="sidebar" aria-label="Projects">
    <div data-slot="sidebar-header">
      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          <a href="/projects" data-slot="sidebar-link">
            <LogoMark class="size-6" />
            <span
              data-slot="sidebar-label"
              class="text-[15px] font-semibold tracking-tight"
            >
              Texfolia
            </span>
          </a>
        </li>
      </ul>
    </div>

    <Separator decorative class={sidebarStyles.separator} />

    <div data-slot="sidebar-content">
      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          <a
            href="/projects"
            data-slot="sidebar-link"
            data-current={view === "all" ? "" : undefined}
            aria-current={view === "all" ? "page" : undefined}
            onclick={() => {
              mobileOpen = false;
            }}
          >
            <Folders aria-hidden="true" />
            <span data-slot="sidebar-label">All projects</span>
          </a>
        </li>
        <li data-slot="sidebar-item">
          <a
            href="/projects?view=trash"
            data-slot="sidebar-link"
            data-current={view === "trash" ? "" : undefined}
            aria-current={view === "trash" ? "page" : undefined}
            onclick={() => {
              mobileOpen = false;
            }}
          >
            <Trash2 aria-hidden="true" />
            <span data-slot="sidebar-label">Trash</span>
          </a>
        </li>
      </ul>

      {#if recent.length > 0}
        <div data-slot="sidebar-group">
          <div data-slot="sidebar-group-label">Recent</div>
          <ul data-slot="sidebar-menu">
            {#each recent as item, index (item.id)}
              <li data-slot="sidebar-item">
                <a
                  href="/project/{item.id}"
                  data-slot="sidebar-link"
                  onclick={() => {
                    mobileOpen = false;
                  }}
                >
                  <span
                    aria-hidden="true"
                    class="bg-background border-border flex size-4 shrink-0 items-center justify-center rounded-sm border text-[10px] leading-none font-medium uppercase"
                  >
                    {item.name.trim().charAt(0) || "?"}
                  </span>
                  <span data-slot="sidebar-label" class="flex-1">
                    {item.name}
                  </span>
                  <span data-slot="sidebar-menu-badge" aria-hidden="true">
                    <kbd>{formatDisplayShortcut(`Mod+${index + 1}`)}</kbd>
                  </span>
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>

    <Separator decorative class={sidebarStyles.separator} />

    <div data-slot="sidebar-footer">
      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          <a href="/settings" data-slot="sidebar-link">
            <Settings aria-hidden="true" />
            <span data-slot="sidebar-label">Settings</span>
          </a>
        </li>
        <li data-slot="sidebar-item">
          <a href="/settings/account" data-slot="sidebar-link">
            <span
              class="bg-muted text-foreground grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
            >
              {initials}
            </span>
            <span data-slot="sidebar-label">{userName}</span>
          </a>
        </li>
      </ul>
    </div>
  </nav>
{/snippet}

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
      Projects navigation
    </DrawerTitle>
    <DrawerClose
      aria-label="Close projects navigation"
      class={sidebarStyles.drawerClose}
    >
      <X aria-hidden="true" class={sidebarStyles.triggerIcon} />
    </DrawerClose>
    {@render sidebarBody()}
  </DrawerContent>
</Drawer>
