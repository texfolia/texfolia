import {
  createContext,
  createSignal,
  useContext,
  type ParentProps,
} from "solid-js";

import type { AiConfiguration } from "#/features/ai/schema";
import {
  threadPageSize,
  type AssistantThread,
  type StoredMessage,
} from "#/features/ai/threads";
import {
  changeAssistantThread,
  readAssistantConfiguration,
  readAssistantHistory,
  readAssistantThreads,
  type ThreadAction,
} from "#/features/projects/assistant";

export type ThreadHistory = {
  thread: AssistantThread;
  messages: StoredMessage[];
};

/**
 * A project's agent chats, shared by the threads panel that lists them and
 * the agent panel that shows the open one.
 */
export function createAgentThreads(projectId: string) {
  const [pending, setPending] = createSignal(false);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [error, setError] = createSignal("");
  const [config, setConfig] = createSignal<AiConfiguration>();
  const [threads, setThreads] = createSignal<AssistantThread[]>([]);
  const [limit, setLimit] = createSignal(threadPageSize);
  const [more, setMore] = createSignal(false);
  const [history, setHistory] = createSignal<ThreadHistory>();
  let started = false;

  async function run(action: () => Promise<void>) {
    if (pending()) return;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The agent is unavailable.",
      );
    } finally {
      setPending(false);
    }
  }

  async function refresh(nextLimit = limit()) {
    const list = await readAssistantThreads(projectId, nextLimit);
    setThreads(list.threads);
    setMore(list.more);
    setLimit(nextLimit);
  }

  async function load() {
    const [settings] = await Promise.all([
      readAssistantConfiguration(projectId),
      refresh(),
    ]);
    setConfig(settings);
    const current = history()?.thread.id;
    const first =
      threads().find((thread) => thread.id === current) ?? threads()[0];
    setHistory(
      first ? await readAssistantHistory(projectId, first.id) : undefined,
    );
  }

  /** Loads the chats the first time a panel that shows them opens. */
  function start() {
    if (started) return;
    started = true;
    void run(load);
  }

  function reload() {
    return run(load);
  }

  async function manage(...actions: ThreadAction[]) {
    await run(async () => {
      let updated:
        | Awaited<ReturnType<typeof changeAssistantThread>>
        | undefined;
      try {
        for (const action of actions)
          updated = await changeAssistantThread(projectId, action);
      } finally {
        if (updated !== undefined) setHistory(updated ?? undefined);
        await refresh();
      }
    });
  }

  function open(id: string) {
    if (history()?.thread.id === id) return Promise.resolve();
    return run(async () => {
      setHistory(await readAssistantHistory(projectId, id));
    });
  }

  /** Loads the next page of chats, beside whatever else is running. */
  async function loadMore() {
    if (!more() || loadingMore()) return;
    setLoadingMore(true);
    try {
      await refresh(limit() + threadPageSize);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Chats could not be loaded.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  /** Reads usage and the chat list again after the agent replies. */
  function afterReply() {
    void run(async () => {
      const [settings] = await Promise.all([
        readAssistantConfiguration(projectId),
        refresh(),
      ]);
      setConfig(settings);
    });
  }

  return {
    pending,
    loadingMore,
    error,
    config,
    setConfig,
    threads,
    more,
    history,
    activeId: () => history()?.thread.id,
    run,
    start,
    reload,
    manage,
    open,
    loadMore,
    afterReply,
  };
}

export type AgentThreads = ReturnType<typeof createAgentThreads>;

const AgentThreadsContext = createContext<AgentThreads>();

export function AgentThreadsProvider(
  props: ParentProps<{ projectId: string }>,
) {
  const value = createAgentThreads(props.projectId);
  return (
    <AgentThreadsContext value={value}>{props.children}</AgentThreadsContext>
  );
}

export function useAgentThreads() {
  const value = useContext(AgentThreadsContext);
  if (!value)
    throw new Error(
      "useAgentThreads must be used inside AgentThreadsProvider.",
    );
  return value;
}
