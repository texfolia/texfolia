import { IconLock, IconUsers } from "@tabler/icons-react";
import { fetchServerSentEvents, useChat } from "@tanstack/ai-react";
import { Button } from "@texfolia/ui/components/button";
import { InputGroupAddon } from "@texfolia/ui/components/input-group";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@texfolia/ui/components/message-scroller";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import * as v from "valibot";

import { lazyPanel } from "#/components/project/lazy-panel";
import {
  failureMessage,
  readAssistantResponse,
  responseError,
} from "#/lib/ai/assistant-client";
import {
  cancelProjectAssistantRun,
  changeProjectAssistantThread,
  refreshAssistantUsage,
} from "#/lib/ai/assistant.functions";
import type { AssistantEditor, RevertOutcome } from "#/lib/ai/editor";
import type { AssistantChange } from "#/lib/ai/revert";
import {
  type AiConfiguration,
  aiConfigurationSchema,
  modelNotAllowedMessage,
} from "#/lib/ai/schema";
import {
  sendLatestMessage,
  type ThreadMode,
  type ThreadVisibility,
} from "#/lib/ai/threads";

import { AssistantMessage, messageChanges } from "./assistant-message";
import { useAssistantThread } from "./assistant-thread";
import { AssistantUsage } from "./assistant-usage";
import { isFileChange } from "./change-card";
import type { PromptHandle } from "./prompt-form";
import { PromptInput } from "./prompt-input";
import { Suggestion } from "./suggestion";

const PromptForm = lazyPanel(
  "The message box",
  async () => {
    const { PromptForm } = await import("./prompt-form");
    return PromptForm;
  },
  <PromptInput disabled>
    <div className="min-h-24 p-3" />
    <InputGroupAddon align="block-end" className="justify-between">
      <span className="h-7" />
      <span className="h-7" />
    </InputGroupAddon>
  </PromptInput>,
);

const maxMessageLength = 32 * 1024;

export function AssistantChat({
  projectId,
  editor,
  config,
  onConfiguration,
  refresh,
}: {
  projectId: string;
  editor: AssistantEditor;
  config: AiConfiguration;
  onConfiguration: (config: AiConfiguration) => void;
  refresh: () => void;
}) {
  const { thread, initialMessages, onBusy, onRefresh } = useAssistantThread();
  const [input, setInput] = useState("");
  const inputRef = useRef<PromptHandle>(null);
  const focusEnd = useCallback(() => {
    // After the new text is in the field.
    requestAnimationFrame(() => inputRef.current?.focusEnd());
  }, []);
  // The editor's own requests, such as Fix with AI, wait here to be sent.
  const { prompt } = editor;
  const requested = useSyncExternalStore(prompt.subscribe, prompt.get);
  useEffect(() => {
    if (requested === null) return;
    prompt.set(null);
    setInput((current) =>
      (current.trim()
        ? `${current.trimEnd()}\n\n${requested}`
        : requested
      ).slice(0, maxMessageLength),
    );
    focusEnd();
  }, [requested, prompt, focusEnd]);
  const [rollback, setRollback] = useState<{
    messageId: string;
    outcomes?: RevertOutcome[];
  }>();
  const threadId = thread.id;
  const defaultModel = config.defaultModel ?? config.models[0]?.id ?? "";
  const [model, setModel] = useState(thread.model ?? "");
  const [visibility, setVisibility] = useState<ThreadVisibility>(
    thread.visibility ?? "private",
  );
  const [mode, setMode] = useState<ThreadMode>(thread.mode ?? "edit");
  const [reconnecting, setReconnecting] = useState(Boolean(thread.activeRun));
  const [actionError, setActionError] = useState("");
  const connection = useMemo(
    () =>
      fetchServerSentEvents(`/api/ai/${projectId}`, {
        fetchClient: sendLatestMessage,
      }),
    [projectId],
  );
  const { messages, sendMessage, isLoading, error, stop, reload } = useChat({
    connection,
    threadId,
    initialMessages,
    onResponse: async (response) => {
      if (!response || response.ok) return;
      const message = responseError(
        await response
          .clone()
          .json()
          .catch(() => null),
        "",
      );
      if (message) throw new Error(message);
    },
  });
  const active = isLoading || reconnecting;
  useEffect(() => {
    if (!thread.activeRun || isLoading) {
      setReconnecting(false);
      return;
    }
    const abort = new AbortController();
    setReconnecting(true);
    void (async () => {
      try {
        const response = await fetch(
          `/api/ai/${projectId}?threadId=${encodeURIComponent(threadId)}`,
          { signal: abort.signal },
        );
        if (!response.ok || response.status === 204 || !response.body) return;
        const reader = response.body.getReader();
        while (!abort.signal.aborted) {
          const { done } = await reader.read();
          if (done) break;
        }
      } catch {
        // Ignore aborts when switching threads or unmounting.
      } finally {
        if (!abort.signal.aborted) {
          setReconnecting(false);
          refresh();
          onRefresh();
        }
      }
    })();
    return () => abort.abort();
  }, [thread.activeRun, isLoading, projectId, threadId, refresh, onRefresh]);
  const wasLoading = useRef(false);
  useEffect(() => {
    onBusy(active);
    // The sidebar loaded both before showing this chat; a reply changes them.
    if (wasLoading.current && !active) {
      refresh();
      onRefresh();
    }
    wasLoading.current = active;
  }, [active, onBusy, refresh, onRefresh]);
  useEffect(() => {
    if (!config.pendingRequests || isLoading) return;
    const abort = new AbortController();
    const reconcile = async () => {
      try {
        const response = await refreshAssistantUsage({
          data: { projectId },
          signal: abort.signal,
        });
        if (response.ok && !abort.signal.aborted)
          onConfiguration(
            v.parse(aiConfigurationSchema, await response.json()),
          );
      } catch {
        // The scheduled reconciler also owns retries when the browser is offline.
      }
    };
    const timer = setTimeout(() => void reconcile(), 10_000);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [config, isLoading, projectId, onConfiguration]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  // One backward pass so every message knows whether a later message changed
  // a file, without scanning the tail of the conversation per message.
  const hasFileChangesAfter = useMemo(() => {
    const result = Array.from<boolean>({ length: messages.length });
    let seen = false;
    for (let i = messages.length - 1; i >= 0; i--) {
      result[i] = seen;
      if (!seen) {
        for (const change of messageChanges(messages[i]!.parts).values()) {
          if (isFileChange(change)) {
            seen = true;
            break;
          }
        }
      }
    }
    return result;
  }, [messages]);
  const undoFrom = useCallback(
    async (messageId: string) => {
      const current = messagesRef.current;
      const messageIndex = current.findIndex((m) => m.id === messageId);
      if (messageIndex === -1) return;
      const changes: AssistantChange[] = current
        .slice(messageIndex + 1)
        .flatMap(({ parts }) => [...messageChanges(parts).values()])
        .reverse();
      setRollback({ messageId });
      const outcomes = await editor.revert(changes);
      setRollback({ messageId, outcomes });
    },
    [editor],
  );
  const handleUndo = useCallback(
    (messageId: string) => {
      void undoFrom(messageId);
    },
    [undoFrom],
  );
  const handleRetry = useCallback(() => {
    void reload();
  }, [reload]);
  const undoing = !!rollback && !rollback.outcomes;
  const selected = config.models.find((m) => m.id === (model || defaultModel));
  // A saved model that can't be used here is explained, never swapped.
  const unusableModel =
    !selected && (model || defaultModel) && config.models.length > 0
      ? config.organization
        ? modelNotAllowedMessage(
            model || defaultModel,
            config.organization.name,
          )
        : "This model is no longer available. Choose another model."
      : null;
  const remaining =
    config.monthlyCapDollars - config.spentDollars - config.reservedDollars;
  function chooseModel(value: string) {
    setActionError("");
    void changeProjectAssistantThread({
      data: {
        projectId,
        action: { kind: "model", id: threadId, model: value || null },
      },
    })
      .then((response) =>
        readAssistantResponse(response, "Could not change model."),
      )
      .then(() => {
        setModel(value);
        onRefresh();
      })
      .catch((failure: unknown) =>
        setActionError(failureMessage(failure, "Could not change model.")),
      );
  }
  function chooseVisibility(target: ThreadVisibility) {
    setActionError("");
    void changeProjectAssistantThread({
      data: {
        projectId,
        action: { kind: "visibility", id: threadId, visibility: target },
      },
    })
      .then((response) =>
        readAssistantResponse(response, "Could not change chat visibility."),
      )
      .then(() => {
        setVisibility(target);
        onRefresh();
      })
      .catch((failure: unknown) =>
        setActionError(
          failureMessage(failure, "Could not change chat visibility."),
        ),
      );
  }
  function chooseMode(target: ThreadMode) {
    setActionError("");
    void changeProjectAssistantThread({
      data: {
        projectId,
        action: { kind: "mode", id: threadId, mode: target },
      },
    })
      .then((response) =>
        readAssistantResponse(response, "Could not change chat mode."),
      )
      .then(() => {
        setMode(target);
        onRefresh();
      })
      .catch((failure: unknown) =>
        setActionError(failureMessage(failure, "Could not change chat mode.")),
      );
  }
  function handleStop() {
    stop();
    void cancelProjectAssistantRun({ data: { projectId, threadId } })
      .then(() => {
        setReconnecting(false);
        refresh();
        onRefresh();
      })
      .catch((failure: unknown) =>
        setActionError(failureMessage(failure, "Could not stop run.")),
      );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AssistantUsage
        projectId={projectId}
        config={config}
        selected={selected}
        onConfiguration={onConfiguration}
      />
      <div
        aria-label="Chat controls"
        className="flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-1.5 text-xs"
      >
        <div
          role="group"
          aria-label="Agent mode"
          className="flex items-center gap-1"
        >
          {(["edit", "research", "review"] as const).map((option) => (
            <Button
              key={option}
              type="button"
              variant={mode === option ? "secondary" : "ghost"}
              size="xs"
              disabled={active || (option === "edit" && !editor.canWrite)}
              aria-pressed={mode === option}
              onClick={() => chooseMode(option)}
            >
              {option === "edit"
                ? "Edit"
                : option === "research"
                  ? "Research"
                  : "Review"}
            </Button>
          ))}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={active}
          aria-pressed={visibility === "shared"}
          onClick={() =>
            chooseVisibility(visibility === "shared" ? "private" : "shared")
          }
        >
          {visibility === "shared" ? (
            <>
              <IconUsers className="size-3.5" />
              Shared
            </>
          ) : (
            <>
              <IconLock className="size-3.5" />
              Private
            </>
          )}
        </Button>
      </div>
      <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor">
        <MessageScroller>
          <MessageScrollerViewport
            aria-label="Conversation"
            role="log"
            aria-live="polite"
            aria-relevant="additions"
          >
            <MessageScrollerContent className="gap-6 p-3 text-sm">
              {messages.length === 0 && (
                <MessageScrollerItem>
                  <Welcome
                    onSuggestion={(suggestion) => {
                      setInput(suggestion);
                      focusEnd();
                    }}
                  />
                </MessageScrollerItem>
              )}
              {messages.map((message, messageIndex) => (
                <MessageScrollerItem
                  key={message.id}
                  messageId={message.id}
                  scrollAnchor={message.role === "user"}
                >
                  <AssistantMessage
                    message={message}
                    last={messageIndex === messages.length - 1}
                    running={
                      isLoading &&
                      message.role === "assistant" &&
                      messageIndex === messages.length - 1
                    }
                    disabled={isLoading || undoing}
                    editor={editor}
                    rollback={
                      rollback?.messageId === message.id ? rollback : undefined
                    }
                    onUndo={
                      message.role === "user" &&
                      editor.canWrite &&
                      hasFileChangesAfter[messageIndex]
                        ? handleUndo
                        : undefined
                    }
                    onRetry={
                      isLoading || remaining <= 0 ? undefined : handleRetry
                    }
                    onError={setActionError}
                  />
                </MessageScrollerItem>
              ))}
              {active && (
                <MessageScrollerItem>
                  <p
                    role="status"
                    className="shimmer motion-reduce:shimmer-none text-muted-foreground text-xs"
                  >
                    Assistant is working…
                  </p>
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <div className="flex shrink-0 flex-col gap-2 border-t p-3">
        {actionError && (
          <p role="alert" className="text-destructive text-xs">
            {actionError}
          </p>
        )}
        {error && (
          <p role="alert" className="text-destructive text-xs wrap-anywhere">
            {error.message}
          </p>
        )}
        {config.disabledReason ? (
          <p role="status" className="text-xs">
            {config.disabledReason}
          </p>
        ) : (
          !config.models.length && (
            <p role="status" className="text-xs">
              No models with tool support are available. Try again later.
            </p>
          )
        )}
        {config.enabled && unusableModel && (
          <p role="status" className="text-xs">
            {unusableModel}
          </p>
        )}
        {visibility === "private" &&
          config.organization?.privateChatTitlesVisible && (
            <p className="text-muted-foreground text-xs">
              {config.organization.name} owners and admins can see this chat's
              title on their usage page.
            </p>
          )}
        {remaining <= 0 && (
          <p role="status" className="text-xs">
            Monthly cap reached or reserved. Adjust your cap above, or wait for
            usage to settle.
          </p>
        )}
        <PromptForm
          value={input}
          files={editor.files}
          inputRef={inputRef}
          maxLength={maxMessageLength}
          model={{
            models: config.models,
            value: model,
            defaultModel,
            onChange: chooseModel,
          }}
          busy={active}
          disabled={!selected || remaining <= 0 || !config.enabled}
          onValueChange={setInput}
          onSend={(content) => {
            setInput("");
            void sendMessage(content, { body: model ? { model } : {} });
          }}
          onStop={handleStop}
        />
        <p className="text-muted-foreground text-xs">
          Usage billed to your plan
        </p>
      </div>
    </div>
  );
}

function Welcome({
  onSuggestion,
}: {
  onSuggestion: (suggestion: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3 py-4">
      <p className="font-medium">Work on your LaTeX project</p>
      <p className="text-muted-foreground leading-relaxed">
        Ask the agent to find a source, review a section, or explain a LaTeX
        error. With edit access, it can save changes and compile the project.
      </p>
      <p className="text-muted-foreground text-xs">
        Edits appear immediately for everyone. Chats are saved privately for you
        in this project.
      </p>
      <div className="flex flex-col gap-2">
        {[
          "Explain the structure of this project",
          "Help me fix the LaTeX errors",
        ].map((suggestion) => (
          <Suggestion key={suggestion} onClick={() => onSuggestion(suggestion)}>
            {suggestion}
          </Suggestion>
        ))}
      </div>
    </div>
  );
}
