import {
  fetchServerSentEvents,
  type UIMessage,
  useChat,
} from "@tanstack/ai-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Textarea } from "@ui-sdk/react/textarea";
import { ArrowUp, Plus, Sparkles, Square, Trash2 } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  memo,
  type ReactNode,
  useState,
} from "react";

import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Collapsible from "#lib/components/ui/collapsible.tsx";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Empty from "#lib/components/ui/empty.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { OptionSelect, optionsOf } from "#lib/components/ui/option-select.tsx";
import * as ScrollArea from "#lib/components/ui/scroll-area.tsx";
import * as Select from "#lib/components/ui/select.tsx";
import {
  agentAccessModes,
  agentPermissions,
  type AgentRequest,
} from "#lib/projects/agent-settings.ts";
import {
  agentModelsQuery,
  agentThreadsQuery,
  changeAgentThread,
} from "#lib/projects/agent.functions.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";
import { activeFileId } from "#lib/projects/workspace-state.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import {
  useSettings,
  useSettingsChange,
} from "#lib/settings/viewer.functions.ts";

import { AgentApproval } from "./agent-approval.tsx";

import styles from "./agent-panel.module.css";

const modes = { edit: "Edit", review: "Review", research: "Research" };
const visibilities = { private: "Private", shared: "Shared with project" };

interface ChatSettings {
  title: string;
  mode: keyof typeof modes;
  visibility: keyof typeof visibilities;
}

const newChat: ChatSettings = {
  title: "New chat",
  mode: "edit",
  visibility: "private",
};

export function AgentPanel({ threadId }: { threadId: string }) {
  const workspace = useWorkspace();
  const { projectId } = workspace;
  const queryClient = useQueryClient();
  const { ai } = useSettings();
  const threadsQuery = agentThreadsQuery(projectId);
  const threads = useQuery(threadsQuery);
  const thread = threads.data?.find(({ id }) => id === threadId);
  const owned = thread?.owned ?? true;

  // What was chosen here wins over what the server knows about the chat.
  const [chosen, setChosen] = useState<Partial<ChatSettings>>({});
  const [chosenModel, setChosenModel] = useState<string | null>(null);
  const settings = { ...newChat, ...thread, ...chosen };
  const model = chosenModel ?? thread?.model ?? null;
  const runSettings = {
    title: settings.title === newChat.title ? undefined : settings.title.trim(),
    mode: settings.mode,
    visibility: settings.visibility,
  };

  const [refusal, setRefusal] = useState("");
  const [connection] = useState(() =>
    fetchServerSentEvents(`/api/ai/${projectId}`, {
      // The chat client reports only the status of a refused run.
      // Bun's global types add `preconnect` to `typeof fetch`.
      fetchClient: (async (...request: Parameters<typeof fetch>) => {
        const response = await fetch(...request);
        setRefusal(response.ok ? "" : await refusalOf(response.clone()));
        return response;
      }) as typeof fetch,
      cancelUrl: `/api/ai/${projectId}/cancel`,
    }),
  );
  const chat = useChat({
    threadId,
    connection,
    persistence: true,
    onFinish: () => void queryClient.invalidateQueries(threadsQuery),
  });
  const approvals = chat.interrupts.filter(
    (item) => item.kind === "server-tool-approval",
  );
  const waitingFor = approvals.map(({ toolCallId }) => toolCallId).join(" ");
  const isBusy = chat.isLoading || chat.hasPendingInterrupts;

  const change = useMutation({
    mutationFn: (work: () => Promise<unknown>) => work(),
  });
  const problem =
    (change.isError &&
      requestErrorMessage(change.error, "Agent update failed.")) ||
    refusal ||
    chat.error?.message ||
    chat.interruptErrors[0]?.message ||
    (threads.isError && "Could not load your chats.");

  function send(message: string) {
    change.reset();
    void chat.sendMessage(message, {
      body: {
        ...runSettings,
        model: model ?? undefined,
        permissions: agentPermissions(ai),
        activePath: workspace.node(activeFileId(workspace.state) ?? "")?.path,
      } satisfies AgentRequest,
    });
  }

  function stop() {
    const waiting = approvals[0]?.interruptedRunId;
    chat.stop();
    // The chat client only cancels a run that it is following.
    if (waiting) change.mutate(() => cancelRun(projectId, threadId, waiting));
  }

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <h3 className={styles.headerTitle}>{thread?.title ?? newChat.title}</h3>
        <div className={styles.headerActions}>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => workspace.selectAgentThread()}
          >
            <Plus aria-hidden="true" />
            <span>New chat</span>
          </Button>
        </div>
      </header>

      {problem && (
        <div className={styles.alertWrap}>
          <Alert.Notice variant="error">{problem}</Alert.Notice>
        </div>
      )}

      <ChatSettingsForm
        settings={settings}
        canSave={Boolean(thread) && owned && !chat.isLoading}
        onChange={(changes) => setChosen({ ...chosen, ...changes })}
        onSave={() =>
          change.mutate(async () => {
            await changeAgentThread({
              data: { projectId, threadId, action: "settings", ...runSettings },
            });
            await queryClient.invalidateQueries(threadsQuery);
          })
        }
        onDelete={() =>
          change.mutate(async () => {
            await changeAgentThread({
              data: { projectId, threadId, action: "delete" },
            });
            await queryClient.invalidateQueries(threadsQuery);
            workspace.selectAgentThread();
          })
        }
      />

      <ScrollArea.Root className={styles.messagesScroll}>
        <ScrollArea.Viewport>
          <ScrollArea.Content>
            <ol aria-label="Chat messages" className={styles.messages}>
              {chat.isHydrating ? (
                <li className={styles.messageMeta} role="status">
                  Loading chat…
                </li>
              ) : (
                chat.messages.length === 0 && <EmptyChat />
              )}
              {chat.messages
                .filter(({ role }) => role !== "system")
                .map((message, index, { length }) => (
                  <ChatMessage
                    key={message.id}
                    message={message}
                    isRunning={chat.isLoading && index === length - 1}
                    waitingFor={waitingFor}
                  />
                ))}
            </ol>
          </ScrollArea.Content>
        </ScrollArea.Viewport>
        <ScrollArea.Scrollbar orientation="vertical" />
      </ScrollArea.Root>

      {approvals.length > 0 && (
        <div className={styles.approvals} aria-label="Approvals" role="group">
          {approvals.map((approval) => (
            <AgentApproval
              key={approval.id}
              toolName={approval.toolName}
              input={approval.originalArgs}
              disabled={!owned || chat.resuming || !approval.canResolve}
              onDecide={(approved) => approval.resolveInterrupt(approved)}
            />
          ))}
          {chat.interruptErrors.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={chat.resuming}
              onClick={() => chat.retryInterrupts()}
            >
              Try again
            </Button>
          )}
        </div>
      )}

      <Composer
        disabled={!owned}
        canSend={owned && !isBusy && !chat.isHydrating}
        onSend={send}
        onStop={isBusy ? stop : undefined}
      >
        <ModelSelect
          value={model}
          onValueChange={setChosenModel}
          disabled={chat.isLoading || !owned}
        />
        {owned && <AccessSelect disabled={chat.isLoading} />}
      </Composer>
    </div>
  );
}

async function refusalOf(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  return body instanceof Object &&
    "message" in body &&
    typeof body.message === "string"
    ? body.message
    : "";
}

async function cancelRun(projectId: string, threadId: string, runId: string) {
  const response = await fetch(`/api/ai/${projectId}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runId, threadId }),
  });
  if (!response.ok) throw new Error("Could not stop the agent.");
}

function ChatSettingsForm({
  settings,
  canSave,
  onChange,
  onSave,
  onDelete,
}: {
  settings: ChatSettings;
  /** Whether the chat exists on the server and can change now. */
  canSave: boolean;
  onChange: (changes: Partial<ChatSettings>) => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const [isDeleting, setIsDeleting] = useState(false);
  return (
    <div className={styles.settingsWrap}>
      <div className={styles.settingsCard}>
        <Collapsible.Root>
          <Collapsible.Trigger>Chat settings</Collapsible.Trigger>
          <Collapsible.Panel>
            <div className={styles.settingsForm}>
              <Field.Root>
                <Field.Label>Chat title</Field.Label>
                <Input
                  size="sm"
                  maxLength={100}
                  value={settings.title}
                  onValueChange={(title) => onChange({ title })}
                  placeholder="Chat title"
                />
              </Field.Root>
              <div className={styles.settingsGrid}>
                <Field.Root>
                  <Field.Label>Mode</Field.Label>
                  <OptionSelect
                    size="sm"
                    aria-label="Mode"
                    options={optionsOf(modes)}
                    value={settings.mode}
                    onValueChange={(mode) => onChange({ mode })}
                  />
                </Field.Root>
                <Field.Root>
                  <Field.Label>Visibility</Field.Label>
                  <OptionSelect
                    size="sm"
                    aria-label="Visibility"
                    options={optionsOf(visibilities)}
                    value={settings.visibility}
                    onValueChange={(visibility) => onChange({ visibility })}
                  />
                </Field.Root>
              </div>
              <div className={styles.settingsFooter}>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={!canSave}
                  onClick={onSave}
                >
                  Save settings
                </Button>
                {canSave && (
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive-outline"
                    onClick={() => setIsDeleting(true)}
                  >
                    <Trash2 aria-hidden="true" />
                    <span>Delete chat</span>
                  </Button>
                )}
              </div>
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
      </div>
      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title="Delete this chat?"
        description="This removes the conversation history from this project."
        action="Delete chat"
        onConfirm={onDelete}
      />
    </div>
  );
}

function EmptyChat() {
  return (
    <li className={styles.emptyWrap}>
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
  );
}

/** Memoized, so that a streaming reply does not render the messages before it. */
const ChatMessage = memo(function ChatMessage({
  message: { role, parts },
  isRunning,
  waitingFor,
}: {
  message: UIMessage;
  isRunning: boolean;
  /** The tool calls that wait for approval, as one string so that it is stable. */
  waitingFor: string;
}) {
  return (
    <li className={styles.message} data-role={role}>
      <div className={styles.messageMeta}>
        <span>{role === "user" ? "You" : "Agent"}</span>
      </div>
      <div className={styles.bubble}>
        {parts.map((part, index) => {
          if (part.type === "thinking")
            return (
              <div key={index} className={styles.reasoningBox}>
                <Collapsible.Root>
                  <Collapsible.Trigger>Reasoning</Collapsible.Trigger>
                  <Collapsible.Panel>
                    <div className={styles.reasoningBody}>{part.content}</div>
                  </Collapsible.Panel>
                </Collapsible.Root>
              </div>
            );
          if (part.type === "text")
            return (
              <div key={index} className="whitespace-pre-wrap">
                <LinkedText text={part.content} />
              </div>
            );
          if (part.type !== "tool-call") return null;
          const result = resultOf(parts, part.id);
          const status =
            result !== undefined
              ? "Finished"
              : waitingFor.includes(part.id)
                ? "Waiting for approval"
                : isRunning
                  ? "Running"
                  : "Stopped";
          return (
            <details key={part.id}>
              <summary>
                {part.name.replaceAll("_", " ")} · {status}
              </summary>
              {result && (
                <pre className="break-all whitespace-pre-wrap">{result}</pre>
              )}
            </details>
          );
        })}
      </div>
    </li>
  );
});

function resultOf(parts: UIMessage["parts"], toolCallId: string) {
  for (const part of parts)
    if (part.type === "tool-result" && part.toolCallId === toolCallId)
      return typeof part.content === "string"
        ? part.content
        : JSON.stringify(part.content);
}

const doi = /(https:\/\/doi\.org\/[^\s<>\])]+)/gi;

/** Links the sources that a reply cites. */
function LinkedText({ text }: { text: string }) {
  // A split with a capturing group puts each match at an odd index.
  return text.split(doi).map((part, index) =>
    index % 2 ? (
      <a
        key={index}
        className="underline"
        href={part}
        target="_blank"
        rel="noreferrer"
      >
        {part}
      </a>
    ) : (
      part
    ),
  );
}

function ModelSelect({
  value,
  onValueChange,
  disabled,
}: {
  value: string | null;
  onValueChange: (model: string) => void;
  disabled: boolean;
}) {
  const { data: models = [], isPending } = useQuery(agentModelsQuery);
  return (
    <Select.Root
      items={models}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
      disabled={disabled || models.length === 0}
    >
      <Select.Trigger
        size="sm"
        aria-label="Agent model"
        className={styles.modelSelect}
      >
        <Select.Value
          placeholder={
            isPending
              ? "Loading models…"
              : models.length
                ? "Default model"
                : "No models available"
          }
        />
      </Select.Trigger>
      <Select.Content>
        {models.map(({ value, label }) => (
          <Select.Item key={value} value={value} label={label}>
            {label}
          </Select.Item>
        ))}
      </Select.Content>
    </Select.Root>
  );
}

function AccessSelect({ disabled }: { disabled: boolean }) {
  const canChange = useProject((project) => project.canReview);
  const { ai } = useSettings();
  const change = useSettingsChange();
  if (!canChange) return null;
  return (
    <OptionSelect
      size="sm"
      aria-label="Agent access"
      className={styles.modelSelect}
      options={optionsOf(agentAccessModes)}
      value={ai.access}
      onValueChange={(access) => change.mutate({ ai: { access } })}
      disabled={disabled || change.isPending}
    />
  );
}

const maxHistory = 50;

/** Keeps what is being typed to itself, so that typing renders no messages. */
function Composer({
  disabled,
  canSend,
  onSend,
  onStop,
  children,
}: {
  disabled: boolean;
  canSend: boolean;
  onSend: (message: string) => void;
  /** Stops the run in progress, if there is one. */
  onStop?: () => void;
  children: ReactNode;
}) {
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  // The arrow keys move through earlier messages until one of them is edited.
  const canRecall = input === (history[historyIndex] ?? "");

  function submit(event: FormEvent) {
    event.preventDefault();
    const message = input.trim();
    if (!message || !canSend) return;
    setHistory([message, ...history].slice(0, maxHistory));
    setHistoryIndex(-1);
    setInput("");
    onSend(message);
  }

  function recall(event: KeyboardEvent, index: number) {
    event.preventDefault();
    setHistoryIndex(index);
    setInput(history[index] ?? "");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    } else if (event.key === "ArrowUp" && canRecall && history.length > 0)
      recall(event, Math.min(historyIndex + 1, history.length - 1));
    else if (event.key === "ArrowDown" && canRecall && historyIndex >= 0)
      recall(event, historyIndex - 1);
  }

  return (
    <form className={styles.composerWrap} onSubmit={submit}>
      <div className={styles.composer}>
        <Textarea
          value={input}
          onValueChange={setInput}
          disabled={disabled}
          required
          rows={3}
          aria-label="Message"
          placeholder="Ask the agent to edit LaTeX, explain an error, or check citations…"
          className={styles.composerInput}
          onKeyDown={onKeyDown}
        />
        <div className={styles.composerFooter}>
          <div className={styles.composerMeta}>{children}</div>
          {onStop ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={onStop}
            >
              <Square aria-hidden="true" fill="currentColor" />
              <span>Stop</span>
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              aria-label="Send message"
              disabled={!canSend || !input.trim()}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
