<script lang="ts">
  import { FolderKanban, Settings, Trash2 } from "@lucide/svelte";

  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import * as Drawer from "#lib/components/ui/drawer/index.ts";
  import LogoMark from "#lib/components/ui/logo-mark.svelte";
  import { Separator } from "#lib/components/ui/separator/index.ts";

  import sidebarStyles from "#lib/components/ui/sidebar.module.css";

  interface Props {
    view: "all" | "trash";
    recentProjects?: Array<{ id: string; name: string }>;
    userName?: string;
    mobileOpen?: boolean;
  }

  let {
    view,
    recentProjects = [],
    userName = "User",
    mobileOpen = $bindable(false),
  }: Props = $props();

  const initials = $derived(
    (userName || "U")
      .split(/\s+/)
      .map((s) => s[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U",
  );

  $effect(() => {
    const mq = window.matchMedia("(min-width: 48rem)");
    const sync = () => {
      if (mq.matches && mobileOpen) mobileOpen = false;
    };
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  });
</script>

{#snippet body()}
  <nav data-slot="sidebar" aria-label="Projects">
    <div data-slot="sidebar-header">
      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          <a
            href="/"
            data-slot="sidebar-link"
            onclick={() => {
              mobileOpen = false;
            }}
          >
            <LogoMark />
            <span data-slot="sidebar-label" class="font-semibold">
              Texfolia
            </span>
          </a>
        </li>
      </ul>
    </div>

    <Separator class={sidebarStyles.separator} />

    <div data-slot="sidebar-content">
      <div data-slot="sidebar-group">
        <div data-slot="sidebar-group-label">Workspace</div>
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
              <FolderKanban aria-hidden="true" />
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
      </div>

      {#if recentProjects.length > 0}
        <div data-slot="sidebar-group">
          <div data-slot="sidebar-group-label">Recent</div>
          <ul data-slot="sidebar-menu">
            {#each recentProjects.slice(0, 8) as item (item.id)}
              <li data-slot="sidebar-item">
                <a
                  href="/project/{item.id}"
                  data-slot="sidebar-link"
                  onclick={() => {
                    mobileOpen = false;
                  }}
                >
                  <span data-slot="sidebar-label">{item.name}</span>
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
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
            <Settings aria-hidden="true" />
            <span data-slot="sidebar-label">Settings</span>
          </a>
        </li>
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

{@render body()}

<Drawer.Root bind:open={mobileOpen} side="start">
  <Drawer.Backdrop />
  <Drawer.Content data-side="start" class={sidebarStyles.drawer}>
    <Drawer.Header>
      <Drawer.Title>Projects navigation</Drawer.Title>
      <Drawer.Close aria-label="Close" />
    </Drawer.Header>
    <Drawer.Body>
      {@render body()}
    </Drawer.Body>
  </Drawer.Content>
</Drawer.Root>
