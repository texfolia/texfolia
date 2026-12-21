<script lang="ts">
  import { Toggle } from "@ui-sdk/svelte/toggle";

  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import * as Drawer from "#lib/components/ui/drawer/index.ts";
  import LogoMark from "#lib/components/ui/logo-mark.svelte";
  import { Separator } from "#lib/components/ui/separator/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { type ToolPanelId, toolPanels } from "#lib/projects/dock-layout.ts";
  import { toolShortcuts } from "#lib/projects/shortcuts.ts";
  import {
    formatDisplayShortcut,
    type ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  import { toolIcons } from "./tool-icons.ts";

  import sidebarStyles from "#lib/components/ui/sidebar.module.css";
  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
    userName?: string;
  }

  let { workspace, userName = "User" }: Props = $props();

  const panelGroups: readonly (readonly ToolPanelId[])[] = [
    ["project", "search", "outline", "symbols"],
    ["agent", "chats", "review", "git"],
  ];

  const SettingsIcon = toolIcons.settings;

  const userInitials = $derived(
    userName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?",
  );
</script>

<nav aria-label="Project" class={styles.rail}>
  <div class={styles.railSection}>
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <a
            {...props}
            href="/projects"
            aria-label="All projects"
            class={styles.railBtn}
          >
            <LogoMark />
          </a>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="right">All projects</Tooltip.Content>
    </Tooltip.Root>
  </div>

  <Separator />

  {#each panelGroups as group, gi (gi)}
    {#if gi > 0}
      <Separator />
    {/if}
    <div class={styles.railSection}>
      {#each group as id (id)}
        {const Icon = $derived(toolIcons[id])}
        {const title = $derived(toolPanels[id].title)}
        {const shortcut = $derived(formatDisplayShortcut(toolShortcuts[id]))}
        {const open = $derived(workspace.isToolPanelOpen(id))}
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet render({ props })}
              <Toggle
                {...props}
                aria-label={title}
                pressed={open}
                class={styles.railBtn}
                onPressedChange={() => {
                  workspace.toggleToolPanel(id);
                }}
                onpointerdown={(e: PointerEvent) => {
                  workspace.dragToolPanel(
                    id,
                    e,
                    e.currentTarget as HTMLElement,
                  );
                }}
              >
                <Icon aria-hidden="true" />
              </Toggle>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content side="right">
            {shortcut ? `${title} (${shortcut})` : title}
          </Tooltip.Content>
        </Tooltip.Root>
      {/each}
    </div>
  {/each}

  <div class={styles.railSpacer}></div>
  <Separator />

  <div class={styles.railSection}>
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <Toggle
            {...props}
            aria-label="Settings"
            pressed={workspace.settingsDialogOpen}
            class={styles.railBtn}
            onPressedChange={(pressed) => {
              workspace.settingsDialogOpen = pressed;
            }}
          >
            <SettingsIcon aria-hidden="true" />
          </Toggle>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="right">
        Settings ({formatDisplayShortcut(toolShortcuts.settings)})
      </Tooltip.Content>
    </Tooltip.Root>

    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <a
            {...props}
            href="/settings/account"
            aria-label="Account ({userName})"
            class={styles.railBtn}
          >
            <Avatar.Root size="sm">
              <Avatar.Fallback>{userInitials}</Avatar.Fallback>
            </Avatar.Root>
          </a>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="right">{userName}</Tooltip.Content>
    </Tooltip.Root>
  </div>
</nav>

<Drawer.Root
  open={workspace.mobileSidebarOpen}
  onOpenChange={(open) => {
    workspace.mobileSidebarOpen = open;
  }}
  side="start"
>
  <Drawer.Backdrop />
  <Drawer.Content class={sidebarStyles.drawer}>
    <Drawer.Header>
      <Drawer.Title>Project navigation</Drawer.Title>
      <Drawer.Close />
    </Drawer.Header>
    <Drawer.Body>
      <div data-slot="sidebar-content">
        <div data-slot="sidebar-group">
          <ul data-slot="sidebar-menu">
            <li data-slot="sidebar-item">
              <a href="/projects" data-slot="sidebar-link">
                <LogoMark />
                <span data-slot="sidebar-label">All projects</span>
              </a>
            </li>
          </ul>
        </div>
        {#each panelGroups as group, gi (gi)}
          <div data-slot="sidebar-group">
            <ul data-slot="sidebar-menu">
              {#each group as id (id)}
                {const Icon = $derived(toolIcons[id])}
                {const title = $derived(toolPanels[id].title)}
                <li data-slot="sidebar-item">
                  <button
                    type="button"
                    data-slot="sidebar-link"
                    data-active={workspace.isToolPanelOpen(id) ? "" : undefined}
                    onclick={() => {
                      workspace.toggleToolPanel(id);
                      workspace.mobileSidebarOpen = false;
                    }}
                  >
                    <Icon aria-hidden="true" />
                    <span data-slot="sidebar-label">{title}</span>
                  </button>
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      </div>
    </Drawer.Body>
  </Drawer.Content>
</Drawer.Root>
