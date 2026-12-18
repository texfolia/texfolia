import {
  createContext,
  createSignal,
  useContext,
  type ParentProps,
} from "solid-js";

import {
  changeAgentThread,
  readAgentConfiguration,
  readAgentHistory,
  readAgentThreads,
  type ThreadAction,
} from "~/data/projects/agent";
import type { AiConfiguration } from "~/lib/ai/schema";
import {
  threadPageSize,
  type AgentThread,
  type StoredMessage,
} from "~/lib/ai/threads";

export type ThreadHistory = {
  thread: AgentThread;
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
  const [threads, setThreads] = createSignal<AgentThread[]>([]);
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
    const list = await readAgentThreads(projectId, nextLimit);
    setThreads(list.threads);
    setMore(list.more);
    setLimit(nextLimit);
  }

  async function load() {
    const [settings] = await Promise.all([
      readAgentConfiguration(projectId),
      refresh(),
    ]);
    setConfig(settings);
    const current = history()?.thread.id;
    const first =
      threads().find((thread) => thread.id === current) ?? threads()[0];
    setHistory(first ? await readAgentHistory(projectId, first.id) : undefined);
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
      let updated: Awaited<ReturnType<typeof changeAgentThread>> | undefined;
      try {
        for (const action of actions)
          updated = await changeAgentThread(projectId, action);
      } finally {
        if (updated !== undefined) setHistory(updated ?? undefined);
        await refresh();
      }
    });
  }

  function open(id: string) {
    if (history()?.thread.id === id) return Promise.resolve();
    return run(async () => {
      setHistory(await readAgentHistory(projectId, id));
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
        readAgentConfiguration(projectId),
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
