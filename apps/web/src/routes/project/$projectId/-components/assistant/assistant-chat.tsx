import { fetchServerSentEvents, useChat } from "@tanstack/ai-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import * as v from "valibot";

import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "#/components/ui/message-scroller";
import { Suggestion } from "#/components/ui/suggestion";
import {
  failureMessage,
  readAssistantResponse,
  responseError,
} from "#/lib/ai/assistant-client";
import { useAssistantThread } from "#/lib/ai/assistant-thread";
import {
  changeProjectAssistantThread,
  refreshAssistantUsage,
} from "#/lib/ai/assistant.functions";
import type { AssistantEditor, RevertOutcome } from "#/lib/ai/editor";
import type { AssistantChange } from "#/lib/ai/revert";
import { type AiConfiguration, aiConfigurationSchema } from "#/lib/ai/schema";
import { sendLatestMessage } from "#/lib/ai/threads";

import { AssistantMessage, messageChanges } from "./assistant-message";
import { AssistantUsage } from "./assistant-usage";
import { isFileChange } from "./change-card";
import { PromptForm } from "./prompt-form";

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
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const focusEnd = useCallback(() => {
    // After the new text is in the field.
    requestAnimationFrame(() => {
      const element = inputRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
      element.scrollTop = element.scrollHeight;
    });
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
  const defaultModel =
    config.models.find((m) => m.id === config.defaultModel)?.id ??
    config.models[0]?.id ??
    "";
  const [model, setModel] = useState(thread.model ?? "");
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
  const wasLoading = useRef(false);
  useEffect(() => {
    onBusy(isLoading);
    // The sidebar loaded both before showing this chat; a reply changes them.
    if (wasLoading.current && !isLoading) {
      refresh();
      onRefresh();
    }
    wasLoading.current = isLoading;
  }, [isLoading, onBusy, refresh, onRefresh]);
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
  /** The changes made after a message, latest first. */
  function changesAfter(messageIndex: number): AssistantChange[] {
    return messages
      .slice(messageIndex + 1)
      .flatMap(({ parts }) => [...messageChanges(parts).values()])
      .reverse();
  }
  async function undoFrom(messageId: string, messageIndex: number) {
    setRollback({ messageId });
    const outcomes = await editor.revert(changesAfter(messageIndex));
    setRollback({ messageId, outcomes });
  }
  const undoing = !!rollback && !rollback.outcomes;
  const selected = config.models.find((m) => m.id === (model || defaultModel));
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
      .catch((failure) =>
        setActionError(failureMessage(failure, "Could not change model.")),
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
                      changesAfter(messageIndex).some(isFileChange)
                        ? () => void undoFrom(message.id, messageIndex)
                        : undefined
                    }
                    onRetry={
                      isLoading || remaining <= 0
                        ? undefined
                        : () => void reload()
                    }
                    onError={setActionError}
                  />
                </MessageScrollerItem>
              ))}
              {isLoading && (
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
      <div className="shrink-0 space-y-2 border-t p-3">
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
        {!config.models.length && (
          <p role="status" className="text-xs">
            No models with tool support are available. Try again later.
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
          busy={isLoading}
          disabled={!selected || remaining <= 0}
          onValueChange={setInput}
          onSend={(content) => {
            setInput("");
            void sendMessage(content, { body: model ? { model } : {} });
          }}
          onStop={stop}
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
    <div className="space-y-3 py-4">
      <p className="font-medium">Work on your LaTeX project</p>
      <p className="text-muted-foreground leading-relaxed">
        Ask for a revision, fix a LaTeX error, or check a build. The assistant
        can read files, save edits, and compile your project.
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
