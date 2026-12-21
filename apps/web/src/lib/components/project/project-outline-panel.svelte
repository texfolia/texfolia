<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Tree from "#lib/components/ui/tree/index.ts";
  import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import treeStyles from "#lib/components/ui/tree/tree.module.css";
  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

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
    <Tree.Item
      value={`${item.path}:${item.line}:${item.title}`}
      branch={hasChildren}
    >
      <Tree.Label onclick={() => workspace.revealSource(item.path, item.line)}>
        {#if hasChildren}
          <Tree.Indicator>
            <ChevronRight aria-hidden="true" />
          </Tree.Indicator>
        {/if}
        <span class={treeStyles.label}>{item.title}</span>
        <Badge variant="secondary" size="sm">L{item.line}</Badge>
      </Tree.Label>
      {#if hasChildren}
        <Tree.Group>
          {@render renderOutline(item.children)}
        </Tree.Group>
      {/if}
    </Tree.Item>
  {/each}
{/snippet}

<div class={styles.panel}>
  <div class={styles.panelHeader}>
    <span class={styles.panelTitle}>Outline</span>
    <Button
      type="button"
      size="xs"
      variant="outline"
      onclick={() => {
        refreshSeq += 1;
      }}
    >
      Refresh
    </Button>
  </div>

  <div class={styles.panelScroll}>
    {#if loading && items.length === 0}
      <p class={styles.muted}>Loading outline…</p>
    {:else if items.length === 0}
      <p class={styles.muted}>No headings found.</p>
    {:else}
      <Tree.Root aria-label="Outline">
        {@render renderOutline(items)}
      </Tree.Root>
    {/if}
  </div>
</div>
