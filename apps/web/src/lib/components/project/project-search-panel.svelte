<script lang="ts">
  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  let query = $state("");
  let caseSensitive = $state(false);
  let regex = $state(false);
  let searching = $state(false);
  let hasSearched = $state(false);
  let error = $state("");
  let results = $state<
    { path: string; matches: { line: number; preview: string }[] }[]
  >([]);

  async function ensureTextSources() {
    const missing = workspace.nodes.filter(
      (n) =>
        n.kind === "text" &&
        workspace.contents[n.id] === undefined &&
        n.content === undefined,
    );
    if (missing.length === 0) return;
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
  }

  async function runSearch(e: SubmitEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      results = [];
      hasSearched = false;
      return;
    }
    searching = true;
    hasSearched = true;
    error = "";
    try {
      await ensureTextSources();
      const flags = caseSensitive ? "g" : "gi";
      const pattern = regex
        ? new RegExp(q, flags)
        : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);

      const grouped: {
        path: string;
        matches: { line: number; preview: string }[];
      }[] = [];
      for (const node of workspace.nodes) {
        if (node.kind !== "text") continue;
        const text = workspace.contents[node.id] ?? node.content ?? "";
        const lines = text.split("\n");
        const matches: { line: number; preview: string }[] = [];
        for (let i = 0; i < lines.length; i++) {
          pattern.lastIndex = 0;
          if (pattern.test(lines[i])) {
            matches.push({ line: i + 1, preview: lines[i].trim() });
            if (matches.length >= 100) break;
          }
        }
        if (matches.length > 0) {
          grouped.push({ path: node.path, matches });
        }
      }
      results = grouped;
    } catch (err) {
      error = err instanceof Error ? err.message : "Invalid search pattern.";
      results = [];
    } finally {
      searching = false;
    }
  }
</script>

<section
  aria-label="Search project files"
  class="bg-background flex h-full min-h-0 flex-col p-3"
>
  <form class="space-y-2" onsubmit={runSearch}>
    <input
      type="search"
      required
      bind:value={query}
      aria-label="Search query"
      placeholder="Search in project…"
      class="border-border bg-background focus:ring-ring h-8 w-full rounded-md border px-2.5 text-xs outline-none focus:ring-2"
    />
    <div
      class="text-muted-foreground flex flex-wrap items-center gap-3 text-xs"
    >
      <label class="flex items-center gap-1.5">
        <input type="checkbox" bind:checked={caseSensitive} />
        <span>Case sensitive</span>
      </label>
      <label class="flex items-center gap-1.5">
        <input type="checkbox" bind:checked={regex} />
        <span>Regular expression</span>
      </label>
    </div>
    <Button
      type="submit"
      size="sm"
      variant="outline"
      disabled={searching}
      class="w-full"
    >
      {searching ? "Searching…" : "Search"}
    </Button>
  </form>

  {#if error}
    <p class="text-destructive mt-2 text-xs">{error}</p>
  {/if}

  <div class="mt-3 min-h-0 flex-1 overflow-auto">
    {#if hasSearched && results.length === 0 && !searching}
      <p class="text-muted-foreground text-xs">No matches.</p>
    {:else if results.length > 0}
      <ul aria-label="Search results" class="space-y-3">
        {#each results as group (group.path)}
          <li class="space-y-1">
            <div class="text-muted-foreground truncate text-xs font-medium">
              {group.path} ({group.matches.length})
            </div>
            <div class="space-y-1">
              {#each group.matches as match (`${group.path}:${match.line}`)}
                <button
                  type="button"
                  class="border-border hover:bg-hover block w-full truncate rounded border px-2 py-1 text-left font-mono text-[11px]"
                  onclick={() => workspace.revealSource(group.path, match.line)}
                >
                  <span class="text-muted-foreground">{match.line}:</span>
                  {match.preview}
                </button>
              {/each}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</section>
