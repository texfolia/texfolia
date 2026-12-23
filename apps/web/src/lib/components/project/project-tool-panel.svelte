<script lang="ts">
  import type { ToolPanelId } from "#lib/projects/dock-layout.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import AgentPanel from "./agent-panel.svelte";
  import GitPanel from "./git-panel.svelte";
  import ProjectFilesPanel from "./project-files-panel.svelte";
  import ProjectOutlinePanel from "./project-outline-panel.svelte";
  import ProjectSearchPanel from "./project-search-panel.svelte";
  import ProjectSymbolsPanel from "./project-symbols-panel.svelte";
  import ProjectThreadsPanel from "./project-threads-panel.svelte";
  import ReviewPanel from "./review-panel.svelte";

  let { workspace, id }: { workspace: ProjectWorkspaceState; id: ToolPanelId } =
    $props();
</script>

{#if id === "project"}
  <ProjectFilesPanel {workspace} />
{:else if id === "search"}
  <ProjectSearchPanel {workspace} />
{:else if id === "outline"}
  <ProjectOutlinePanel {workspace} />
{:else if id === "symbols"}
  <ProjectSymbolsPanel {workspace} />
{:else if id === "chats"}
  <ProjectThreadsPanel {workspace} />
{:else if id === "agent"}
  {#key workspace.agentThreadId}
    <AgentPanel {workspace} threadId={workspace.agentThreadId} />
  {/key}
{:else if id === "review"}
  <ReviewPanel {workspace} />
{:else if id === "git"}
  <GitPanel {workspace} />
{/if}
