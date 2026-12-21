<script lang="ts">
  import { Search } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { searchLatexSymbols } from "#lib/editor/symbols/catalog.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    onInsertSymbol: (command: string, pkg?: string) => void;
  }

  let { onInsertSymbol }: Props = $props();

  let query = $state("");
  const matches = $derived(searchLatexSymbols(query).slice(0, 120));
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
            onclick={() =>
              onInsertSymbol(sym.command, sym.package ?? undefined)}
          >
            <span class={styles.truncate}>{sym.name}</span>
            <Badge variant="secondary" size="sm">{sym.command}</Badge>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</section>
