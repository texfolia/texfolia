<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";
  import {
    Tree,
    TreeGroup,
    TreeItem,
    TreeItemIndicator,
    TreeItemLabel,
  } from "@ui-sdk/svelte/tree";

  import Button from "#lib/components/ui/button.svelte";
  import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  let refreshSeq = $state(0);
  let loading = $state(false);

  async function ensureTexSources() {
    const missing = workspace.nodes.filter(
      (n) =>
        n.kind === "text" &&
        n.path.endsWith(".tex") &&
        workspace.contents[n.id] === undefined &&
        n.content === undefined,
    );
    if (missing.length === 0) return;
    loading = true;
    try {
      await Promise.all(
        missing.map(async (node) => {
          try {
            const res = await fetch(
              `/api/sources/${workspace.projectId}/${node.id}`,
            );
            if (!res.ok) return;
            const data = (await res.json()) as { content?: string };
            workspace.contents[node.id] =
              typeof data.content === "string" ? data.content : "";
          } catch {
            return;
          }
        }),
      );
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void refreshSeq;
    void ensureTexSources();
  });

  const items = $derived.by(() => {
    void refreshSeq;
    return workspace.outline;
  });
</script>

{#snippet renderOutline(nodes: OutlineEntry[])}
  {#each nodes as item (`${item.path}:${item.line}:${item.title}`)}
    {const hasChildren = $derived(item.children.length > 0)}
    <TreeItem
      value={`${item.path}:${item.line}:${item.title}`}
      branch={hasChildren}
    >
      <TreeItemLabel
        class="hover:bg-hover flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-xs"
        onclick={() => workspace.revealSource(item.path, item.line)}
      >
        {#if hasChildren}
          <TreeItemIndicator
            class="text-muted-foreground grid size-3.5 shrink-0 place-items-center"
          >
            <ChevronRight class="size-3" aria-hidden="true" />
          </TreeItemIndicator>
        {:else}
          <span class="w-3.5 shrink-0"></span>
        {/if}
        <span class="min-w-0 flex-1 truncate">{item.title}</span>
        <span class="text-muted-foreground shrink-0 text-[10px] tabular-nums">
          L{item.line}
        </span>
      </TreeItemLabel>
      {#if hasChildren}
        <TreeGroup class="ps-3">
          {@render renderOutline(item.children)}
        </TreeGroup>
      {/if}
    </TreeItem>
  {/each}
{/snippet}

<div class="bg-background flex h-full min-h-0 flex-col">
  <div
    class="flex h-8 shrink-0 items-center justify-between border-b border-(--hairline) px-2.5"
  >
    <span class="text-muted-foreground text-xs font-medium">Outline</span>
    <Button
      type="button"
      size="sm"
      variant="outline"
      onclick={() => {
        refreshSeq += 1;
      }}
    >
      Refresh
    </Button>
  </div>

  <div class="min-h-0 flex-1 overflow-auto p-1.5">
    {#if loading && items.length === 0}
      <p class="text-muted-foreground p-2 text-xs">Loading outline…</p>
    {:else if items.length === 0}
      <p class="text-muted-foreground p-2 text-xs">No headings found.</p>
    {:else}
      <Tree aria-label="Outline" class="space-y-0.5">
        {@render renderOutline(items)}
      </Tree>
    {/if}
  </div>
</div>
