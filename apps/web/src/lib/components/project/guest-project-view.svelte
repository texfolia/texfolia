<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { WorkspaceNode } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    projectId: string;
    projectName: string;
    nodes: WorkspaceNode[];
    contents: Record<string, string>;
  }

  let { projectId, projectName, nodes, contents }: Props = $props();

  const files = $derived(nodes.filter((n) => n.kind !== "folder"));
  let selectedId = $state<string | null>(null);
  let loadedContents = $state<Record<string, string>>({});
  const active = $derived(
    files.find((f) => f.id === selectedId) ?? files[0] ?? null,
  );

  $effect(() => {
    const file = active;
    if (!file || file.kind !== "text") return;
    if (
      contents[file.id] !== undefined ||
      loadedContents[file.id] !== undefined
    )
      return;
    fetch(`/api/sources/${projectId}/${file.id}`)
      .then(async (res) => {
        if (!res.ok) return "";
        const data = (await res.json()) as { content?: string };
        return typeof data.content === "string" ? data.content : "";
      })
      .then((text) => {
        loadedContents = { ...loadedContents, [file.id]: text };
      })
      .catch(() => {});
  });
</script>

<div class={styles.panel} style="height: 100dvh">
  <header
    class={styles.panelHeader}
    style="height: 2.75rem; padding-inline: 1rem"
  >
    <h1 style="font-size: 0.875rem; font-weight: 600">{projectName}</h1>
    <Badge variant="secondary">View-only access</Badge>
  </header>

  <div
    style="display: grid; grid-template-columns: 16rem minmax(0, 1fr); flex: 1; min-height: 0"
  >
    <nav
      aria-label="Project files"
      style="border-inline-end: 1px solid var(--border); background-color: var(--sidebar); padding: 0.75rem; overflow-y: auto; display: flex; flex-direction: column; gap: 0.25rem"
    >
      {#each files as file (file.id)}
        <Button
          type="button"
          variant={active?.id === file.id ? "secondary" : "ghost"}
          size="sm"
          style="justify-content: flex-start"
          onclick={() => {
            selectedId = file.id;
          }}
        >
          <span class={styles.truncate}>{file.path}</span>
        </Button>
      {/each}
    </nav>

    <section
      aria-label="File preview"
      style="min-height: 0; overflow: auto; padding: 1rem"
    >
      {#if active}
        {#if active.kind === "text"}
          <pre class={styles.preLog}>{loadedContents[active.id] ??
              contents[active.id] ??
              active.content ??
              ""}</pre>
        {:else}
          <Button
            href="/api/sources/{projectId}/{active.id}"
            download={active.name}
            variant="outline"
            size="sm"
          >
            Download file ({active.path})
          </Button>
        {/if}
      {:else}
        <p class={styles.muted}>No files in this project.</p>
      {/if}
    </section>
  </div>
</div>
