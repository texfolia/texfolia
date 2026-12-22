<script lang="ts">
  import {
    closeSearchPanel,
    findNext,
    findPrevious,
    replaceAll,
    replaceNext,
    SearchQuery,
    selectMatches,
  } from "@codemirror/search";
  import { type EditorView } from "@codemirror/view";
  import { ArrowDown, ArrowUp, X } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";

  let {
    view,
    query,
    readOnly,
    onQuery,
  }: {
    view: EditorView;
    query: SearchQuery;
    readOnly: boolean;
    onQuery: (query: SearchQuery) => void;
  } = $props();

  function keydown(event: KeyboardEvent) {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      if (event.target.name === "search") {
        event.preventDefault();
        (event.shiftKey ? findPrevious : findNext)(view);
      } else if (event.target.name === "replace") {
        event.preventDefault();
        replaceNext(view);
      }
    }
  }

  function commit(changes: Partial<SearchQuery>) {
    onQuery(new SearchQuery({ ...query, ...changes }));
  }

  const flags = [
    { key: "caseSensitive", label: "Match case" },
    { key: "regexp", label: "Regular expression" },
    { key: "wholeWord", label: "Whole word" },
  ] as const;
</script>

<div role="search" aria-label="Find in file" class="flex flex-col gap-2 p-2">
  <div class="flex flex-wrap items-center gap-1.5">
    <Input
      name="search"
      main-field="true"
      aria-label="Find"
      aria-invalid={query.search.length > 0 && !query.valid}
      placeholder="Find"
      size="sm"
      class="min-w-28 flex-1"
      value={query.search}
      onkeydown={keydown}
      onValueChange={(search) => commit({ search })}
    />
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Previous match"
      onclick={() => findPrevious(view)}
    >
      <ArrowUp aria-hidden="true" />
    </Button>
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Next match"
      onclick={() => findNext(view)}
    >
      <ArrowDown aria-hidden="true" />
    </Button>
    <Button variant="ghost" size="sm" onclick={() => selectMatches(view)}
      >Select all</Button
    >
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Close find"
      onclick={() => closeSearchPanel(view)}
    >
      <X aria-hidden="true" />
    </Button>
  </div>
  {#if !readOnly}
    <div class="flex flex-wrap items-center gap-1.5">
      <Input
        name="replace"
        aria-label="Replace"
        placeholder="Replace"
        size="sm"
        class="min-w-28 flex-1"
        value={query.replace}
        onkeydown={keydown}
        onValueChange={(replace) => commit({ replace })}
      />
      <Button variant="outline" size="sm" onclick={() => replaceNext(view)}
        >Replace</Button
      >
      <Button variant="outline" size="sm" onclick={() => replaceAll(view)}
        >Replace all</Button
      >
    </div>
  {/if}
  <div class="flex flex-wrap items-center gap-1.5">
    {#each flags as { key, label } (key)}
      <Button
        variant={query[key] ? "secondary" : "ghost"}
        size="xs"
        aria-pressed={query[key]}
        onclick={() => commit({ [key]: !query[key] })}>{label}</Button
      >
    {/each}
  </div>
</div>
