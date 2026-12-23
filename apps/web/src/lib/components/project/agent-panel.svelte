<script lang="ts">
  import { ArrowUp, Plus, Sparkles, Square, Trash2 } from "@lucide/svelte";
  import { createChat, fetchServerSentEvents } from "@tanstack/ai-svelte";
  import { Textarea as UiTextarea } from "@ui-sdk/svelte/textarea";
  import { untrack } from "svelte";

  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Collapsible from "#lib/components/ui/collapsible/index.ts";
  import * as Empty from "#lib/components/ui/empty/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as ScrollArea from "#lib/components/ui/scroll-area/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import {
    type AgentAccess,
    agentAccessModes,
    agentPermissions,
    type AgentRequest,
  } from "#lib/projects/agent-settings.ts";
  import {
    agentModels,
    agentPreferences,
    agentThreads,
    changeAgentThread,
  } from "#lib/projects/agent.remote.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";
  import { remoteErrorMessage } from "#lib/remote-error.ts";
  import { updateSettings } from "#lib/settings/settings.remote.ts";

  import AgentApproval from "./agent-approval.svelte";

  import styles from "./agent-panel.module.css";

  let {
    workspace,
    threadId,
  }: { workspace: ProjectWorkspaceState; threadId: string } = $props();

  const { projectId } = untrack(() => workspace);
  const initialThreadId = untrack(() => threadId);
  const target = { projectId, threadId: initialThreadId };

  let refusal = $state("");

  /** Keeps the reason for a refused run. The chat client reports only its status. */
  async function fetchRun(input: RequestInfo | URL, init?: RequestInit) {
    const response = await fetch(input, init);
    const body = response.ok
      ? null
      : await response
          .clone()
          .json<App.Error>()
          .catch(() => null);
    refusal = body?.message ?? "";
    return response;
  }

  const threads = agentThreads(projectId);
  const catalog = agentModels();
  const preferences = agentPreferences();
  let error = $state("");

  const chat = createChat({
    threadId: initialThreadId,
    connection: fetchServerSentEvents(`/api/ai/${projectId}`, {
      // Bun's global types add `preconnect` to `typeof fetch`.
      fetchClient: fetchRun as typeof fetch,
      cancelUrl: `/api/ai/${projectId}/cancel`,
    }),
    persistence: true,
    onFinish: () => {
      void threads.refresh().catch(() => {});
    },
  });

  const thread = $derived(
    threads.current?.find(({ id }) => id === initialThreadId),
  );
  const owned = $derived(thread?.owned ?? true);
  const streaming = $derived(chat.isLoading);
  const messages = $derived(
    chat.messages.filter(({ role }) => role !== "system"),
  );
  const approvals = $derived(
    chat.interrupts.filter((item) => item.kind === "server-tool-approval"),
  );
  const paused = $derived(chat.hasPendingInterrupts);

  let selectedModel = $derived(thread?.model ?? null);
  let input = $state("");
  let selectedMode = $derived<NonNullable<AgentRequest["mode"]> | null>(
    thread?.mode ?? "edit",
  );
  let selectedVisibility = $derived<NonNullable<
    AgentRequest["visibility"]
  > | null>(thread?.visibility ?? "private");
  let titleDraft = $derived(thread?.title ?? "New chat");
  const ready = $derived(
    owned &&
      !streaming &&
      !paused &&
      !chat.isHydrating &&
      Boolean(preferences.current),
  );
  let deleteOpen = $state(false);
  let history = $state<string[]>([]);
  let historyIndex = $state(-1);

  const problem = $derived(
    error ||
      refusal ||
      chat.error?.message ||
      chat.interruptErrors[0]?.message ||
      (preferences.error || threads.error
        ? "Could not load the agent settings."
        : ""),
  );

  function resultOf(
    message: (typeof messages)[number],
    toolCallId: string,
  ): string | undefined {
    const part = message.parts.find(
      (item) => item.type === "tool-result" && item.toolCallId === toolCallId,
    );
    if (part?.type !== "tool-result") return;
    return typeof part.content === "string"
      ? part.content
      : JSON.stringify(part.content);
  }

  function callStatus(toolCallId: string, result: string | undefined) {
    if (result !== undefined) return "Finished";
    if (approvals.some((item) => item.toolCallId === toolCallId))
      return "Waiting for approval";
    return streaming ? "Running" : "Stopped";
  }

  async function run(work: () => Promise<unknown>) {
    error = "";
    try {
      await work();
    } catch (cause) {
      error = remoteErrorMessage(cause, "Agent update failed.");
    }
  }

  function stop() {
    const waiting = approvals[0]?.interruptedRunId;
    chat.stop();
    // The chat client only cancels a run that it is following.
    if (!waiting) return;
    return run(async () => {
      const response = await fetch(`/api/ai/${projectId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId: waiting, threadId: initialThreadId }),
      });
      if (!response.ok) throw new Error("Could not stop the agent.");
    });
  }

  function changeAccess(access: AgentAccess) {
    return run(async () => {
      await updateSettings({ ai: { access } });
      await preferences.refresh();
    });
  }

  function chatSettings() {
    return {
      title:
        titleDraft.trim() && titleDraft !== "New chat" ? titleDraft : undefined,
      mode: selectedMode ?? ("edit" as const),
      visibility: selectedVisibility ?? ("private" as const),
    };
  }

  function saveSettings() {
    return run(() =>
      changeAgentThread({
        ...target,
        action: "settings",
        ...chatSettings(),
      }),
    );
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || !ready) return;
    history = [trimmed, ...history.slice(0, 49)];
    historyIndex = -1;
    input = "";
    error = "";
    await chat.sendMessage(trimmed, {
      body: {
        ...chatSettings(),
        model: selectedModel || undefined,
        permissions: agentPermissions(preferences.current!),
        activePath: workspace.activeFileNode?.path,
      } satisfies AgentRequest,
    });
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
    <h3 class={styles.headerTitle}>{thread?.title ?? "New chat"}</h3>
    <div class={styles.headerActions}>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onclick={() => workspace.selectAgentThread()}
      >
        <Plus aria-hidden="true" />
        <span>New chat</span>
      </Button>
    </div>
  </header>

  {#if problem}
    <div class={styles.alertWrap}>
      <Alert.Root variant="error">
        <Alert.Description>
          {problem}
        </Alert.Description>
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
                maxlength={100}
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
                disabled={!thread || !owned || streaming}
                onclick={saveSettings}
              >
                Save settings
              </Button>

              {#if thread && owned && !streaming}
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
          {#if chat.isHydrating}
            <li class={styles.messageMeta} role="status">Loading chat…</li>
          {:else if messages.length === 0}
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
                {#each msg.parts as part, index (index)}
                  {#if part.type === "thinking"}
                    <div class={styles.reasoningBox}>
                      <Collapsible.Root>
                        <Collapsible.Trigger>Reasoning</Collapsible.Trigger>
                        <Collapsible.Panel>
                          <div class={styles.reasoningBody}>{part.content}</div>
                        </Collapsible.Panel>
                      </Collapsible.Root>
                    </div>
                  {:else if part.type === "text"}
                    <div class="whitespace-pre-wrap">
                      {#each part.content.split(/(https:\/\/doi\.org\/[^\s<>\])]+)/gi) as text, index (index)}{#if /^https:\/\/doi\.org\//i.test(text)}<a
                            class="underline"
                            href={text}
                            target="_blank"
                            rel="noreferrer">{text}</a
                          >{:else}{text}{/if}{/each}
                    </div>
                  {:else if part.type === "tool-call"}
                    {const result = $derived(resultOf(msg, part.id))}
                    <details>
                      <summary>
                        {part.name.replaceAll("_", " ")} · {callStatus(
                          part.id,
                          result,
                        )}
                      </summary>
                      {#if result}<pre
                          class="break-all whitespace-pre-wrap">{result}</pre>{/if}
                    </details>
                  {/if}
                {/each}
              </div>
            </li>
          {/each}
        </ol>
      </ScrollArea.Content>
    </ScrollArea.Viewport>
    <ScrollArea.Scrollbar orientation="vertical" />
  </ScrollArea.Root>

  {#if approvals.length}
    <div class={styles.approvals} aria-label="Approvals" role="group">
      {#each approvals as approval (approval.id)}
        <AgentApproval
          {workspace}
          toolName={approval.toolName}
          input={approval.originalArgs}
          disabled={!owned || chat.resuming || !approval.canResolve}
          onDecide={(approved) => approval.resolveInterrupt(approved)}
        />
      {/each}
      {#if chat.interruptErrors.length}
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={chat.resuming}
          onclick={() => chat.retryInterrupts()}
        >
          Try again
        </Button>
      {/if}
    </div>
  {/if}

  <form class={styles.composerWrap} onsubmit={handleSubmit}>
    <div class={styles.composer}>
      <UiTextarea
        bind:value={input}
        disabled={!owned}
        required
        rows={3}
        aria-label="Message"
        placeholder="Ask the agent to edit LaTeX, explain an error, or check citations…"
        class={styles.composerInput}
        onkeydown={handleComposerKeyDown}
      />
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
            <Select.Root
              value={preferences.current?.access ?? null}
              disabled={streaming || !preferences.current}
              onValueChange={(access) => {
                if (access) void changeAccess(access as AgentAccess);
              }}
            >
              <Select.Trigger
                size="sm"
                aria-label="Agent access"
                class={styles.modelSelect}
              >
                <Select.Value placeholder="Agent access" />
              </Select.Trigger>
              <Select.Content>
                {#each Object.entries(agentAccessModes) as [value, label] (value)}
                  <Select.Item {value} {label}>{label}</Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          {/if}
        </div>
        {#if streaming || paused}
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!owned}
            onclick={stop}
          >
            <Square aria-hidden="true" fill="currentColor" />
            <span>Stop</span>
          </Button>
        {:else}
          <Button
            type="submit"
            size="icon-sm"
            aria-label="Send message"
            disabled={!ready || !input.trim()}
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
          await run(async () => {
            await changeAgentThread({ ...target, action: "delete" });
            workspace.selectAgentThread();
          });
        }}
      >
        Delete chat
      </Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
