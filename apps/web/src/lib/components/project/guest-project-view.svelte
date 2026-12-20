<script lang="ts">
  import Button from "#lib/components/ui/button.svelte";
  import type { WorkspaceNode } from "#lib/projects/workspace-state.svelte.ts";

  let {
    projectId,
    projectName,
    nodes,
    contents,
  }: {
    projectId: string;
    projectName: string;
    nodes: WorkspaceNode[];
    contents: Record<string, string>;
  } = $props();

  const files = $derived(nodes.filter((n) => n.kind !== "folder"));
  let selectedId = $state<string | null>(null);
  let loadedContents = $state<Record<string, string>>({});
  const active = $derived(
    files.find((f) => f.id === selectedId) ?? files[0] ?? null,
  );

  $effect(() => {
    const file = active;
    if (!file || file.kind !== "text") return;
    if (
      contents[file.id] !== undefined ||
      loadedContents[file.id] !== undefined
    )
      return;
    fetch(`/api/sources/${projectId}/${file.id}`)
      .then(async (res) => {
        if (!res.ok) return "";
        const data = (await res.json()) as { content?: string };
        return typeof data.content === "string" ? data.content : "";
      })
      .then((text) => {
        loadedContents = { ...loadedContents, [file.id]: text };
      })
      .catch(() => {});
  });
</script>

<div class="bg-background text-foreground flex h-screen flex-col">
  <header
    class="border-border bg-chrome flex items-center justify-between border-b px-4 py-2.5"
  >
    <h1 class="text-sm font-semibold">{projectName}</h1>
    <span class="bg-muted text-muted-foreground rounded px-2 py-0.5 text-xs">
      View-only access
    </span>
  </header>

  <div class="grid min-h-0 flex-1 grid-cols-[16rem_1fr]">
    <nav
      aria-label="Project files"
      class="border-border bg-chrome-panel flex flex-col gap-1 overflow-y-auto border-r p-3"
    >
      {#each files as file (file.id)}
        <Button
          type="button"
          variant={active?.id === file.id ? "secondary" : "outline"}
          size="sm"
          class="justify-start truncate"
          onclick={() => {
            selectedId = file.id;
          }}
        >
          {file.path}
        </Button>
      {/each}
    </nav>

    <section aria-label="File preview" class="min-h-0 overflow-auto p-4">
      {#if active}
        {#if active.kind === "text"}
          <pre class="font-mono text-xs whitespace-pre-wrap">{loadedContents[
              active.id
            ] ??
              contents[active.id] ??
              active.content ??
              ""}</pre>
        {:else}
          <a
            href="/api/sources/{projectId}/{active.id}"
            download={active.name}
            class="text-primary text-sm underline"
          >
            Download file ({active.path})
          </a>
        {/if}
      {:else}
        <p class="text-muted-foreground text-sm">No files in this project.</p>
      {/if}
    </section>
  </div>
</div>
