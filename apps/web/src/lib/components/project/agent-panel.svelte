<script lang="ts">
  import {
    ArrowUp,
    Check,
    Plus,
    Sparkles,
    Square,
    Trash2,
    X,
  } from "@lucide/svelte";
  import { Textarea as UiTextarea } from "@ui-sdk/svelte/textarea";

  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Collapsible from "#lib/components/ui/collapsible/index.ts";
  import * as Empty from "#lib/components/ui/empty/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as ScrollArea from "#lib/components/ui/scroll-area/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./agent-panel.module.css";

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

  interface Props {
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
  }

  let {
    workspace,
    threadTitle = "New chat",
    messages = [],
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
  }: Props = $props();

  const modelOptions = [
    { value: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
    { value: "gpt-4.1", label: "GPT-4.1" },
    { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
  ] as const;

  let input = $state("");
  let selectedModel = $state<string | null>("claude-sonnet-4-5");
  let selectedMode = $state<string | null>("edit");
  let selectedVisibility = $state<string | null>("private");
  let titleDraft = $state("New chat");
  let deleteOpen = $state(false);
  let history = $state<string[]>([]);
  let historyIndex = $state(-1);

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
    history = [trimmed, ...history.slice(0, 49)];
    historyIndex = -1;
    input = "";
    await onSendMessage(trimmed, selectedModel ?? "claude-sonnet-4-5");
  }

  function handleComposerKeyDown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      (e.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
      return;
    }
    if (e.key === "ArrowUp" && !input && history.length > 0) {
      e.preventDefault();
      const nextIdx = Math.min(historyIndex + 1, history.length - 1);
      historyIndex = nextIdx;
      input = history[nextIdx] ?? "";
    } else if (e.key === "ArrowDown" && historyIndex >= 0) {
      e.preventDefault();
      const nextIdx = historyIndex - 1;
      historyIndex = nextIdx;
      input = nextIdx >= 0 ? (history[nextIdx] ?? "") : "";
    }
  }
</script>

<div class={styles.root}>
  <header class={styles.header}>
    <h3 class={styles.headerTitle}>{threadTitle}</h3>
    <div class={styles.headerActions}>
      <Button type="button" size="xs" variant="outline" onclick={onNewChat}>
        <Plus aria-hidden="true" />
        <span>New chat</span>
      </Button>
    </div>
  </header>

  {#if error}
    <div class={styles.alertWrap}>
      <Alert.Root variant="error">
        <Alert.Description>{error}</Alert.Description>
      </Alert.Root>
    </div>
  {/if}

  <div class={styles.settingsWrap}>
    <div class={styles.settingsCard}>
      <Collapsible.Root>
        <Collapsible.Trigger>Chat settings</Collapsible.Trigger>
        <Collapsible.Panel>
          <div class={styles.settingsForm}>
            <Field.Root>
              <Field.Label>Chat title</Field.Label>
              <Input
                size="sm"
                maxlength={200}
                bind:value={titleDraft}
                placeholder="Chat title"
              />
            </Field.Root>

            <div class={styles.settingsGrid}>
              <Field.Root>
                <Field.Label>Mode</Field.Label>
                <Select.Root bind:value={selectedMode}>
                  <Select.Trigger size="sm" aria-label="Mode">
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="edit" label="Edit">Edit</Select.Item>
                    <Select.Item value="review" label="Review">
                      Review
                    </Select.Item>
                    <Select.Item value="research" label="Research">
                      Research
                    </Select.Item>
                  </Select.Content>
                </Select.Root>
              </Field.Root>
              <Field.Root>
                <Field.Label>Visibility</Field.Label>
                <Select.Root bind:value={selectedVisibility}>
                  <Select.Trigger size="sm" aria-label="Visibility">
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="private" label="Private">
                      Private
                    </Select.Item>
                    <Select.Item value="shared" label="Shared with project">
                      Shared with project
                    </Select.Item>
                  </Select.Content>
                </Select.Root>
              </Field.Root>
            </div>

            <div class={styles.settingsFooter}>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onclick={() =>
                  onUpdateSettings?.({
                    title: titleDraft,
                    mode: selectedMode ?? "edit",
                    visibility: selectedVisibility ?? "private",
                    model: selectedModel ?? "claude-sonnet-4-5",
                  })}
              >
                Save settings
              </Button>

              {#if workspace.activeAgentThreadId}
                <Button
                  type="button"
                  size="xs"
                  variant="destructive-outline"
                  onclick={() => {
                    deleteOpen = true;
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  <span>Delete chat</span>
                </Button>
              {/if}
            </div>
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </div>
  </div>

  <ScrollArea.Root class={styles.messagesScroll}>
    <ScrollArea.Viewport>
      <ScrollArea.Content>
        <ol aria-label="Chat messages" class={styles.messages}>
          {#if messages.length === 0}
            <li class={styles.emptyWrap}>
              <Empty.Root>
                <Empty.Media>
                  <Sparkles aria-hidden="true" />
                </Empty.Media>
                <Empty.Header>
                  <Empty.Title>Start a conversation</Empty.Title>
                  <Empty.Description>
                    Ask the agent to revise a LaTeX section, check citations, or
                    diagnose compile errors.
                  </Empty.Description>
                </Empty.Header>
              </Empty.Root>
            </li>
          {/if}

          {#each messages as msg (msg.id)}
            <li class={styles.message} data-role={msg.role}>
              <div class={styles.messageMeta}>
                <span>{msg.role === "user" ? "You" : "Agent"}</span>
              </div>
              <div class={styles.bubble}>
                {#if msg.reasoning}
                  <div class={styles.reasoningBox}>
                    <Collapsible.Root>
                      <Collapsible.Trigger>Reasoning</Collapsible.Trigger>
                      <Collapsible.Panel>
                        <div class={styles.reasoningBody}>{msg.reasoning}</div>
                      </Collapsible.Panel>
                    </Collapsible.Root>
                  </div>
                {/if}
                <div>{msg.content}</div>

                {#if msg.proposals && msg.proposals.length > 0}
                  <div class={styles.proposals}>
                    {#each msg.proposals as prop (prop.id)}
                      <div class={styles.proposalCard}>
                        <div class={styles.proposalHeader}>
                          <span class={styles.proposalPath}>{prop.path}</span>
                          {#if prop.status === "accepted"}
                            <Badge variant="success" size="sm">Applied</Badge>
                          {:else if prop.status === "rejected"}
                            <Badge variant="secondary" size="sm">
                              Rejected
                            </Badge>
                          {:else}
                            <div class={styles.proposalActions}>
                              <Button
                                type="button"
                                size="xs"
                                onclick={() => onApproveProposal(prop)}
                              >
                                <Check aria-hidden="true" />
                                <span>Approve</span>
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onclick={() => onRejectProposal(prop)}
                              >
                                <X aria-hidden="true" />
                                <span>Reject</span>
                              </Button>
                            </div>
                          {/if}
                        </div>
                        {#if prop.summary}
                          <p class={styles.proposalSummary}>{prop.summary}</p>
                        {/if}
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            </li>
          {/each}
        </ol>
      </ScrollArea.Content>
    </ScrollArea.Viewport>
    <ScrollArea.Scrollbar orientation="vertical" />
  </ScrollArea.Root>

  <form class={styles.composerWrap} onsubmit={handleSubmit}>
    <div class={styles.composer}>
      <UiTextarea
        bind:value={input}
        maxlength={32768}
        required
        rows={3}
        aria-label="Message"
        placeholder="Ask the agent to edit LaTeX, explain an error, or check citations…"
        class={styles.composerInput}
        onkeydown={handleComposerKeyDown}
      />
      <div class={styles.composerFooter}>
        <div class={styles.composerMeta}>
          <Select.Root bind:value={selectedModel}>
            <Select.Trigger
              size="sm"
              aria-label="Model"
              class={styles.modelSelect}
            >
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {#each modelOptions as m (m.value)}
                <Select.Item value={m.value} label={m.label}>
                  {m.label}
                </Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
        {#if streaming}
          <Button
            type="button"
            size="xs"
            variant="outline"
            onclick={onStopReply}
          >
            <Square aria-hidden="true" fill="currentColor" />
            <span>Stop</span>
          </Button>
        {:else}
          <Button
            type="submit"
            size="icon-sm"
            aria-label="Send message"
            disabled={!input.trim()}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
        {/if}
      </div>
    </div>
  </form>
</div>

<AlertDialog.Root bind:open={deleteOpen}>
  <AlertDialog.Backdrop />
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Delete this chat?</AlertDialog.Title>
      <AlertDialog.Description>
        This removes the conversation history from this project.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Close>
        {#snippet render({ props })}
          <Button {...props} variant="outline" size="sm">Cancel</Button>
        {/snippet}
      </AlertDialog.Close>
      <Button
        variant="destructive"
        size="sm"
        onclick={async () => {
          deleteOpen = false;
          await onDeleteThread();
        }}
      >
        Delete chat
      </Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
