<script lang="ts">
  import { Check, ChevronRight, Square, X } from "@lucide/svelte";
  import {
    Collapsible,
    CollapsiblePanel,
    CollapsibleTrigger,
  } from "@ui-sdk/svelte/collapsible";

  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  export type AgentProposal = {
    id: string;
    path: string;
    summary?: string;
    content: string;
    status?: "pending" | "accepted" | "rejected";
  };

  export type AgentMessage = {
    id: string;
    role: "user" | "assistant";
    content: string;
    reasoning?: string;
    proposals?: AgentProposal[];
  };

  let {
    workspace,
    threadTitle = "New chat",
    messages = [] as AgentMessage[],
    model = "claude-sonnet-4-5",
    mode = "edit",
    visibility = "private",
    streaming = false,
    error = "",
    onNewChat,
    onSendMessage,
    onStopReply,
    onDeleteThread,
    onUpdateSettings,
    onApproveProposal,
    onRejectProposal,
  }: {
    workspace: ProjectWorkspaceState;
    threadTitle?: string;
    messages?: AgentMessage[];
    model?: string;
    mode?: string;
    visibility?: string;
    streaming?: boolean;
    error?: string;
    onNewChat: () => void;
    onSendMessage: (message: string, model: string) => Promise<void>;
    onStopReply: () => void;
    onDeleteThread: () => Promise<void>;
    onUpdateSettings?: (settings: {
      title: string;
      mode: string;
      visibility: string;
      model: string;
    }) => void;
    onApproveProposal: (proposal: AgentProposal) => void;
    onRejectProposal: (proposal: AgentProposal) => void;
  } = $props();

  let input = $state("");
  let selectedModel = $state("claude-sonnet-4-5");
  let selectedMode = $state("edit");
  let selectedVisibility = $state("private");
  let titleDraft = $state("New chat");
  let confirmingDelete = $state(false);

  $effect(() => {
    selectedModel = model;
    selectedMode = mode;
    selectedVisibility = visibility;
    titleDraft = threadTitle;
  });

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    input = "";
    await onSendMessage(trimmed, selectedModel);
  }
</script>

<div class="bg-background flex h-full min-h-0 flex-col p-3">
  {#if error}
    <div
      class="border-destructive/40 bg-destructive/10 text-destructive mb-2 rounded-md border p-2 text-xs"
    >
      {error}
    </div>
  {/if}

  <div class="flex shrink-0 items-center justify-between gap-2 pb-2">
    <h3 class="min-w-0 truncate text-xs font-semibold">{threadTitle}</h3>
    <Button type="button" size="sm" variant="outline" onclick={onNewChat}>
      New chat
    </Button>
  </div>

  <Collapsible class="border-border mb-2 shrink-0 rounded-md border">
    <CollapsibleTrigger
      class="text-muted-foreground hover:text-foreground flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-xs font-medium"
    >
      <ChevronRight
        class="size-3.5 transition-transform [[data-open]_&]:rotate-90"
        aria-hidden="true"
      />
      <span>Chat settings</span>
    </CollapsibleTrigger>
    <CollapsiblePanel class="border-border space-y-2 border-t p-2.5 text-xs">
      <div class="grid gap-1">
        <label class="text-muted-foreground text-[11px]" for="agent-title"
          >Chat title</label
        >
        <input
          id="agent-title"
          type="text"
          maxlength={200}
          bind:value={titleDraft}
          class="border-border bg-background h-7 rounded border px-2 text-xs"
        />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div class="grid gap-1">
          <label class="text-muted-foreground text-[11px]" for="agent-mode"
            >Mode</label
          >
          <select
            id="agent-mode"
            bind:value={selectedMode}
            class="border-border bg-background h-7 rounded border px-1.5 text-xs"
          >
            <option value="edit">Edit</option>
            <option value="review">Review</option>
            <option value="research">Research</option>
          </select>
        </div>
        <div class="grid gap-1">
          <label class="text-muted-foreground text-[11px]" for="agent-vis"
            >Visibility</label
          >
          <select
            id="agent-vis"
            bind:value={selectedVisibility}
            class="border-border bg-background h-7 rounded border px-1.5 text-xs"
          >
            <option value="private">Private</option>
            <option value="shared">Shared with project</option>
          </select>
        </div>
      </div>
      <div class="grid gap-1">
        <label class="text-muted-foreground text-[11px]" for="agent-model"
          >Model</label
        >
        <select
          id="agent-model"
          bind:value={selectedModel}
          class="border-border bg-background h-7 rounded border px-1.5 text-xs"
        >
          <option value="claude-sonnet-4-5">Claude Sonnet 4.5</option>
          <option value="gpt-4.1">GPT-4.1</option>
          <option value="gemini-2.5-pro">Gemini 2.5 Pro</option>
        </select>
      </div>
      <div class="flex items-center justify-between pt-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onclick={() =>
            onUpdateSettings?.({
              title: titleDraft,
              mode: selectedMode,
              visibility: selectedVisibility,
              model: selectedModel,
            })}
        >
          Save settings
        </Button>

        {#if workspace.activeAgentThreadId}
          {#if confirmingDelete}
            <div class="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onclick={() => {
                  confirmingDelete = false;
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onclick={async () => {
                  confirmingDelete = false;
                  await onDeleteThread();
                }}
              >
                Confirm deletion
              </Button>
            </div>
          {:else}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onclick={() => {
                confirmingDelete = true;
              }}
            >
              Delete chat
            </Button>
          {/if}
        {/if}
      </div>
    </CollapsiblePanel>
  </Collapsible>

  <ol
    aria-label="Chat messages"
    class="min-h-0 flex-1 space-y-2.5 overflow-auto py-1"
  >
    {#if messages.length === 0}
      <li class="text-muted-foreground py-6 text-center text-xs">
        Ask the agent to edit LaTeX, fix compile errors, or review sections.
      </li>
    {/if}
    {#each messages as msg (msg.id)}
      <li class="border-border bg-chrome-panel rounded-lg border p-2.5 text-xs">
        <div class="text-muted-foreground mb-1 text-[11px] font-semibold">
          {msg.role === "user" ? "You" : "Agent"}
        </div>
        {#if msg.reasoning}
          <Collapsible
            class="border-border/60 bg-background/60 mb-2 rounded border"
          >
            <CollapsibleTrigger
              class="text-muted-foreground flex w-full items-center gap-1 px-2 py-1 text-[11px]"
            >
              <ChevronRight class="size-3" aria-hidden="true" />
              <span>Reasoning</span>
            </CollapsibleTrigger>
            <CollapsiblePanel
              class="border-border/60 text-muted-foreground border-t p-2 font-mono text-[11px] whitespace-pre-wrap"
            >
              {msg.reasoning}
            </CollapsiblePanel>
          </Collapsible>
        {/if}
        <div class="leading-relaxed whitespace-pre-wrap">{msg.content}</div>

        {#if msg.proposals && msg.proposals.length > 0}
          <div class="mt-2 space-y-2">
            {#each msg.proposals as prop (prop.id)}
              <div class="border-border bg-background rounded border p-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-mono text-[11px] font-medium"
                    >{prop.path}</span
                  >
                  {#if prop.status === "accepted"}
                    <span class="text-success text-[11px]">Applied</span>
                  {:else if prop.status === "rejected"}
                    <span class="text-muted-foreground text-[11px]"
                      >Rejected</span
                    >
                  {:else}
                    <div class="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        onclick={() => onApproveProposal(prop)}
                      >
                        <Check class="size-3" aria-hidden="true" />
                        <span>Approve</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onclick={() => onRejectProposal(prop)}
                      >
                        <X class="size-3" aria-hidden="true" />
                        <span>Reject</span>
                      </Button>
                    </div>
                  {/if}
                </div>
                {#if prop.summary}
                  <p class="text-muted-foreground mt-1 text-[11px]">
                    {prop.summary}
                  </p>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </li>
    {/each}
  </ol>

  <form
    class="border-border mt-2 shrink-0 space-y-2 border-t pt-2"
    onsubmit={handleSubmit}
  >
    <textarea
      bind:value={input}
      maxlength={32768}
      required
      rows={3}
      aria-label="Message"
      placeholder="Ask the agent…"
      class="border-border bg-background focus:ring-ring w-full resize-none rounded-md border p-2 text-xs outline-none focus:ring-2"
      onkeydown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }
      }}></textarea>
    <div class="flex items-center justify-between gap-2">
      <span class="text-muted-foreground text-[11px]">
        {selectedModel}
      </span>
      {#if streaming}
        <Button type="button" size="sm" variant="outline" onclick={onStopReply}>
          <Square class="size-3 fill-current" aria-hidden="true" />
          <span>Stop reply</span>
        </Button>
      {:else}
        <Button type="submit" size="sm">Send message</Button>
      {/if}
    </div>
  </form>
</div>
