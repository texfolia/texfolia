<script lang="ts">
  import { searchLatexSymbols } from "#lib/editor/symbols/catalog.ts";

  let {
    onInsertSymbol,
  }: {
    onInsertSymbol: (command: string, pkg?: string) => void;
  } = $props();

  let query = $state("");
  const matches = $derived(searchLatexSymbols(query).slice(0, 120));
</script>

<section
  aria-label="Symbols"
  class="bg-background flex h-full min-h-0 flex-col p-2.5"
>
  <input
    type="search"
    bind:value={query}
    aria-label="Search symbols"
    placeholder="alpha, sum, arrow…"
    class="border-border bg-background focus:ring-ring h-8 w-full shrink-0 rounded-md border px-2.5 text-xs outline-none focus:ring-2"
  />

  <div class="mt-2 min-h-0 flex-1 overflow-auto">
    {#if matches.length === 0}
      <p class="text-muted-foreground p-2 text-xs">No matching symbols.</p>
    {:else}
      <div class="space-y-0.5">
        {#each matches as sym (`${sym.command}:${sym.name}`)}
          <button
            type="button"
            class="hover:bg-hover flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs"
            onclick={() =>
              onInsertSymbol(sym.command, sym.package ?? undefined)}
          >
            <span class="min-w-0 truncate">{sym.name}</span>
            <code
              class="bg-muted text-muted-foreground shrink-0 rounded px-1 py-0.5 font-mono text-[11px]"
            >
              {sym.command}
            </code>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</section>
