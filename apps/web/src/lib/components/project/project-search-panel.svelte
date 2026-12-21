<script lang="ts">
  import { Search } from "@lucide/svelte";

  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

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

<section aria-label="Search project files" class={styles.panel}>
  <div class={styles.panelBody}>
    <form class={styles.stack} onsubmit={runSearch}>
      <Input
        size="sm"
        type="search"
        required
        clearable
        bind:value={query}
        aria-label="Search query"
        placeholder="Search in project…"
      >
        {#snippet leading()}
          <Search aria-hidden="true" />
        {/snippet}
      </Input>

      <div class={styles.inlineRow}>
        <label class={styles.checkLabel}>
          <Checkbox bind:checked={caseSensitive} aria-label="Case sensitive" />
          <span>Case sensitive</span>
        </label>
        <label class={styles.checkLabel}>
          <Checkbox bind:checked={regex} aria-label="Regular expression" />
          <span>Regex</span>
        </label>
      </div>

      <Button
        type="submit"
        size="sm"
        variant="outline"
        loading={searching}
        class={styles.fullWidth}
      >
        Search
      </Button>
    </form>

    {#if error}
      <Alert.Root variant="error">
        <Alert.Description>{error}</Alert.Description>
      </Alert.Root>
    {/if}
  </div>

  <div class={styles.panelScroll}>
    {#if hasSearched && results.length === 0 && !searching}
      <p class={styles.muted}>No matches.</p>
    {:else if results.length > 0}
      <ul aria-label="Search results" class={styles.stackTight}>
        {#each results as group (group.path)}
          <li class={styles.stackTight}>
            <div class={styles.groupHeading}>
              {group.path} ({group.matches.length})
            </div>
            {#each group.matches as match (`${group.path}:${match.line}`)}
              <button
                type="button"
                class={styles.rowCard}
                onclick={() => workspace.revealSource(group.path, match.line)}
              >
                <span class={styles.tabular}>{match.line}:</span>
                {match.preview}
              </button>
            {/each}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</section>
