import {
  ArrowUp02Icon,
  Cancel01Icon,
  PlusSignIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  StopIcon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";
import {
  fetchServerSentEvents,
  type UIMessage,
  useChat,
} from "@tanstack/ai-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createScrollAreaController,
  ScrollAreaContent,
} from "@ui-sdk/react/scroll-area";
import {
  type FormEvent,
  Fragment,
  type KeyboardEvent,
  memo,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import { Loading } from "#components/loading.tsx";
import { Notice } from "#components/message.tsx";
import { OptionSelect, optionsOf } from "#components/option-select.tsx";
import { Button } from "#components/ui/button.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Icon } from "#components/ui/icon.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "#components/ui/input-group.tsx";
import { Input } from "#components/ui/input.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#components/ui/popover.tsx";
import { ScrollArea } from "#components/ui/scroll-area.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select.tsx";
import { FileIcon } from "#components/ui/tree.tsx";
import {
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  type TriggerMenuDataItem,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuList,
  TriggerMenuStatus,
} from "#components/ui/trigger-menu.tsx";
import { changeIdOf, changesByReply } from "#lib/projects/agent-changes.ts";
import {
  contextLabel,
  mention,
  messageWithContext,
  skillNames,
} from "#lib/projects/agent-context.ts";
import {
  agentAccessModes,
  agentPermissions,
  type AgentRequest,
} from "#lib/projects/agent-settings.ts";
import {
  agentChangesQuery,
  agentModelsQuery,
  agentThreadsQuery,
  changeAgentThread,
  revertAgentChanges,
} from "#lib/projects/agent.functions.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { activeFileId } from "#lib/projects/workspace-state.ts";
import type { ProjectWorkspace } from "#lib/projects/workspace.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import {
  useSettings,
  useSettingsChange,
} from "#lib/settings/viewer.functions.ts";

import { AgentApproval } from "./agent-approval.tsx";
import { AgentMarkdown } from "./agent-markdown.tsx";
import { AgentStep } from "./agent-step.tsx";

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

type AgentChange = { id: string; path: string; reverted: boolean };

export function AgentPanel({ threadId }: { threadId: string }) {
  const workspace = useWorkspace();
  const { projectId } = workspace;
  const queryClient = useQueryClient();
  const { ai } = useSettings();
  const threadsQuery = agentThreadsQuery(projectId);
  const threads = useQuery(threadsQuery);
  const thread = threads.data?.find(({ id }) => id === threadId);
  const owned = thread?.owned ?? true;
  const canWrite = useProject((project) => project.canWrite);
  const changesQuery = agentChangesQuery(projectId, threadId);
  const { data: changes } = useQuery(changesQuery);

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

  const [scroller] = useState(createScrollAreaController);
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
    onFinish: () => {
      void queryClient.invalidateQueries(threadsQuery);
      void queryClient.invalidateQueries(changesQuery);
    },
  });
  const approvals = chat.interrupts.filter(
    (item) => item.kind === "server-tool-approval",
  );
  const waitingFor = approvals.map(({ toolCallId }) => toolCallId).join(" ");
  const isBusy = chat.isLoading || chat.hasPendingInterrupts;

  const change = useMutation({
    mutationFn: (work: () => Promise<unknown>) => work(),
  });
  const { mutate } = change;
  const revert = useCallback(
    (changeIds: string[]) =>
      mutate(async () => {
        try {
          await revertAgentChanges({
            data: { projectId, threadId, changeIds },
          });
        } finally {
          const { queryKey } = agentChangesQuery(projectId, threadId);
          await queryClient.invalidateQueries({ queryKey });
          await workspace.refresh();
        }
      }),
    [mutate, queryClient, workspace, projectId, threadId],
  );
  const canRevert = canWrite && !isBusy && !change.isPending;
  const { messages } = chat;
  const replies = useMemo(
    () => (canRevert ? changesByReply(messages) : new Map<string, string[]>()),
    [canRevert, messages],
  );
  const problem =
    (change.isError &&
      requestErrorMessage(change.error, "Agent update failed.")) ||
    refusal ||
    chat.error?.message ||
    chat.interruptErrors[0]?.message ||
    (threads.isError && "Could not load your chats.");

  function send(message: string) {
    change.reset();
    scroller.scrollToEnd();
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
    <div className="bg-background flex h-full min-h-0 flex-col">
      <ScrollArea className="min-h-0 flex-1" controller={scroller} stickToEnd>
        <ScrollAreaContent>
          <ol aria-label="Chat messages" className="flex flex-col gap-3 p-3">
            {chat.isHydrating && (
              <li>
                <Loading className="px-1 py-0" />
              </li>
            )}
            {messages.filter(isShown).map((message, index, { length }) => (
              <Fragment key={message.id}>
                <ChatMessage
                  message={message}
                  isRunning={chat.isLoading && index === length - 1}
                  waitingFor={waitingFor}
                  changes={changes}
                  onRevert={canRevert ? revert : undefined}
                />
                <RevertReply
                  changeIds={replies.get(message.id)}
                  changes={changes}
                  onRevert={revert}
                />
              </Fragment>
            ))}
            {chat.isLoading && isBetweenSteps(messages.at(-1)) && (
              <li
                className="text-muted-foreground px-1 text-xs/relaxed"
                role="status"
              >
                Working…
              </li>
            )}
          </ol>
        </ScrollAreaContent>
      </ScrollArea>

      {approvals.length > 0 && (
        <div
          className="flex max-h-3/5 shrink-0 flex-col gap-2 overflow-y-auto overscroll-none border-t px-3 py-2.5"
          aria-label="Approvals"
          role="group"
        >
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

      {/* The messages give way to it, and keep their end in view. */}
      {problem && (
        <div className="shrink-0 px-3 py-2">
          <Notice variant="error">{problem}</Notice>
        </div>
      )}

      <Composer
        disabled={!owned}
        canSend={owned && !isBusy && !chat.isHydrating}
        onSend={send}
        onStop={isBusy ? stop : undefined}
      >
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="New chat"
          title="New chat"
          onClick={() => workspace.selectAgentThread()}
        >
          <Icon icon={PlusSignIcon} />
        </Button>
        <ChatSettingsForm
          settings={settings}
          canSave={Boolean(thread) && owned && !chat.isLoading}
          accessDisabled={!owned || chat.isLoading}
          onChange={(changes) => setChosen({ ...chosen, ...changes })}
          onSave={() =>
            change.mutate(async () => {
              await changeAgentThread({
                data: {
                  projectId,
                  threadId,
                  action: "settings",
                  ...runSettings,
                },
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
        <ModelSelect
          value={model}
          onValueChange={setChosenModel}
          disabled={chat.isLoading || !owned}
        />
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
  accessDisabled,
}: {
  settings: ChatSettings;
  accessDisabled: boolean;
  /** Whether the chat exists on the server and can change now. */
  canSave: boolean;
  onChange: (changes: Partial<ChatSettings>) => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const [isDeleting, setIsDeleting] = useState(false);
  return (
    <>
      <Popover>
        <PopoverTrigger
          aria-label="Chat settings"
          title="Chat settings"
          render={<Button variant="ghost" size="icon-xs" />}
        >
          <Icon icon={SlidersHorizontalIcon} />
        </PopoverTrigger>
        <PopoverContent
          aria-label="Chat settings"
          align="start"
          side="top"
          className="flex w-72 flex-col gap-4"
        >
          <Field>
            <FieldLabel>Title</FieldLabel>
            <Input
              maxLength={100}
              value={settings.title}
              onValueChange={(title) => onChange({ title })}
            />
          </Field>
          <Field>
            <FieldLabel>Mode</FieldLabel>
            <OptionSelect
              aria-label="Mode"
              className="w-full"
              options={optionsOf(modes)}
              value={settings.mode}
              onValueChange={(mode) => onChange({ mode })}
            />
          </Field>
          <Field>
            <FieldLabel>Visibility</FieldLabel>
            <OptionSelect
              aria-label="Visibility"
              className="w-full"
              options={optionsOf(visibilities)}
              value={settings.visibility}
              onValueChange={(visibility) => onChange({ visibility })}
            />
          </Field>
          <AccessField disabled={accessDisabled} />
          <div className="flex justify-between gap-2">
            <Button
              variant="destructive-outline"
              disabled={!canSave}
              onClick={() => setIsDeleting(true)}
            >
              Delete
            </Button>
            <Button disabled={!canSave} onClick={onSave}>
              Save
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title="Delete this chat?"
        description="This removes the conversation history from this project."
        action="Delete chat"
        onConfirm={onDelete}
      />
    </>
  );
}

/** Memoized, so that a streaming reply does not render the messages before it. */
const ChatMessage = memo(function ChatMessage({
  message: { role, parts },
  isRunning,
  waitingFor,
  changes,
  onRevert,
}: {
  message: UIMessage;
  isRunning: boolean;
  /** The tool calls that wait for approval, as one string so that it is stable. */
  waitingFor: string;
  changes: AgentChange[] | undefined;
  /** Takes changes back, when that is possible now. */
  onRevert?: (changeIds: string[]) => void;
}) {
  return (
    <li
      className="group/message flex flex-col data-[role=user]:items-end"
      data-role={role}
    >
      <span className="sr-only">{role === "user" ? "You" : "Agent"}</span>
      <div className="group-data-[role=user]/message:bg-primary group-data-[role=user]/message:text-primary-foreground max-w-full text-xs/relaxed wrap-break-word whitespace-pre-wrap group-data-[role=assistant]/message:px-1 group-data-[role=user]/message:max-w-[90%] group-data-[role=user]/message:rounded-lg group-data-[role=user]/message:px-3 group-data-[role=user]/message:py-2">
        {parts.map((part, index) => {
          if (part.type === "thinking")
            return (
              <AgentStep key={index} label="Reasoning">
                {part.content}
              </AgentStep>
            );
          if (part.type === "text")
            return role === "user" ? (
              <div key={index}>{part.content}</div>
            ) : (
              <AgentMarkdown key={index} text={part.content} />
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
          const changeId = changeIdOf(result);
          const made = changes?.find(({ id }) => id === changeId);
          return (
            <Fragment key={part.id}>
              <AgentStep
                label={`${part.name.replaceAll("_", " ")} · ${status}`}
              >
                {result}
              </AgentStep>
              {made && (
                <div className="flex min-h-6 items-center gap-2 text-xs">
                  <span className="min-w-0 font-mono wrap-anywhere">
                    {made.path}
                  </span>
                  {made.reverted ? (
                    <span className="text-muted-foreground">Reverted</span>
                  ) : (
                    onRevert && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={`Revert this change to ${made.path}`}
                        data-agent-confirm=""
                        onClick={() => onRevert([made.id])}
                      >
                        <Icon icon={Undo02Icon} />
                        <span>Revert</span>
                      </Button>
                    )
                  )}
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
    </li>
  );
});

/** Takes back everything that one reply changed, when it changed several things. */
function RevertReply({
  changeIds = [],
  changes = [],
  onRevert,
}: {
  changeIds?: string[];
  changes?: AgentChange[];
  onRevert: (changeIds: string[]) => void;
}) {
  const standing = changes.flatMap(({ id, reverted }) =>
    !reverted && changeIds.includes(id) ? [id] : [],
  );
  if (standing.length < 2) return null;
  return (
    <li>
      <Button
        type="button"
        size="xs"
        variant="outline"
        data-agent-confirm=""
        onClick={() => onRevert(standing)}
      >
        <Icon icon={Undo02Icon} />
        <span>Revert all {standing.length} changes</span>
      </Button>
    </li>
  );
}

/** An answer has no parts yet when it starts, and never gets any when it fails. */
function isShown({ role, parts }: UIMessage) {
  return (
    role !== "system" &&
    parts.some(
      (part) =>
        part.type === "tool-call" ||
        ((part.type === "text" || part.type === "thinking") && part.content),
    )
  );
}

/** Whether nothing in the chat shows that the agent is at work. */
function isBetweenSteps(last: UIMessage | undefined) {
  if (last?.role !== "assistant" || !isShown(last)) return true;
  return last.parts.at(-1)?.type === "tool-result";
}

function resultOf(parts: UIMessage["parts"], toolCallId: string) {
  for (const part of parts)
    if (part.type === "tool-result" && part.toolCallId === toolCallId)
      return typeof part.content === "string"
        ? part.content
        : JSON.stringify(part.content);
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
    <Select
      items={models}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
      disabled={disabled || models.length === 0}
    >
      <SelectTrigger
        size="xs"
        aria-label="Agent model"
        className="text-muted-foreground hover:bg-accent hover:text-foreground dark:hover:bg-accent w-fit min-w-0 border-transparent bg-transparent shadow-none before:hidden dark:bg-transparent"
      >
        <SelectValue
          placeholder={
            isPending || models.length ? "Default model" : "No models"
          }
        />
      </SelectTrigger>
      <SelectContent>
        {models.map(({ value, label }) => (
          <SelectItem key={value} value={value} label={label}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AccessField({ disabled }: { disabled: boolean }) {
  const canChange = useProject((project) => project.canReview);
  const { ai } = useSettings();
  const change = useSettingsChange();
  if (!canChange) return null;
  return (
    <Field>
      <FieldLabel>Access</FieldLabel>
      <OptionSelect
        aria-label="Agent access"
        className="w-full"
        options={optionsOf(agentAccessModes)}
        value={ai.access}
        onValueChange={(access) => change.mutate({ ai: { access } })}
        disabled={disabled || change.isPending}
      />
    </Field>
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
  const workspace = useWorkspace();
  const context = useWorkspaceState(({ agentContext }) => agentContext);
  const field = useRef<HTMLTextAreaElement>(null);
  const hasMessage =
    Boolean(input.trim()) || context.some(({ problem }) => problem);
  // The arrow keys move through earlier messages until one of them is edited.
  const canRecall = input === (history[historyIndex] ?? "");

  function submit(event: FormEvent) {
    event.preventDefault();
    const message = input.trim();
    if (!hasMessage || !canSend) return;
    if (message) setHistory([message, ...history].slice(0, maxHistory));
    setHistoryIndex(-1);
    setInput("");
    workspace.update({ agentContext: [] });
    onSend(messageWithContext(message, context));
  }

  useEffect(() => {
    if (context.length) field.current?.focus();
  }, [context]);

  function recall(event: KeyboardEvent, index: number) {
    event.preventDefault();
    setHistoryIndex(index);
    setInput(history[index] ?? "");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // The list of mentions has taken the key.
    if (event.defaultPrevented) return;
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    } else if (event.key === "ArrowUp" && canRecall && history.length > 0)
      recall(event, Math.min(historyIndex + 1, history.length - 1));
    else if (event.key === "ArrowDown" && canRecall && historyIndex >= 0)
      recall(event, historyIndex - 1);
  }

  return (
    <form className="shrink-0 p-2" onSubmit={submit}>
      <InputGroup>
        {context.length > 0 && (
          <InputGroupAddon align="block-start">
            <ul
              aria-label="About"
              className="flex max-h-24 flex-wrap gap-1 overflow-y-auto overscroll-none"
            >
              {context.map((item) => {
                const label = contextLabel(item);
                return (
                  <li
                    key={`${label} ${item.problem?.message}`}
                    className="bg-muted flex max-w-full items-center gap-0.5 rounded-sm ps-1.5 text-xs"
                    title={item.problem?.message ?? item.text.slice(0, 500)}
                  >
                    <span className="min-w-0 truncate">
                      {label}
                      {item.problem && ` · ${item.problem.message}`}
                    </span>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Remove ${label}`}
                      onClick={() =>
                        workspace.update({
                          agentContext: context.filter(
                            (other) => other !== item,
                          ),
                        })
                      }
                    >
                      <Icon icon={Cancel01Icon} />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </InputGroupAddon>
        )}
        <Mentions>
          <InputGroupTextarea
            ref={field}
            value={input}
            onValueChange={setInput}
            disabled={disabled}
            rows={3}
            aria-label="Message"
            placeholder="Ask anything"
            className="max-h-48"
            onKeyDown={onKeyDown}
          />
        </Mentions>
        <InputGroupAddon align="block-end">
          <div className="flex min-w-0 flex-1 items-center">{children}</div>
          {onStop ? (
            <Button
              type="button"
              size="icon-xs"
              variant="outline"
              aria-label="Stop"
              disabled={disabled}
              onClick={onStop}
            >
              <Icon icon={StopIcon} fill="currentColor" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-xs"
              aria-label="Send message"
              disabled={!canSend || !hasMessage}
            >
              <Icon icon={ArrowUp02Icon} />
            </Button>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

/** Suggests the project's files after @ and its skills after / in a field. */
function Mentions({ children }: { children: ReactElement }) {
  const files = useProject(mentionedFiles);
  const triggers = useMemo(() => {
    const skills = skillNames(files);
    const definitions: TriggerDefinition[] = [
      {
        char: "@",
        // A path can hold anything but the space that ends it.
        pattern: /[^\s@]/u,
        items: files.map(suggestion),
        maxVisible: 20,
        insert: ({ value }) => `${mention(value)} `,
      },
    ];
    if (skills.length)
      definitions.push({
        char: "/",
        items: skills.map(suggestion),
        maxVisible: 20,
        insert: ({ value }) => `/${value} `,
      });
    return definitions;
  }, [files]);

  return (
    <TriggerMenu triggers={triggers}>
      <TriggerMenuInput render={children} />
      <TriggerMenuStatus />
      <TriggerMenuContent side="top" align="start">
        <TriggerMenuList>
          {({ items, trigger }) =>
            (items as TriggerMenuDataItem[]).map(({ value }) => (
              <TriggerMenuItem key={value} value={value} label={value}>
                <TriggerMenuItemIcon>
                  {trigger === "/" ? (
                    <Icon icon={SparklesIcon} />
                  ) : (
                    <FileIcon name={value} />
                  )}
                </TriggerMenuItemIcon>
                {value}
              </TriggerMenuItem>
            ))
          }
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  );
}

const suggestion = (value: string) => ({ value, label: value });

const mentionedFiles = ({ nodes }: ProjectWorkspace) =>
  nodes.flatMap(({ kind, path }) => (kind === "folder" ? [] : [path]));
