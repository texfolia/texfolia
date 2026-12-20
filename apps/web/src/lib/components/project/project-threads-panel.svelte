<script lang="ts">
  import { SquarePen } from "@lucide/svelte";
  import { Toolbar, ToolbarButton } from "@ui-sdk/svelte/toolbar";
  import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
  } from "@ui-sdk/svelte/tooltip";

  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  export type AgentThreadSummary = {
    id: string;
    title: string;
    mode?: string;
    visibility?: string;
    updatedAt?: string | Date;
  };

  let {
    workspace,
    threads = [] as AgentThreadSummary[],
    onNewChat,
    onSelectThread,
  }: {
    workspace: ProjectWorkspaceState;
    threads?: AgentThreadSummary[];
    onNewChat: () => void;
    onSelectThread: (threadId: string) => void;
  } = $props();
</script>

<div class="bg-background flex h-full min-h-0 flex-col">
  <div
    class="flex h-8 shrink-0 items-center justify-between border-b border-(--hairline) px-2.5"
  >
    <span class="text-muted-foreground text-xs font-medium">Chats</span>
    <Toolbar aria-label="Chats actions">
      <Tooltip>
        <TooltipTrigger>
          {#snippet render({ props })}
            <ToolbarButton
              {...props}
              aria-label="New chat"
              class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-6 place-items-center rounded"
              onclick={onNewChat}
            >
              <SquarePen class="size-3.5" aria-hidden="true" />
            </ToolbarButton>
          {/snippet}
        </TooltipTrigger>
        <TooltipContent side="bottom" class="text-xs">New chat</TooltipContent>
      </Tooltip>
    </Toolbar>
  </div>

  <div class="min-h-0 flex-1 overflow-auto p-1.5">
    {#if threads.length === 0}
      <p class="text-muted-foreground p-2 text-xs">No chats yet.</p>
    {:else}
      <div class="space-y-0.5">
        {#each threads as thread (thread.id)}
          {const active = $derived(workspace.activeAgentThreadId === thread.id)}
          <button
            type="button"
            aria-current={active ? "true" : undefined}
            class="hover:bg-hover flex w-full flex-col rounded-md px-2 py-1.5 text-left transition-colors {active
              ? 'bg-accent text-foreground'
              : 'text-foreground/90'}"
            onclick={() => {
              onSelectThread(thread.id);
              workspace.openToolPanel("agent");
            }}
          >
            <span class="truncate text-xs font-medium">{thread.title}</span>
            <span class="text-muted-foreground truncate text-[11px]">
              {thread.mode ?? "edit"}
              {#if thread.visibility === "shared"}
                · shared
              {/if}
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</div>
