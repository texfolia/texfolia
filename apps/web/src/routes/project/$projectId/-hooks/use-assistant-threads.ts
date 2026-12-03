import { useLiveQuery } from "@tanstack/react-db";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import * as v from "valibot";

import {
  failureMessage,
  readAssistantResponse,
} from "#/lib/ai/assistant-client";
import {
  type AssistantThreadHistory,
  type AssistantThreadsApi,
  createAssistantThreadsStore,
} from "#/lib/ai/assistant-threads-collection";
import {
  changeProjectAssistantThread,
  getProjectAssistantThread,
  listProjectAssistantThreads,
} from "#/lib/ai/assistant.functions";
import {
  type AssistantThread,
  threadHistorySchema,
  threadListSchema,
} from "#/lib/ai/threads";
import type { Store } from "#/lib/external-store";

const assistantThreadsApi: AssistantThreadsApi = {
  list: async (projectId, limit, signal) =>
    v.parse(
      threadListSchema,
      await readAssistantResponse(
        await listProjectAssistantThreads({
          data: { projectId, limit },
          signal,
        }),
        "Could not load chats. Try again.",
      ),
    ),
  create: async (projectId) =>
    v.parse(
      threadHistorySchema,
      await readAssistantResponse(
        await changeProjectAssistantThread({
          data: { projectId, action: { kind: "create" } },
        }),
        "Could not create chat.",
      ),
    ),
  rename: async (projectId, id, title) =>
    readAssistantResponse(
      await changeProjectAssistantThread({
        data: { projectId, action: { kind: "rename", id, title } },
      }),
      "Could not update chat.",
    ),
  remove: async (projectId, id) =>
    readAssistantResponse(
      await changeProjectAssistantThread({
        data: { projectId, action: { kind: "delete", id } },
      }),
      "Could not update chat.",
    ),
};

/** The user's chats in a project, and the one that is open. */
export function useAssistantThreads(
  projectId: string,
  /** A request from the editor, which starts a chat when there is none. */
  prompt: Store<string | null>,
) {
  const store = useMemo(
    () => createAssistantThreadsStore(projectId, assistantThreadsApi),
    [projectId],
  );
  const { data: rawThreads } = useLiveQuery(store.threads);
  const threads = useMemo(
    () =>
      [...rawThreads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [rawThreads],
  );
  const more = useSyncExternalStore(
    store.subscribeMore,
    store.getMore,
    store.getMore,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState<AssistantThreadHistory>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const loadSequence = useRef(0);

  useEffect(() => () => void store.cleanup(), [store]);

  const open = useCallback(
    async (id: string, signal?: AbortSignal) => {
      const sequence = ++loadSequence.current;
      setLoading(true);
      setError("");
      try {
        const data = v.parse(
          threadHistorySchema,
          await readAssistantResponse(
            await getProjectAssistantThread({
              data: { projectId, threadId: id },
              signal,
            }),
            "Could not load chat.",
          ),
        );
        if (sequence === loadSequence.current) setSelected(data);
      } catch (failure) {
        if (!signal?.aborted)
          setError(failureMessage(failure, "Could not load chat."));
      } finally {
        if (sequence === loadSequence.current) setLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    const abort = new AbortController();
    void store
      .refresh(abort.signal)
      .then(async (list) => {
        if (abort.signal.aborted) return;
        const newest = [...list].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        )[0];
        if (newest) await open(newest.id, abort.signal);
        else setLoading(false);
      })
      .catch((failure: unknown) => {
        if (!abort.signal.aborted) {
          setLoading(false);
          setError(failureMessage(failure, "Could not load chats."));
        }
      });
    return () => {
      abort.abort();
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- A counter, not an element: it must be the latest one.
      loadSequence.current++;
    };
  }, [store, open]);

  async function create() {
    if (creating) return;
    setLoading(true);
    setCreating(true);
    setError("");
    try {
      const data = await store.create();
      setSelected(data);
    } catch (failure) {
      setError(failureMessage(failure, "Could not create chat."));
    } finally {
      setCreating(false);
      setLoading(false);
    }
  }

  async function loadMore() {
    setLoadingMore(true);
    setError("");
    try {
      await store.loadMore();
    } catch (failure) {
      setError(failureMessage(failure, "Could not load chats."));
    } finally {
      setLoadingMore(false);
    }
  }

  /** Renames a chat, or deletes it when there is no title. Resolves to whether it did. */
  async function change(thread: AssistantThread, title?: string) {
    setError("");
    if (title === undefined) {
      const wasSelected = selected?.thread.id === thread.id;
      const previousSelected = selected;
      if (wasSelected) {
        setSelected(undefined);
        const nextThread = threads.find(
          (item) => item.id !== thread.id && !item.id.startsWith("optimistic:"),
        );
        if (nextThread) void open(nextThread.id);
      }
      try {
        await store.remove(thread.id);
        return true;
      } catch (failure) {
        if (wasSelected && previousSelected) setSelected(previousSelected);
        setError(failureMessage(failure, "Could not update chat."));
        return false;
      }
    }

    const previousTitle = thread.title;
    if (selected?.thread.id === thread.id) {
      setSelected(
        (current) =>
          current && { ...current, thread: { ...current.thread, title } },
      );
    }
    try {
      await store.rename(thread.id, title);
      return true;
    } catch (failure) {
      if (selected?.thread.id === thread.id) {
        setSelected((current) =>
          current && current.thread.id === thread.id
            ? {
                ...current,
                thread: { ...current.thread, title: previousTitle },
              }
            : current,
        );
      }
      setError(failureMessage(failure, "Could not update chat."));
      return false;
    }
  }

  function retry() {
    void store
      .refresh()
      .then((list) => {
        const newest = [...list].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        )[0];
        return newest && open(newest.id);
      })
      .catch((failure: unknown) => setError(String(failure)));
  }

  const requested = useSyncExternalStore(prompt.subscribe, prompt.get) !== null;
  const startRequested = useEffectEvent(() => {
    if (!selected && !creating && !error) void create();
  });
  useEffect(() => {
    if (requested && !loading) startRequested();
  }, [requested, loading]);

  const refresh = useCallback(() => {
    void store.refresh().catch(() => {});
  }, [store]);

  return {
    threads,
    more,
    loadingMore,
    selected,
    error,
    loading,
    creating,
    open,
    create,
    loadMore,
    change,
    retry,
    refresh,
  };
}
