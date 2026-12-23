<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as Tree from "#lib/components/ui/tree/index.ts";
  import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import treeStyles from "#lib/components/ui/tree/tree.module.css";
  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

  const loading = $derived(
    workspace.nodes.some(
      ({ id, path }) =>
        path.endsWith(".tex") && workspace.text(id) === undefined,
    ),
  );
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
  </div>

  <div class={styles.panelScroll}>
    {#if loading && workspace.outline.length === 0}
      <p class={styles.muted}>Loading outline…</p>
    {:else if workspace.outline.length === 0}
      <p class={styles.muted}>No headings found.</p>
    {:else}
      <Tree.Root aria-label="Outline">
        {@render renderOutline(workspace.outline)}
      </Tree.Root>
    {/if}
  </div>
</div>
