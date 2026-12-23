<script lang="ts">
  import { SquarePen } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { agentThreads } from "#lib/projects/agent.remote.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  const query = $derived(agentThreads(workspace.projectId));
  const threads = $derived(query.current ?? []);

  function open(threadId?: string) {
    workspace.selectAgentThread(threadId);
    workspace.openToolPanel("agent");
  }
</script>

<div class={styles.panel}>
  <div class={styles.panelHeader}>
    <span class={styles.panelTitle}>Chats</span>
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <Button
            {...props}
            variant="ghost"
            size="icon-xs"
            aria-label="New chat"
            onclick={() => open()}
          >
            <SquarePen aria-hidden="true" />
          </Button>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="bottom">New chat</Tooltip.Content>
    </Tooltip.Root>
  </div>

  <div class={styles.panelScroll}>
    {#if threads.length === 0}
      <p class={styles.muted}>No chats yet.</p>
    {:else}
      <div class={styles.stackTight}>
        {#each threads as thread (thread.id)}
          {const active = $derived(workspace.agentThreadId === thread.id)}
          <button
            type="button"
            aria-current={active ? "true" : undefined}
            class={styles.rowButton}
            style={active
              ? "background-color: var(--accent); font-weight: 500;"
              : undefined}
            onclick={() => open(thread.id)}
          >
            <div class={styles.truncate}>
              <div>{thread.title}</div>
              <div class={styles.tabular}>
                {thread.mode}
                {#if thread.visibility === "shared"}
                  · shared
                {/if}
              </div>
            </div>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</div>
