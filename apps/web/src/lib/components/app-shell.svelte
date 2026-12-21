<script lang="ts">
  import { page } from "$app/state";
  import { FolderKanban, Settings, Trash2 } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { setAppShellContext } from "#lib/components/app-shell-context.ts";
  import LogoMark from "#lib/components/icons/logo-mark.svelte";
  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import * as Drawer from "#lib/components/ui/drawer/index.ts";
  import { Separator } from "#lib/components/ui/separator/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import UsageMeters from "#lib/components/usage-meters.svelte";
  import { getInitials } from "#lib/format.ts";
  import type { UsageMeterSummary } from "#lib/usage-summary.ts";

  import styles from "./app-shell.module.css";

  interface Props {
    mode: "expanded" | "rail";
    userName: string;
    recentProjects: readonly { id: string; name: string }[];
    usageMeters: readonly UsageMeterSummary[];
    children: Snippet;
  }

  let { mode, userName, recentProjects, usageMeters, children }: Props =
    $props();

  let mobileOpen = $state(false);

  setAppShellContext({
    openMobileNav: () => {
      mobileOpen = true;
    },
  });

  const initials = $derived(getInitials(userName));

  const isProjectsIndex = $derived(page.url.pathname === "/projects");
  const isSettingsRoute = $derived(page.url.pathname.startsWith("/settings"));
  const isTrashView = $derived(
    isProjectsIndex && page.url.searchParams.get("view") === "trash",
  );
  const isAllProjectsView = $derived(isProjectsIndex && !isTrashView);
  const activeProjectId = $derived(
    page.url.pathname.startsWith("/project/")
      ? page.url.pathname.slice("/project/".length).split("/")[0]
      : null,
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

{#snippet navLink(opts: {
  href: string;
  label: string;
  current?: boolean;
  railTooltip?: boolean;
  icon: Snippet;
  labelClass?: string;
})}
  {#if opts.railTooltip && mode === "rail"}
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <a
            {...props}
            href={opts.href}
            data-slot="sidebar-link"
            data-current={opts.current ? "" : undefined}
            aria-current={opts.current ? "page" : undefined}
            aria-label={opts.label}
            onclick={() => {
              mobileOpen = false;
            }}
          >
            {@render opts.icon()}
            <span data-slot="sidebar-label" class={opts.labelClass}>
              {opts.label}
            </span>
          </a>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="right">{opts.label}</Tooltip.Content>
    </Tooltip.Root>
  {:else}
    <a
      href={opts.href}
      data-slot="sidebar-link"
      data-current={opts.current ? "" : undefined}
      aria-current={opts.current ? "page" : undefined}
      onclick={() => {
        mobileOpen = false;
      }}
    >
      {@render opts.icon()}
      <span data-slot="sidebar-label" class={opts.labelClass}>
        {opts.label}
      </span>
    </a>
  {/if}
{/snippet}

{#snippet sidebarBody(inDrawer: boolean)}
  <nav
    data-slot="sidebar"
    data-mode={inDrawer ? "expanded" : mode}
    aria-label={inDrawer || mode === "expanded" ? "Projects" : "Workspace"}
  >
    <div data-slot="sidebar-header">
      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          {@render navLink({
            href: "/projects",
            label: "Texfolia",
            railTooltip: !inDrawer,
            labelClass: "font-semibold tracking-tight",
            icon: logoIcon,
          })}
        </li>
      </ul>
    </div>

    <Separator class={styles.separator} />

    <div data-slot="sidebar-content">
      <div data-slot="sidebar-group">
        <div data-slot="sidebar-group-label">Workspace</div>
        <ul data-slot="sidebar-menu">
          <li data-slot="sidebar-item">
            {@render navLink({
              href: "/projects",
              label: "All projects",
              current: isAllProjectsView,
              railTooltip: !inDrawer,
              icon: projectsIcon,
            })}
          </li>
          <li data-slot="sidebar-item">
            {@render navLink({
              href: "/projects?view=trash",
              label: "Trash",
              current: isTrashView,
              railTooltip: !inDrawer,
              icon: trashIcon,
            })}
          </li>
        </ul>
      </div>

      {#if recentProjects.length > 0}
        <div
          data-slot="sidebar-group"
          class={inDrawer ? undefined : styles.recentGroup}
        >
          <div data-slot="sidebar-group-label">Recent</div>
          <ul data-slot="sidebar-menu">
            {#each recentProjects as item (item.id)}
              <li data-slot="sidebar-item">
                <a
                  href="/project/{item.id}"
                  data-slot="sidebar-link"
                  data-current={activeProjectId === item.id ? "" : undefined}
                  aria-current={activeProjectId === item.id
                    ? "page"
                    : undefined}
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

    <div data-slot="sidebar-footer">
      <UsageMeters
        meters={usageMeters}
        mode={inDrawer ? "expanded" : mode}
        onNavigate={() => {
          mobileOpen = false;
        }}
      />

      <Separator class={styles.separator} />

      <ul data-slot="sidebar-menu">
        <li data-slot="sidebar-item">
          {@render navLink({
            href: "/settings/account",
            label: "Settings",
            current: isSettingsRoute,
            railTooltip: !inDrawer,
            icon: settingsIcon,
          })}
        </li>
        <li data-slot="sidebar-item">
          {@render navLink({
            href: "/settings/account",
            label: userName,
            railTooltip: !inDrawer,
            icon: avatarIcon,
          })}
        </li>
      </ul>
    </div>
  </nav>
{/snippet}

{#snippet logoIcon()}
  <LogoMark />
{/snippet}

{#snippet projectsIcon()}
  <FolderKanban aria-hidden="true" />
{/snippet}

{#snippet trashIcon()}
  <Trash2 aria-hidden="true" />
{/snippet}

{#snippet settingsIcon()}
  <Settings aria-hidden="true" />
{/snippet}

{#snippet avatarIcon()}
  <Avatar.Root size="xs">
    <Avatar.Fallback>{initials}</Avatar.Fallback>
  </Avatar.Root>
{/snippet}

<div class={styles.provider} data-mode={mode}>
  {@render sidebarBody(false)}

  <div class={styles.inset}>
    {@render children()}
  </div>
</div>

<Drawer.Root bind:open={mobileOpen} side="start">
  <Drawer.Backdrop />
  <Drawer.Content data-side="start" class={styles.drawer}>
    <Drawer.Header>
      <Drawer.Title>Projects navigation</Drawer.Title>
      <Drawer.Close aria-label="Close" />
    </Drawer.Header>
    <Drawer.Body>
      {@render sidebarBody(true)}
    </Drawer.Body>
  </Drawer.Content>
</Drawer.Root>
