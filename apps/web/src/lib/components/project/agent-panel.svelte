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
  import { agentModels } from "#lib/projects/agent-models.remote.ts";
  import {
    type AgentChatSettings,
    type AgentFilePolicy,
    type AgentPermissionMode,
  } from "#lib/projects/agent-settings.ts";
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
    tools?: { id: string; name: string; result?: string }[];
    proposals?: AgentProposal[];
  };

  interface Props {
    workspace: ProjectWorkspaceState;
    threadTitle?: string;
    threadModel?: string | null;
    messages?: AgentMessage[];
    mode?: AgentChatSettings["mode"];
    visibility?: AgentChatSettings["visibility"];
    owned?: boolean;
    streaming?: boolean;
    error?: string;
    onNewChat: () => void;
    onSendMessage: (
      message: string,
      policy: AgentFilePolicy,
      settings: AgentChatSettings,
    ) => Promise<void>;
    onStopReply: () => void;
    onDeleteThread: () => Promise<void>;
    onUpdateSettings?: (settings: AgentChatSettings) => void;
    onApproveProposal: (proposal: AgentProposal) => void;
    onRejectProposal: (proposal: AgentProposal) => void;
  }

  let {
    workspace,
    threadTitle = "New chat",
    threadModel = null,
    messages = [],
    owned = true,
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

  const catalog = agentModels();
  let selectedModel = $derived(threadModel);
  let input = $state("");
  let filePolicy = $state<AgentFilePolicy | null>("ask");
  let selectedMode = $derived<AgentChatSettings["mode"] | null>(mode);
  let selectedVisibility = $derived<AgentChatSettings["visibility"] | null>(
    visibility,
  );
  let titleDraft = $derived(threadTitle);
  let permissionMode = $state<AgentPermissionMode | null>("custom");
  let allowBuild = $state(false);
  let allowReview = $state(false);
  let allowGit = $state(false);
  let deleteOpen = $state(false);
  let history = $state<string[]>([]);
  let historyIndex = $state(-1);

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || streaming || !owned) return;
    history = [trimmed, ...history.slice(0, 49)];
    historyIndex = -1;
    input = "";
    await onSendMessage(trimmed, filePolicy ?? "deny", workingSettings());
  }

  function workingSettings(): AgentChatSettings {
    return {
      title:
        titleDraft.trim() && titleDraft !== "New chat" ? titleDraft : undefined,
      model: selectedModel || undefined,
      mode: selectedMode ?? "edit",
      visibility: selectedVisibility ?? "private",
      permissionMode: permissionMode ?? "read-only",
      allowBuild,
      allowReview,
      allowGit,
    };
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
                disabled={!workspace.activeAgentThreadId || !owned || streaming}
                onclick={() => onUpdateSettings?.(workingSettings())}
              >
                Save settings
              </Button>

              {#if workspace.activeAgentThreadId && owned && !streaming}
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
                <div class="whitespace-pre-wrap">
                  {#each msg.content.split(/(https:\/\/doi\.org\/[^\s<>\])]+)/gi) as part, index (index)}{#if /^https:\/\/doi\.org\//i.test(part)}<a
                        class="underline"
                        href={part}
                        target="_blank"
                        rel="noreferrer">{part}</a
                      >{:else}{part}{/if}{/each}
                </div>
                {#each msg.tools ?? [] as tool (tool.id)}
                  <details>
                    <summary
                      >{tool.name.replaceAll("_", " ")} · {tool.result ===
                      undefined
                        ? "Running"
                        : "Finished"}</summary
                    >
                    {#if tool.result}<pre
                        class="break-all whitespace-pre-wrap">{tool.result}</pre>{/if}
                  </details>
                {/each}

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
                          {:else if owned && workspace.canWrite && !streaming}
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
                        <details>
                          <summary>Proposed file content</summary>
                          <pre
                            class="break-all whitespace-pre-wrap">{prop.content}</pre>
                        </details>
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
        maxlength={12000}
        disabled={!owned}
        required
        rows={3}
        aria-label="Message"
        placeholder="Ask the agent to edit LaTeX, explain an error, or check citations…"
        class={styles.composerInput}
        onkeydown={handleComposerKeyDown}
      />
      {#if owned && permissionMode === "custom" && (workspace.canWrite || workspace.canReview)}
        <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {#if workspace.canWrite}
            <label class="flex items-center gap-1.5">
              <input
                type="checkbox"
                bind:checked={allowBuild}
                disabled={streaming}
              />
              Run builds
            </label>
            <label class="flex items-center gap-1.5">
              <input
                type="checkbox"
                bind:checked={allowGit}
                disabled={streaming}
              />
              Allow Git actions
            </label>
          {/if}
          {#if workspace.canReview}
            <label class="flex items-center gap-1.5">
              <input
                type="checkbox"
                bind:checked={allowReview}
                disabled={streaming}
              />
              Post review findings
            </label>
          {/if}
        </div>
      {/if}
      <div class={styles.composerFooter}>
        <div class={styles.composerMeta}>
          <Select.Root
            bind:value={selectedModel}
            disabled={streaming ||
              !owned ||
              catalog.loading ||
              !catalog.current?.length}
          >
            <Select.Trigger
              size="sm"
              aria-label="Agent model"
              class={styles.modelSelect}
            >
              <Select.Value
                placeholder={catalog.loading
                  ? "Loading models…"
                  : catalog.current?.length
                    ? "Default model"
                    : "No models available"}
              />
            </Select.Trigger>
            <Select.Content>
              {#each catalog.current ?? [] as model (model.value)}
                <Select.Item value={model.value} label={model.label}
                  >{model.label}</Select.Item
                >
              {/each}
            </Select.Content>
          </Select.Root>
          {#if owned && (workspace.canWrite || workspace.canReview)}
            <Select.Root bind:value={permissionMode} disabled={streaming}>
              <Select.Trigger
                size="sm"
                aria-label="Agent access"
                class={styles.modelSelect}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="read-only" label="Read only"
                  >Read only</Select.Item
                >
                <Select.Item value="custom" label="Custom access"
                  >Custom access</Select.Item
                >
                <Select.Item value="full" label="Full access"
                  >Full access</Select.Item
                >
              </Select.Content>
            </Select.Root>
          {/if}
          {#if workspace.canWrite && owned && selectedMode === "edit" && permissionMode === "custom"}
            <Select.Root bind:value={filePolicy} disabled={streaming}>
              <Select.Trigger
                size="sm"
                aria-label="Agent file permissions"
                class={styles.modelSelect}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="deny" label="Read only"
                  >Read only</Select.Item
                >
                <Select.Item value="ask" label="Approve file edits"
                  >Approve file edits</Select.Item
                >
                <Select.Item value="allow" label="Allow file edits"
                  >Allow file edits</Select.Item
                >
              </Select.Content>
            </Select.Root>
          {/if}
        </div>
        {#if streaming}
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!owned}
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
