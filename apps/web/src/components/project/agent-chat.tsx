import {
  ChatClient,
  fetchServerSentEvents,
  type UIMessage,
} from "@tanstack/ai-client";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsiblePanel,
} from "@ui-sdk/solid/collapsible";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createSignal, For, onSettled, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { SelectField } from "~/components/ui/select-field";
import { readAgentHistory, type ThreadAction } from "~/data/projects/agent";
import { responseError } from "~/lib/ai/agent-client";
import type { AiConfiguration } from "~/lib/ai/schema";
import {
  sendLatestMessage,
  threadModeSchema,
  threadVisibilitySchema,
  type AgentThread,
  type StoredMessage,
} from "~/lib/ai/threads";
import { renderMarkdown } from "~/lib/markdown";

import markdownStyles from "~/components/ui/markdown.module.css";

type Message = UIMessage;

export default function AgentChat(props: {
  projectId: string;
  ownerId: string;
  canWrite: boolean;
  history: { thread: AgentThread; messages: StoredMessage[] };
  config: AiConfiguration;
  onChange: (...actions: ThreadAction[]) => Promise<void>;
  onRefresh: () => void;
  beforeSend: () => Promise<void>;
}) {
  const [messages, setMessages] = createSignal<Message[]>(
    props.history.messages,
  );
  const [pending, setPending] = createSignal(false);
  const [active, setActive] = createSignal(
    Boolean(props.history.thread.activeRun),
  );
  const [error, setError] = createSignal("");
  const [remove, setRemove] = createSignal(false);
  let client: ChatClient | undefined;
  const id = props.history.thread.id;
  const endpoint = `/api/ai/${props.projectId}`;
  const runUrl = `${endpoint}?${new URLSearchParams({ threadId: id })}`;

  onSettled(() => {
    const next = new ChatClient({
      connection: fetchServerSentEvents(endpoint, {
        fetchClient: sendLatestMessage,
      }),
      threadId: id,
      initialMessages: props.history.messages,
      onMessagesChange: (items) => setMessages([...items]),
      onLoadingChange: setActive,
      onError: (failure) => setError(failure.message),
      onFinish: props.onRefresh,
      async onResponse(response) {
        if (!response || response.ok) return;
        const message = responseError(
          await response
            .clone()
            .json()
            .catch(() => null),
          "AI request failed.",
        );
        throw new Error(message);
      },
    });
    client = next;
    const controller = new AbortController();
    if (props.history.thread.activeRun) {
      void (async () => {
        try {
          const response = await fetch(runUrl, { signal: controller.signal });
          if (response.ok && response.body) {
            const reader = response.body.getReader();
            try {
              while (!(await reader.read()).done)
                controller.signal.throwIfAborted();
            } finally {
              reader.releaseLock();
            }
          }
          if (controller.signal.aborted) return;
          const history = await readAgentHistory(props.projectId, id);
          if (!controller.signal.aborted)
            next.setMessagesManually(history.messages);
        } catch (cause) {
          if (!controller.signal.aborted)
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not reconnect to the reply.",
            );
        } finally {
          if (!controller.signal.aborted) {
            setActive(false);
            props.onRefresh();
          }
        }
      })();
    }
    return () => {
      controller.abort();
      client = undefined;
      next.dispose();
    };
  });

  async function send(form: HTMLFormElement) {
    const message = String(new FormData(form).get("message") ?? "").trim();
    if (!message || !client || pending() || active() || !props.config.enabled)
      return;
    setPending(true);
    setError("");
    try {
      if (props.history.thread.mode === "edit") await props.beforeSend();
      const thread = props.history.thread;
      const model =
        thread.model ?? props.config.defaultModel ?? props.config.models[0]?.id;
      form.reset();
      await client.sendMessage(message, model ? { model } : undefined);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not send the message.",
      );
    } finally {
      setPending(false);
    }
  }

  async function stop() {
    if (!active()) return;
    try {
      const response = await fetch(runUrl, { method: "DELETE" });
      if (!response.ok)
        throw new Error(
          responseError(
            await response.json().catch(() => null),
            "Could not stop the reply.",
          ),
        );
      client?.stop();
      setActive(false);
      props.onRefresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not stop the reply.",
      );
    }
  }

  function changeSettings(form: FormData) {
    const thread = props.history.thread;
    const model = String(form.get("model") ?? "");
    const mode = threadModeSchema.options.find(
      (value) => value === form.get("mode"),
    );
    const visibility = threadVisibilitySchema.options.find(
      (value) => value === form.get("visibility"),
    );
    const title = String(form.get("title") ?? "").trim();
    const actions: ThreadAction[] = [];
    if (title && title !== thread.title)
      actions.push({ kind: "rename", id, title });
    if (mode && mode !== thread.mode) actions.push({ kind: "mode", id, mode });
    if (visibility && visibility !== thread.visibility)
      actions.push({ kind: "visibility", id, visibility });
    if (model && (model === "default" ? null : model) !== thread.model)
      actions.push({
        kind: "model",
        id,
        model: model === "default" ? null : model,
      });
    if (actions.length) return props.onChange(...actions);
  }

  return (
    <div class="grid gap-3">
      <h3 class="text-lg font-semibold">{props.history.thread.title}</h3>
      <Collapsible class="border-border rounded border p-3">
        <CollapsibleTrigger>Chat settings</CollapsibleTrigger>
        <CollapsiblePanel keepMounted>
          <form
            class="mt-3 grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void changeSettings(new FormData(event.currentTarget));
            }}
          >
            <Field class="grid gap-1">
              <FieldLabel>Chat title</FieldLabel>
              <Input
                name="title"
                defaultValue={props.history.thread.title}
                required
                maxlength={200}
              />
            </Field>
            <SelectField
              name="mode"
              label="Mode"
              initial={props.history.thread.mode}
              choices={threadModeSchema.options
                .filter((value) => value !== "edit" || props.canWrite)
                .map((value) => ({ value, label: value }))}
            />
            <SelectField
              name="visibility"
              label="Visibility"
              initial={props.history.thread.visibility}
              choices={[
                { value: "private", label: "Private" },
                { value: "shared", label: "Shared with project" },
              ]}
              disabled={
                !props.canWrite &&
                props.history.thread.ownerId !== props.ownerId
              }
            />
            <SelectField
              name="model"
              label="Model"
              initial={props.history.thread.model ?? "default"}
              choices={[
                { value: "default", label: "Default model" },
                ...props.config.models.map((model) => ({
                  value: model.id,
                  label: model.name,
                })),
              ]}
            />
            <Button
              variant="outline"
              class="justify-self-start"
              type="submit"
              disabled={active() || pending()}
            >
              Save chat settings
            </Button>
          </form>
          <Show
            when={
              props.canWrite || props.history.thread.ownerId === props.ownerId
            }
          >
            <Show
              when={remove()}
              fallback={
                <Button
                  variant="outline"
                  class="mt-3"
                  disabled={active()}
                  onClick={() => setRemove(true)}
                >
                  Delete chat
                </Button>
              }
            >
              <div class="mt-3 grid gap-2">
                <p>Delete this chat and its messages?</p>
                <div class="flex gap-2">
                  <Button variant="outline" onClick={() => setRemove(false)}>
                    Cancel
                  </Button>
                  <Button
                    disabled={active()}
                    onClick={() => props.onChange({ kind: "delete", id })}
                  >
                    Confirm deletion
                  </Button>
                </div>
              </div>
            </Show>
          </Show>
        </CollapsiblePanel>
      </Collapsible>
      <ol
        class="grid max-h-[40vh] gap-3 overflow-auto"
        aria-label="Chat messages"
      >
        <For
          each={messages()}
          fallback={<li>Send a message to start the chat.</li>}
        >
          {(message) => (
            <li class="border-divider grid gap-2 rounded border px-3 py-2 text-sm">
              <p class="font-semibold">
                {message.role === "user" ? "You" : "Agent"}
              </p>
              <For each={message.parts}>
                {(part) => {
                  switch (part.type) {
                    case "text":
                      return (
                        <div
                          class={[
                            "agent-markdown break-words",
                            markdownStyles.markdown,
                          ]}
                          innerHTML={renderMarkdown(part.content)}
                        />
                      );
                    case "thinking":
                      return (
                        <Show
                          when={
                            !("redacted" in part && part.redacted) &&
                            part.content
                          }
                        >
                          <Collapsible>
                            <CollapsibleTrigger>Reasoning</CollapsibleTrigger>
                            <CollapsiblePanel keepMounted>
                              <p class="whitespace-pre-wrap">{part.content}</p>
                            </CollapsiblePanel>
                          </Collapsible>
                        </Show>
                      );
                    case "tool-call":
                      return (
                        <Collapsible>
                          <CollapsibleTrigger>
                            {part.name} · {part.state}
                          </CollapsibleTrigger>
                          <CollapsiblePanel keepMounted>
                            <pre class="overflow-auto text-xs">
                              {part.arguments}
                            </pre>
                          </CollapsiblePanel>
                        </Collapsible>
                      );
                    case "tool-result":
                      return (
                        <Collapsible>
                          <CollapsibleTrigger>
                            Tool result · {part.state}
                          </CollapsibleTrigger>
                          <CollapsiblePanel keepMounted>
                            <pre class="overflow-auto text-xs">
                              {part.content}
                            </pre>
                          </CollapsiblePanel>
                        </Collapsible>
                      );
                    default:
                      return null;
                  }
                }}
              </For>
            </li>
          )}
        </For>
      </ol>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <form
        class="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send(event.currentTarget);
        }}
      >
        <Field class="grid gap-1">
          <FieldLabel>Message</FieldLabel>
          <Textarea name="message" maxlength={32768} required />
        </Field>
        <div class="flex gap-2">
          <Button
            type="submit"
            disabled={!props.config.enabled || active() || pending()}
          >
            Send message
          </Button>
          <Show when={active()}>
            <Button variant="outline" onClick={stop}>
              Stop reply
            </Button>
          </Show>
        </div>
      </form>
    </div>
  );
}
