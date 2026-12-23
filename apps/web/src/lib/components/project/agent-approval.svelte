<script lang="ts">
  import { Check, X } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { approvalChange } from "#lib/projects/agent-approval.ts";
  import { projectSource } from "#lib/projects/sources.remote.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./agent-panel.module.css";

  let {
    workspace,
    toolName,
    input,
    disabled,
    onDecide,
  }: {
    workspace: ProjectWorkspaceState;
    toolName: string;
    input: unknown;
    disabled: boolean;
    onDecide: (approved: boolean) => void;
  } = $props();

  const proposed = $derived(approvalChange(toolName, input));
  const replaced = $derived(
    proposed.revision
      ? workspace.nodes.find(
          ({ path, kind }) => kind === "text" && path === proposed.path,
        )
      : undefined,
  );
  const source = $derived(
    replaced
      ? projectSource({ projectId: workspace.projectId, nodeId: replaced.id })
      : undefined,
  );
  const change = $derived(
    approvalChange(toolName, input, source?.current?.text),
  );
  const loading = $derived(Boolean(source && !source.ready && !source.error));
  const outdated = $derived(
    Boolean(source?.current && source.current.revision !== change.revision),
  );
  const action = $derived(toolName.replaceAll("_", " "));
</script>

<section class={styles.approval} aria-label={`Approve ${action}`}>
  <header class={styles.approvalHeader}>
    <span class={styles.approvalTitle}>
      <span class="capitalize">{action}</span>
      {#if change.path}<code>{change.path}</code>{/if}
    </span>
    <div class={styles.approvalActions}>
      <Button
        type="button"
        size="xs"
        disabled={disabled || loading}
        onclick={() => onDecide(true)}
      >
        <Check aria-hidden="true" />
        <span>Approve</span>
      </Button>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        {disabled}
        onclick={() => onDecide(false)}
      >
        <X aria-hidden="true" />
        <span>Reject</span>
      </Button>
    </div>
  </header>

  {#if outdated}
    <p class={styles.approvalNote}>
      This file changed after the agent read it, so the replacement will be
      refused.
    </p>
  {/if}

  {#if !loading}
    {#each change.passages as passage, index (index)}
      <pre
        class={styles.approvalDiff}>{#each passage as part, index (index)}<span
          data-change={part.added
            ? "added"
            : part.removed
              ? "removed"
              : undefined}
          >{#if part.added}<span class="sr-only">Added:</span
          >{:else if part.removed}<span class="sr-only">Removed:</span
          >{/if}{part.value}</span
        >{/each}</pre>
    {/each}
  {/if}

  {#if change.details.length}
    <dl class={styles.approvalDetails}>
      {#each change.details as [name, value] (name)}
        <dt>{name}</dt>
        <dd>{value}</dd>
      {/each}
    </dl>
  {/if}
</section>
