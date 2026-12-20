<script lang="ts">
  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  let {
    workspace,
    vimMode = $bindable(false),
    wrapLines = $bindable(true),
    fontSize = $bindable(13.5),
  }: {
    workspace: ProjectWorkspaceState;
    vimMode?: boolean;
    wrapLines?: boolean;
    fontSize?: number;
  } = $props();

  const texFiles = $derived(
    workspace.nodes.filter((n) => n.kind === "text" && /\.tex$/i.test(n.path)),
  );
</script>

<div
  class="bg-background flex h-full min-h-0 flex-col gap-5 overflow-auto p-4 text-xs"
>
  <div>
    <h2 class="text-sm font-semibold">Project settings</h2>
    <p class="text-muted-foreground mt-0.5">
      Configure compiler and editor preferences for {workspace.projectName}.
    </p>
  </div>

  <form method="POST" action="?/updateConfig" class="max-w-md space-y-3">
    <div class="grid gap-1">
      <label class="font-medium" for="proj-title">Project name</label>
      <input
        id="proj-title"
        name="title"
        type="text"
        value={workspace.projectName}
        disabled={!workspace.canWrite}
        class="border-border bg-background h-8 rounded-md border px-2.5 text-xs"
      />
    </div>

    <div class="grid gap-1">
      <label class="font-medium" for="proj-main">Main file</label>
      <select
        id="proj-main"
        name="mainFile"
        value={workspace.mainFile}
        disabled={!workspace.canWrite}
        class="border-border bg-background h-8 rounded-md border px-2 text-xs"
      >
        {#each texFiles as f (f.id)}
          <option value={f.path}>{f.path}</option>
        {/each}
      </select>
    </div>

    <div class="grid gap-1">
      <label class="font-medium" for="proj-engine">TeX engine</label>
      <select
        id="proj-engine"
        name="engine"
        value={workspace.engine}
        disabled={!workspace.canWrite}
        class="border-border bg-background h-8 rounded-md border px-2 text-xs"
      >
        <option value="pdflatex">pdfLaTeX</option>
        <option value="xelatex">XeLaTeX</option>
        <option value="lualatex">LuaLaTeX</option>
        <option value="tectonic">Tectonic</option>
      </select>
    </div>

    {#if workspace.canWrite}
      <Button type="submit" size="sm">Save project settings</Button>
    {/if}
  </form>

  <div class="border-border max-w-md space-y-3 border-t pt-4">
    <h3 class="text-muted-foreground text-xs font-semibold">
      Editor preferences
    </h3>
    <label class="flex items-center justify-between gap-2">
      <span>Vim keybindings</span>
      <input type="checkbox" bind:checked={vimMode} />
    </label>
    <label class="flex items-center justify-between gap-2">
      <span>Word wrap</span>
      <input type="checkbox" bind:checked={wrapLines} />
    </label>
    <label class="flex items-center justify-between gap-2">
      <span>Font size ({fontSize}px)</span>
      <input
        type="range"
        min="11"
        max="20"
        step="0.5"
        bind:value={fontSize}
        class="w-32"
      />
    </label>
  </div>

  <div class="border-border border-t pt-3">
    <a href="/settings/appearance" class="text-primary hover:underline">
      Open full workspace & appearance settings →
    </a>
  </div>
</div>
