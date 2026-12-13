import { Button } from "@ui-sdk/solid/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createSignal, For, lazy, Loading, Show } from "solid-js";

import type { AiConfiguration } from "#/lib/ai/schema";
import {
  threadPageSize,
  type AssistantThread,
  type StoredMessage,
} from "#/lib/ai/threads";
import {
  changeAssistantPreferences,
  changeAssistantThread,
  readAssistantConfiguration,
  readAssistantHistory,
  readAssistantThreads,
  reconcileAssistantUsage,
  type ThreadAction,
} from "#/lib/projects/assistant";

const Chat = lazy(() => import("#/components/editor/assistant-chat"));

export function AssistantDialog(props: {
  projectId: string;
  userId: string;
  canWrite: boolean;
  beforeSend: () => Promise<void>;
}) {
  const [open, setOpen] = createSignal(false);
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [config, setConfig] = createSignal<AiConfiguration>();
  const [threads, setThreads] = createSignal<AssistantThread[]>([]);
  const [limit, setLimit] = createSignal(threadPageSize);
  const [more, setMore] = createSignal(false);
  const [history, setHistory] = createSignal<{
    thread: AssistantThread;
    messages: StoredMessage[];
  }>();

  async function run(action: () => Promise<void>) {
    if (pending()) return;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The assistant is unavailable.",
      );
    } finally {
      setPending(false);
    }
  }

  async function refresh(nextLimit = limit()) {
    const list = await readAssistantThreads(props.projectId, nextLimit);
    setThreads(list.threads);
    setMore(list.more);
    setLimit(nextLimit);
  }

  async function load() {
    const [settings] = await Promise.all([
      readAssistantConfiguration(props.projectId),
      refresh(),
    ]);
    setConfig(settings);
    const current = history()?.thread.id;
    const first =
      threads().find((thread) => thread.id === current) ?? threads()[0];
    setHistory(
      first ? await readAssistantHistory(props.projectId, first.id) : undefined,
    );
  }

  async function manage(...actions: ThreadAction[]) {
    await run(async () => {
      let updated:
        | Awaited<ReturnType<typeof changeAssistantThread>>
        | undefined;
      try {
        for (const action of actions)
          updated = await changeAssistantThread(props.projectId, action);
      } finally {
        if (updated !== undefined) setHistory(updated ?? undefined);
        await refresh();
      }
    });
  }

  function afterReply() {
    void run(async () => {
      const [settings] = await Promise.all([
        readAssistantConfiguration(props.projectId),
        refresh(),
      ]);
      setConfig(settings);
    });
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void run(load);
      }}
    >
      <DialogTrigger class="secondary">Assistant</DialogTrigger>
      <DialogContent class="share-dialog border-control max-h-[85vh] overflow-auto rounded-xl border bg-white p-5 shadow-xl">
        <DialogTitle class="text-xl font-semibold">
          Project assistant
        </DialogTitle>
        <Show when={error()}>
          <p class="mt-3" role="alert">
            {error()}
          </p>
          <Button
            class="secondary mt-2"
            disabled={pending()}
            onClick={() => run(load)}
          >
            Reload assistant
          </Button>
        </Show>
        <Show when={config()}>
          {(settings) => (
            <div class="mt-4 grid gap-4">
              <Show when={!settings().enabled}>
                <p>
                  {settings().disabledReason ??
                    "The assistant is unavailable for this project."}
                </p>
              </Show>
              <details class="border-border rounded border p-3">
                <summary>Usage and budget</summary>
                <p class="mt-2 text-sm">
                  ${settings().spentDollars.toFixed(2)} charged · $
                  {settings().reservedDollars.toFixed(2)} reserved
                </p>
                <Show when={settings().needsReview}>
                  <p class="text-sm">Some charges are under review.</p>
                </Show>
                <Show
                  when={settings().organization}
                  fallback={
                    <form
                      class="mt-2 flex flex-wrap items-end gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const cap = Number(
                          new FormData(event.currentTarget).get("cap"),
                        );
                        void run(async () => {
                          setConfig(
                            await changeAssistantPreferences(props.projectId, {
                              defaultModel: settings().defaultModel,
                              monthlyCapDollars: cap,
                            }),
                          );
                        });
                      }}
                    >
                      <Field class="grid gap-1">
                        <FieldLabel>Monthly cap (USD)</FieldLabel>
                        <Input
                          class="input"
                          name="cap"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={String(settings().monthlyCapDollars)}
                          required
                        />
                      </Field>
                      <Button
                        class="secondary"
                        type="submit"
                        disabled={pending()}
                      >
                        Save cap
                      </Button>
                    </form>
                  }
                >
                  {(org) => <p class="mt-2 text-sm">Billed to {org().name}.</p>}
                </Show>
                <Show when={settings().pendingRequests > 0}>
                  <Button
                    class="secondary mt-2"
                    disabled={pending()}
                    onClick={() =>
                      run(async () => {
                        setConfig(
                          await reconcileAssistantUsage(props.projectId),
                        );
                      })
                    }
                  >
                    Refresh usage
                  </Button>
                </Show>
              </details>
              <div class="flex flex-wrap gap-2" aria-label="Chat history">
                <Button
                  class="secondary"
                  disabled={pending() || !settings().enabled}
                  onClick={() =>
                    manage({
                      kind: "create",
                      mode: props.canWrite ? "edit" : "research",
                    })
                  }
                >
                  New chat
                </Button>
                <For each={threads()}>
                  {(thread) => (
                    <Button
                      class="secondary"
                      aria-pressed={
                        thread.id === history()?.thread.id ? "true" : "false"
                      }
                      disabled={pending()}
                      onClick={() =>
                        run(async () => {
                          setHistory(
                            await readAssistantHistory(
                              props.projectId,
                              thread.id,
                            ),
                          );
                        })
                      }
                    >
                      {thread.title}
                    </Button>
                  )}
                </For>
                <Show when={more()}>
                  <Button
                    class="secondary"
                    disabled={pending()}
                    onClick={() => run(() => refresh(limit() + threadPageSize))}
                  >
                    More chats
                  </Button>
                </Show>
              </div>
              <Loading fallback={<p>Opening chat…</p>}>
                <Show when={open() && history()} keyed>
                  {(current) => (
                    <Chat
                      projectId={props.projectId}
                      ownerId={props.userId}
                      canWrite={props.canWrite}
                      history={current}
                      config={settings()}
                      beforeSend={props.beforeSend}
                      onChange={manage}
                      onRefresh={afterReply}
                    />
                  )}
                </Show>
              </Loading>
            </div>
          )}
        </Show>
        <Show when={pending() && !config()}>
          <p>Loading assistant…</p>
        </Show>
        <DialogClose class="secondary mt-4">Close</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
