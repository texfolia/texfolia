<script lang="ts">
  import { Search } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { searchLatexSymbols } from "#lib/editor/symbols/catalog.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  let query = $state("");
  const matches = $derived(searchLatexSymbols(query).slice(0, 120));

  function insert(command: string) {
    if (!workspace.editorActions?.insertText) {
      workspace.statusText = "Open a text file to insert symbols.";
      return;
    }
    workspace.editorActions.insertText(command);
    workspace.mobilePage = "editor";
  }
</script>

<section aria-label="Symbols" class={styles.panel}>
  <div class={styles.panelBody}>
    <Input
      size="sm"
      type="search"
      clearable
      bind:value={query}
      aria-label="Search symbols"
      placeholder="alpha, sum, arrow…"
    >
      {#snippet leading()}
        <Search aria-hidden="true" />
      {/snippet}
    </Input>
  </div>

  <div class={styles.panelScroll}>
    {#if matches.length === 0}
      <p class={styles.muted}>No matching symbols.</p>
    {:else}
      <div class={styles.stackTight}>
        {#each matches as sym (`${sym.command}:${sym.name}`)}
          <button
            type="button"
            class={styles.rowButton}
            onclick={() => insert(sym.command)}
          >
            <span class={styles.truncate}>{sym.name}</span>
            <Badge variant="secondary" size="sm">{sym.command}</Badge>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</section>
