<script lang="ts">
  import {
    ArrowLeft,
    ChevronDown,
    GitBranch,
    Menu as MenuIcon,
    Play,
    Save,
    Settings as SettingsIcon,
    Share,
    Slash,
  } from "@lucide/svelte";
  import { Toolbar } from "@ui-sdk/svelte/toolbar";

  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Menu from "#lib/components/ui/menu/index.ts";
  import { projectShortcuts } from "#lib/projects/shortcuts.ts";
  import {
    formatDisplayShortcut,
    type ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  import ProjectCommandPalette from "./project-command-palette.svelte";
  import ProjectPresenceFacepile from "./project-presence-facepile.svelte";

  import sidebarStyles from "#lib/components/ui/sidebar.module.css";
  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
    recentProjects?: { id: string; title: string }[];
    onSave: () => void;
    onCompile: () => void;
  }

  let { workspace, recentProjects = [], onSave, onCompile }: Props = $props();

  const otherRecent = $derived(
    recentProjects.filter((p) => p.id !== workspace.projectId),
  );
  const canSave = $derived(
    workspace.canWrite &&
      !workspace.saving &&
      Object.values(workspace.dirtyIds).some(Boolean),
  );
</script>

<header class={styles.header}>
  <h1 class="sr-only">{workspace.projectName}</h1>
  <div class={styles.titlebar}>
    <div class={styles.headerLeft}>
      <button
        type="button"
        aria-label="Open project navigation"
        class="{sidebarStyles.trigger} {sidebarStyles.mobileOnly}"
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
        href="/projects"
      >
        <ArrowLeft aria-hidden="true" />
      </Button>

      <nav aria-label="Project navigation" class={styles.breadcrumbNav}>
        <Menu.Root>
          <Menu.Trigger
            class={styles.projectNameBtn}
            title={workspace.projectName}
          >
            <span class={styles.truncate}>{workspace.projectName}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </Menu.Trigger>
          <Menu.Content align="start">
            <Menu.Group>
              <Menu.GroupLabel>Recent projects</Menu.GroupLabel>
              {#if otherRecent.length > 0}
                {#each otherRecent as item (item.id)}
                  <Menu.Item
                    value={item.id}
                    onSelect={() => {
                      window.location.href = `/project/${item.id}`;
                    }}
                  >
                    <span class={styles.truncate}>{item.title}</span>
                  </Menu.Item>
                {/each}
              {:else}
                <Menu.Item value="none" disabled>
                  No other recent projects
                </Menu.Item>
              {/if}
            </Menu.Group>
            <Menu.Separator />
            <Menu.Item
              value="all-projects"
              onSelect={() => {
                window.location.href = "/projects";
              }}
            >
              All projects
            </Menu.Item>
          </Menu.Content>
        </Menu.Root>

        <div class={styles.branchWrap}>
          <Slash size={12} aria-hidden="true" />
          <Button
            variant="ghost"
            size="xs"
            title={workspace.gitBranch ?? "Open Git panel"}
            onclick={() => workspace.toggleToolPanel("git")}
          >
            <GitBranch aria-hidden="true" />
            <span>{workspace.gitBranch ?? "Worktree"}</span>
          </Button>
        </div>
      </nav>
    </div>

    <div class={styles.headerCenter}>
      <ProjectCommandPalette {workspace} {onSave} {onCompile} />
    </div>

    <div class={styles.headerRight}>
      <ProjectPresenceFacepile {workspace} />

      <Toolbar aria-label="Project actions" class={styles.headerRight}>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Save"
          title="Save ({formatDisplayShortcut(projectShortcuts.save)})"
          disabled={!canSave}
          onclick={onSave}
        >
          <Save aria-hidden="true" />
        </Button>

        <Button
          variant="ghost"
          size="xs"
          aria-label="Share"
          onclick={() => {
            workspace.shareDialogOpen = true;
          }}
        >
          <Share aria-hidden="true" />
          <span>Share</span>
        </Button>

        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Settings"
          title="Settings"
          onclick={() => {
            workspace.settingsDialogOpen = !workspace.settingsDialogOpen;
          }}
        >
          <SettingsIcon aria-hidden="true" />
        </Button>

        <Button
          variant="default"
          size="xs"
          aria-label="Compile"
          title="Compile ({formatDisplayShortcut(projectShortcuts.compile)})"
          loading={workspace.compiling}
          onclick={onCompile}
        >
          <Play aria-hidden="true" fill="currentColor" />
          <span>Compile</span>
        </Button>
      </Toolbar>
    </div>
  </div>
</header>
