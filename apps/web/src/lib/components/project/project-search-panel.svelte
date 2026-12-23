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
  let submitted = $state.raw<{ pattern: RegExp } | null>(null);
  let error = $state("");

  const files = $derived(
    submitted ? workspace.nodes.filter(({ kind }) => kind === "text") : [],
  );
  const searching = $derived(
    files.some(({ id }) => workspace.text(id) === undefined),
  );
  const results = $derived(
    files.flatMap(({ id, path }) => {
      const matches = (workspace.text(id) ?? "")
        .split("\n")
        .flatMap((line, index) =>
          submitted?.pattern.test(line)
            ? [{ line: index + 1, preview: line.trim() }]
            : [],
        )
        .slice(0, 100);
      return matches.length ? [{ path, matches }] : [];
    }),
  );

  function runSearch(event: SubmitEvent) {
    event.preventDefault();
    const source = query.trim();
    error = "";
    submitted = null;
    if (!source) return;
    try {
      submitted = {
        pattern: new RegExp(
          regex ? source : source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          caseSensitive ? "" : "i",
        ),
      };
    } catch (cause) {
      error =
        cause instanceof Error ? cause.message : "Invalid search pattern.";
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
    {#if submitted && results.length === 0 && !searching}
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
