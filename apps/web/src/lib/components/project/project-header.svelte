<script lang="ts">
  import {
    ArrowLeft,
    ChevronDown,
    CircleAlert,
    GitBranch,
    Menu as MenuIcon,
    Omega,
    Play,
    Save,
    Settings as SettingsIcon,
    Share,
    Slash,
  } from "@lucide/svelte";
  import {
    Menu,
    MenuContent,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuItemIcon,
    MenuSeparator,
    MenuTrigger,
  } from "@ui-sdk/svelte/menu";
  import {
    Toolbar,
    ToolbarButton,
    ToolbarSeparator,
  } from "@ui-sdk/svelte/toolbar";

  import EditorActionsToolbar from "#lib/components/editor/editor-actions-toolbar.svelte";
  import Button from "#lib/components/ui/button.svelte";
  import { projectShortcuts, toolShortcuts } from "#lib/projects/shortcuts.ts";
  import {
    formatDisplayShortcut,
    type ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  import ProjectCommandPalette from "./project-command-palette.svelte";
  import ProjectPresenceFacepile from "./project-presence-facepile.svelte";

  import buttonStyles from "#lib/components/ui/button.module.css";
  import sidebarStyles from "#lib/components/ui/sidebar.module.css";
  import workspaceStyles from "./workspace.module.css";

  let {
    workspace,
    recentProjects = [] as { id: string; title: string }[],
    onSave,
    onCompile,
  }: {
    workspace: ProjectWorkspaceState;
    recentProjects?: { id: string; title: string }[];
    onSave: () => void;
    onCompile: () => void;
  } = $props();

  const otherRecent = $derived(
    recentProjects.filter((p) => p.id !== workspace.projectId),
  );
  const canSave = $derived(
    workspace.canWrite &&
      !workspace.saving &&
      Object.values(workspace.dirtyIds).some(Boolean),
  );
</script>

<header class="bg-chrome shrink-0">
  <div
    class="{workspaceStyles.titlebar} grid h-auto min-h-11 grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-1 sm:h-[34px] sm:min-h-0 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,23rem)_minmax(0,1fr)] sm:py-0"
  >
    <div class="col-start-1 row-start-1 flex min-w-0 items-center gap-0.5">
      <button
        type="button"
        aria-label="Open project navigation"
        class="{sidebarStyles.trigger} size-7"
        onclick={() => {
          workspace.mobileSidebarOpen = true;
        }}
      >
        <MenuIcon aria-hidden="true" class={sidebarStyles.triggerIcon} />
      </button>

      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Projects"
        class={workspaceStyles.titleIcon}
        href="/projects"
      >
        <ArrowLeft aria-hidden="true" />
      </Button>

      <nav aria-label="Project navigation" class="min-w-0">
        <ol class="flex items-center">
          <li class="min-w-0">
            <h1 class="min-w-0" title={workspace.projectName}>
              <Menu>
                <MenuTrigger
                  data-variant="ghost"
                  data-size="xs"
                  class="{buttonStyles.button} {workspaceStyles.titleButton} max-w-full text-[13px] font-semibold"
                >
                  <span class="truncate">{workspace.projectName}</span>
                  <ChevronDown
                    aria-hidden="true"
                    class="text-muted-foreground size-3 shrink-0"
                  />
                </MenuTrigger>
                <MenuContent align="start" class="w-64 max-w-[90vw]">
                  <MenuGroup>
                    <MenuGroupLabel>Recent projects</MenuGroupLabel>
                    {#if otherRecent.length > 0}
                      {#each otherRecent as item (item.id)}
                        <MenuItem
                          value={item.id}
                          onSelect={() => {
                            window.location.href = `/project/${item.id}`;
                          }}
                        >
                          <span class="truncate">{item.title}</span>
                        </MenuItem>
                      {/each}
                    {:else}
                      <MenuItem value="none" disabled>
                        No other recent projects
                      </MenuItem>
                    {/if}
                  </MenuGroup>
                  <MenuSeparator />
                  <MenuItem
                    value="worktree"
                    class="sm:hidden"
                    onSelect={() => workspace.toggleToolPanel("git")}
                  >
                    <MenuItemIcon>
                      <GitBranch aria-hidden="true" />
                    </MenuItemIcon>
                    <span class="truncate">
                      {workspace.gitBranch ?? "Worktree"}
                    </span>
                  </MenuItem>
                  <MenuItem
                    value="all-projects"
                    onSelect={() => {
                      window.location.href = "/projects";
                    }}
                  >
                    All projects
                  </MenuItem>
                </MenuContent>
              </Menu>
            </h1>
          </li>

          <li class="flex max-w-48 min-w-0 items-center max-sm:hidden">
            <Slash
              aria-hidden="true"
              class="text-muted-foreground/60 size-3 shrink-0"
            />
            <Button
              variant="ghost"
              size="xs"
              class="{workspaceStyles.titleButton} text-muted-foreground min-w-0 shrink"
              title={workspace.gitBranch ?? "Open Git panel"}
              aria-expanded={workspace.isToolPanelOpen("git")}
              onclick={() => workspace.toggleToolPanel("git")}
            >
              <GitBranch aria-hidden="true" class="size-3.5 shrink-0" />
              <span class="truncate">
                {workspace.gitBranch ?? "Worktree"}
              </span>
            </Button>
          </li>
        </ol>
      </nav>
    </div>

    <div
      class="col-span-2 row-start-2 mx-auto w-full max-w-sm sm:col-span-1 sm:col-start-2 sm:row-start-1"
    >
      <ProjectCommandPalette {workspace} {onSave} {onCompile} />
    </div>

    <div
      class="col-start-2 row-start-1 flex min-w-0 items-center justify-end gap-2 sm:col-start-3"
    >
      <ProjectPresenceFacepile {workspace} />

      <Toolbar aria-label="Project actions" class={workspaceStyles.actions}>
        <ToolbarButton
          aria-label="Save"
          title="Save ({formatDisplayShortcut(projectShortcuts.save)})"
          disabled={!canSave}
          onclick={onSave}
        >
          <Save aria-hidden="true" />
        </ToolbarButton>

        <ToolbarButton
          aria-label="Share"
          title="Share"
          onclick={() => {
            workspace.shareDialogOpen = true;
          }}
        >
          <Share aria-hidden="true" />
          <span class="hidden sm:inline">Share</span>
        </ToolbarButton>

        <ToolbarButton
          aria-label="Settings"
          title="Settings"
          aria-pressed={workspace.settingsDialogOpen}
          onclick={() => {
            workspace.settingsDialogOpen = !workspace.settingsDialogOpen;
          }}
        >
          <SettingsIcon aria-hidden="true" />
          <span class="hidden sm:inline">Settings</span>
        </ToolbarButton>

        <ToolbarButton
          aria-label="Compile"
          title="Compile ({formatDisplayShortcut(projectShortcuts.compile)})"
          data-variant="solid"
          disabled={workspace.compiling}
          onclick={onCompile}
        >
          <Play aria-hidden="true" fill="currentColor" />
          <span class="hidden min-[370px]:inline">Compile</span>
        </ToolbarButton>
      </Toolbar>
    </div>
  </div>

  <div class="border-b border-(--hairline)">
    <EditorActionsToolbar actions={workspace.editorActions}>
      {#snippet trailing()}
        <ToolbarSeparator />
        <ToolbarButton
          class="size-7 shrink-0 border-0 p-0 [&>svg]:size-3.5"
          aria-label="Problems"
          title="Problems ({formatDisplayShortcut(projectShortcuts.problems)})"
          onclick={() => workspace.toggleBottomPanel("problems")}
        >
          <CircleAlert aria-hidden="true" />
        </ToolbarButton>
        <ToolbarButton
          class="size-7 shrink-0 border-0 p-0 [&>svg]:size-3.5"
          aria-label="Symbols"
          title="Symbols ({formatDisplayShortcut(toolShortcuts.symbols)})"
          onclick={() => workspace.toggleToolPanel("symbols")}
        >
          <Omega aria-hidden="true" />
        </ToolbarButton>
      {/snippet}
    </EditorActionsToolbar>
  </div>
</header>
