<script lang="ts">
  import {
    Resizable,
    ResizableHandle,
    ResizablePanel,
  } from "@ui-sdk/svelte/resizable";
  import { onMount } from "svelte";

  import { registerWorkspaceCommandHotkeys } from "#lib/projects/commands.ts";
  import { analyzeProject } from "#lib/projects/project-analysis.svelte.ts";
  import { projectCommands } from "#lib/projects/project-commands.ts";
  import { followProjectRoom } from "#lib/projects/project-room.ts";
  import {
    ProjectWorkspaceState,
    type WorkspaceData,
  } from "#lib/projects/workspace-state.svelte.ts";

  import ProjectBottomPanel from "./project-bottom-panel.svelte";
  import ProjectDock from "./project-dock.svelte";
  import ProjectFooter from "./project-footer.svelte";
  import ProjectHeader from "./project-header.svelte";
  import ProjectMobileWorkspace from "./project-mobile-workspace.svelte";
  import ProjectPresenceScope from "./project-presence-scope.svelte";
  import ProjectSettingsDialog from "./project-settings-dialog.svelte";
  import ShareDialog from "./share-dialog.svelte";

  import dockStyles from "#lib/components/ui/dock/dock.module.css";
  import styles from "./project-panels.module.css";

  let {
    data,
    recentProjects,
  }: {
    data: WorkspaceData;
    recentProjects: readonly { id: string; name: string }[];
  } = $props();

  const workspace = new ProjectWorkspaceState(() => data);
  const commands = projectCommands(workspace);

  analyzeProject(workspace);
  followProjectRoom(workspace);
  registerWorkspaceCommandHotkeys(() => commands.list, {
    onEscape: () => workspace.stopFollowing(),
    isEscapeEnabled: () => Boolean(workspace.followingName),
  });
  onMount(() => workspace.hydrateBrowser());
</script>

<svelte:head>
  <title>{workspace.projectName} | Texfolia</title>
</svelte:head>

<main class="flex min-h-0 flex-1 flex-col overflow-hidden">
  <ProjectHeader {workspace} {commands} {recentProjects} />

  {#if workspace.compact}
    <ProjectPresenceScope {workspace}>
      <ProjectMobileWorkspace {workspace} />
    </ProjectPresenceScope>
  {:else}
    <Resizable
      aria-label="Workspace and bottom panel"
      orientation="vertical"
      class={styles.workspaceMain}
    >
      <ResizablePanel minSize={20} class={styles.workspacePane}>
        <ProjectPresenceScope {workspace}>
          <ProjectDock {workspace} />
        </ProjectPresenceScope>
      </ResizablePanel>

      {#if workspace.bottomOpen}
        <ResizableHandle
          aria-label="Resize bottom panel"
          class={dockStyles.splitHandle}
        />
        <ResizablePanel
          defaultSize={30}
          minSize={12}
          class={styles.workspacePane}
        >
          <ProjectBottomPanel {workspace} />
        </ResizablePanel>
      {/if}
    </Resizable>

    <ProjectFooter {workspace} {commands} />
  {/if}
</main>

<ShareDialog {workspace} />
<ProjectSettingsDialog {workspace} settings={workspace.settings} />
