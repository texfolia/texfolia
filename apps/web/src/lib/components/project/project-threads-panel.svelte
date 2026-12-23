<script lang="ts">
  import { SquarePen } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { AgentChatSettings } from "#lib/projects/agent-settings.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  export type AgentThreadSummary = {
    id: string;
    title: string;
    model: string | null;
    mode: AgentChatSettings["mode"];
    visibility: AgentChatSettings["visibility"];
    owned: boolean;
    updatedAt?: string | Date;
  };

  interface Props {
    workspace: ProjectWorkspaceState;
    threads?: AgentThreadSummary[];
    onNewChat: () => void;
    onSelectThread: (threadId: string) => void;
  }

  let { workspace, threads = [], onNewChat, onSelectThread }: Props = $props();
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
            onclick={onNewChat}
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
          {const active = $derived(workspace.activeAgentThreadId === thread.id)}
          <button
            type="button"
            aria-current={active ? "true" : undefined}
            class={styles.rowButton}
            style={active
              ? "background-color: var(--accent); font-weight: 500;"
              : undefined}
            onclick={() => {
              onSelectThread(thread.id);
              workspace.openToolPanel("agent");
            }}
          >
            <div class={styles.truncate}>
              <div>{thread.title}</div>
              <div class={styles.tabular}>
                {thread.mode ?? "edit"}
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
