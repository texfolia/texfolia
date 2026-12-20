<script lang="ts">
  import { X } from "@lucide/svelte";
  import {
    Drawer,
    DrawerBackdrop,
    DrawerClose,
    DrawerContent,
    DrawerTitle,
  } from "@ui-sdk/svelte/drawer";
  import { Separator } from "@ui-sdk/svelte/separator";
  import { Toggle } from "@ui-sdk/svelte/toggle";
  import {
    Tooltip,
    TooltipContent,
    TooltipShortcut,
    TooltipTrigger,
  } from "@ui-sdk/svelte/tooltip";

  import LogoMark from "#lib/components/ui/logo-mark.svelte";
  import { type ToolPanelId, toolPanels } from "#lib/projects/dock-layout.ts";
  import { toolShortcuts } from "#lib/projects/shortcuts.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import { toolIcons } from "./tool-icons.ts";

  import sidebarStyles from "#lib/components/ui/sidebar.module.css";

  let {
    workspace,
    userName = "User",
  }: {
    workspace: ProjectWorkspaceState;
    userName?: string;
  } = $props();

  const panelGroups: readonly (readonly ToolPanelId[])[] = [
    ["project", "search", "outline", "symbols"],
    ["agent", "chats", "review", "git"],
  ];

  const initials = $derived(
    userName
      .split(/\s+/)
      .map((s) => s[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U",
  );
</script>

{#snippet panelToggle(id: ToolPanelId, collapsed: boolean)}
  {const Icon = $derived(toolIcons[id])}
  {const title = $derived(toolPanels[id].title)}
  {const shortcut = $derived(toolShortcuts[id])}
  {const open = $derived(workspace.isToolPanelOpen(id))}
  <li data-slot="sidebar-item">
    <Tooltip {shortcut}>
      <TooltipTrigger>
        {#snippet render({ props })}
          <Toggle
            {...props}
            data-sidebar="menu-button"
            data-collapsed={collapsed ? "" : undefined}
            aria-label={title}
            pressed={open}
            onPressedChange={() => {
              workspace.toggleToolPanel(id);
              workspace.mobileSidebarOpen = false;
            }}
            onpointerdown={(e: PointerEvent) => {
              if (collapsed) {
                workspace.dragToolPanel(id, e, e.currentTarget as HTMLElement);
              }
            }}
          >
            <Icon aria-hidden="true" />
            <span
              data-slot="sidebar-label"
              data-collapsed={collapsed ? "" : undefined}
            >
              {title}
            </span>
          </Toggle>
        {/snippet}
      </TooltipTrigger>
      <TooltipContent side="right">
        {title}
        <TooltipShortcut />
      </TooltipContent>
    </Tooltip>
  </li>
{/snippet}

{#snippet sidebarBody(collapsed: boolean)}
  <nav
    data-slot="sidebar"
    data-collapsed={collapsed ? "" : undefined}
    aria-label="Project"
  >
    <div data-slot="sidebar-header" data-collapsed={collapsed ? "" : undefined}>
      <ul data-slot="sidebar-menu" data-collapsed={collapsed ? "" : undefined}>
        <li data-slot="sidebar-item">
          <a
            href="/projects"
            data-slot="sidebar-link"
            data-collapsed={collapsed ? "" : undefined}
            aria-label="All projects"
            title="All projects"
          >
            <LogoMark class="size-5" />
            <span
              data-slot="sidebar-label"
              data-collapsed={collapsed ? "" : undefined}
            >
              All projects
            </span>
          </a>
        </li>
      </ul>
    </div>

    <Separator decorative class={sidebarStyles.separator} />

    <div
      data-slot="sidebar-content"
      data-collapsed={collapsed ? "" : undefined}
    >
      {#each panelGroups as group, gi (gi)}
        {#if gi > 0}
          <Separator decorative class={sidebarStyles.separator} />
        {/if}
        <ul
          data-slot="sidebar-menu"
          data-collapsed={collapsed ? "" : undefined}
        >
          {#each group as id (id)}
            {@render panelToggle(id, collapsed)}
          {/each}
        </ul>
      {/each}
    </div>

    <Separator decorative class={sidebarStyles.separator} />

    <div data-slot="sidebar-footer" data-collapsed={collapsed ? "" : undefined}>
      <ul data-slot="sidebar-menu" data-collapsed={collapsed ? "" : undefined}>
        <li data-slot="sidebar-item">
          <Tooltip shortcut={toolShortcuts.settings}>
            <TooltipTrigger>
              {#snippet render({ props })}
                {const SettingsIcon = $derived(toolIcons.settings)}
                <Toggle
                  {...props}
                  data-sidebar="menu-button"
                  data-collapsed={collapsed ? "" : undefined}
                  aria-label="Settings"
                  pressed={workspace.settingsDialogOpen}
                  onPressedChange={(pressed) => {
                    workspace.settingsDialogOpen = pressed;
                    workspace.mobileSidebarOpen = false;
                  }}
                >
                  <SettingsIcon aria-hidden="true" />
                  <span
                    data-slot="sidebar-label"
                    data-collapsed={collapsed ? "" : undefined}
                  >
                    Settings
                  </span>
                </Toggle>
              {/snippet}
            </TooltipTrigger>
            <TooltipContent side="right">
              Settings
              <TooltipShortcut />
            </TooltipContent>
          </Tooltip>
        </li>
        <li data-slot="sidebar-item">
          <a
            href="/settings/account"
            data-slot="sidebar-link"
            data-collapsed={collapsed ? "" : undefined}
            aria-label="Account ({userName})"
            title={userName}
          >
            <span
              class="bg-muted text-foreground grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
            >
              {initials}
            </span>
            <span
              data-slot="sidebar-label"
              data-collapsed={collapsed ? "" : undefined}
            >
              {userName}
            </span>
          </a>
        </li>
      </ul>
    </div>
  </nav>
{/snippet}

{@render sidebarBody(true)}

<Drawer
  open={workspace.mobileSidebarOpen}
  onOpenChange={(open) => {
    workspace.mobileSidebarOpen = open;
  }}
  side="start"
>
  <DrawerBackdrop />
  <DrawerContent class={sidebarStyles.drawer} keepMounted>
    <DrawerTitle class={sidebarStyles.drawerTitle}>
      Project navigation
    </DrawerTitle>
    <DrawerClose
      aria-label="Close project navigation"
      class={sidebarStyles.drawerClose}
    >
      <X aria-hidden="true" class={sidebarStyles.triggerIcon} />
    </DrawerClose>
    {@render sidebarBody(false)}
  </DrawerContent>
</Drawer>
