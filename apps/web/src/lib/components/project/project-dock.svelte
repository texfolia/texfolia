<script lang="ts">
  import { FileText } from "@lucide/svelte";
  import { MenuItem, MenuSeparator } from "@ui-sdk/svelte/menu";

  import { Button } from "#lib/components/ui/button/index.ts";
  import Dock from "#lib/components/ui/dock/dock.svelte";
  import type { DockPanel } from "#lib/components/ui/dock/index.ts";
  import {
    isToolPanelId,
    toolPanelIds,
    toolPanels,
  } from "#lib/projects/dock-layout.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import FilePreview from "./file-preview.svelte";
  import ProjectDockCreateEntry from "./project-dock-create-entry.svelte";
  import ProjectEditor from "./project-editor.svelte";
  import ProjectPdfPanel from "./project-pdf-panel.svelte";
  import ProjectToolPanel from "./project-tool-panel.svelte";
  import { toolIcons } from "./tool-icons";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  const mainNode = $derived(workspace.mainNode);
</script>

<Dock
  aria-label="Workspace dock"
  layout={workspace.layout}
  onLayoutChange={(next) => workspace.setLayout(next)}
>
  {#snippet renderTabIcon(panel: DockPanel)}
    {#if isToolPanelId(panel.component)}
      {const Icon = $derived(toolIcons[panel.component])}
      <Icon
        class="size-3.5 shrink-0 stroke-[1.75] opacity-70"
        aria-hidden="true"
      />
    {:else}
      <FileText
        class="size-3.5 shrink-0 stroke-[1.75] opacity-70"
        aria-hidden="true"
      />
    {/if}
  {/snippet}

  {#snippet renderNewMenu(groupId: string | undefined)}
    {#if workspace.canWrite}
      <MenuItem
        value="new-file"
        onSelect={() => {
          workspace.createEntryRequest = { kind: "text", groupId };
        }}
      >
        New file…
      </MenuItem>
      <MenuItem
        value="new-folder"
        onSelect={() => {
          workspace.createEntryRequest = { kind: "folder", groupId };
        }}
      >
        New folder…
      </MenuItem>
      <MenuSeparator />
    {/if}
    {#each toolPanelIds.filter((id) => id !== "settings") as id (id)}
      <MenuItem
        value="tool:{id}"
        onSelect={() => workspace.openToolPanel(id, groupId)}
      >
        {toolPanels[id].title}
      </MenuItem>
    {/each}
  {/snippet}

  {#snippet empty()}
    <div class="flex flex-col items-center gap-2 text-center">
      <p class="text-muted-foreground text-xs">No open tabs</p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        {#if mainNode}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onclick={() => workspace.openFile(mainNode.id, true)}
          >
            Open {mainNode.path}
          </Button>
        {/if}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onclick={() => workspace.openToolPanel("project")}
        >
          Browse project files
        </Button>
      </div>
    </div>
  {/snippet}

  {#snippet renderPanel(panel: DockPanel)}
    {#if isToolPanelId(panel.component)}
      <ProjectToolPanel {workspace} id={panel.component} />
    {:else if panel.component === "generated"}
      <ProjectPdfPanel
        {workspace}
        path={String(panel.params?.path ?? panel.title)}
      />
    {:else if panel.component === "preview"}
      {const node = $derived(
        workspace.filesById.get(panel.id.replace(/^preview:/, "")),
      )}
      {#if node}
        <FilePreview
          path={node.path}
          content={workspace.text(node.id)}
          url="/api/sources/{workspace.projectId}/{node.id}"
        />
      {/if}
    {:else if panel.component === "editor"}
      {const node = $derived(workspace.filesById.get(panel.id))}
      {#if node}
        {#key node.id}
          <ProjectEditor {workspace} {node} />
        {/key}
      {/if}
    {/if}
  {/snippet}
</Dock>

<ProjectDockCreateEntry {workspace} />
