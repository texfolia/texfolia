import type * as v from "valibot";

import {
  type AssistantThread,
  type threadHistorySchema,
  type threadListSchema,
  threadPageSize,
} from "#/lib/ai/threads";
import {
  createCollectionQueryClient,
  createQueryCollection,
} from "#/lib/query-collection";

export type AssistantThreadHistory = v.InferOutput<typeof threadHistorySchema>;
export type AssistantThreadList = v.InferOutput<typeof threadListSchema>;

export type AssistantThreadsApi = {
  list: (
    projectId: string,
    limit: number,
    signal?: AbortSignal,
  ) => Promise<AssistantThreadList>;
  create: (projectId: string) => Promise<AssistantThreadHistory>;
  rename: (projectId: string, id: string, title: string) => Promise<unknown>;
  remove: (projectId: string, id: string) => Promise<unknown>;
};

export function createAssistantThreadsStore(
  projectId: string,
  api: AssistantThreadsApi,
) {
  const queryClient = createCollectionQueryClient();
  let limit = threadPageSize;
  let more = false;
  let activeSignal: AbortSignal | undefined;
  const listeners = new Set<() => void>();
  const pendingCreates = new Map<
    string,
    (created: AssistantThreadHistory) => void
  >();

  function setMore(next: boolean) {
    if (next === more) return;
    more = next;
    for (const listener of listeners) listener();
  }

  const { collection: threads } = createQueryCollection<AssistantThread>({
    queryClient,
    queryKey: ["assistant-threads", projectId],
    initialData: [],
    queryFn: async () => {
      const data = await api.list(projectId, limit, activeSignal);
      setMore(data.more);
      return data.threads;
    },
    getKey: (thread) => thread.id,
    onInsert: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const tempId = mutation.modified.id;
        const resolve = pendingCreates.get(tempId);
        pendingCreates.delete(tempId);
        const created = await api.create(projectId);
        resolve?.(created);
        await collection.utils.writeUpsert(created.thread);
      }
    },
    onUpdate: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const modified = mutation.modified;
        await api.rename(projectId, modified.id, modified.title);
        await collection.utils.writeUpdate(modified);
      }
    },
    onDelete: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        await api.remove(projectId, mutation.original.id);
        await collection.utils.writeDelete(mutation.key);
      }
    },
  });

  async function refresh(signal?: AbortSignal) {
    activeSignal = signal;
    try {
      await threads.utils.refetch({ throwOnError: true });
      return threads.toArray;
    } finally {
      if (activeSignal === signal) activeSignal = undefined;
    }
  }

  return {
    threads,
    getMore: () => more,
    subscribeMore(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    async loadMore() {
      limit += threadPageSize;
      try {
        return await refresh();
      } catch (failure) {
        limit -= threadPageSize;
        throw failure;
      }
    },
    async create() {
      const tempId = `optimistic:${crypto.randomUUID()}`;
      let created: AssistantThreadHistory | undefined;
      pendingCreates.set(tempId, (history) => {
        created = history;
      });
      try {
        await threads
          .insert({
            id: tempId,
            title: "New chat",
            model: null,
            visibility: "private",
            mode: "edit",
            activeRun: null,
            updatedAt: new Date().toISOString(),
          })
          .when("settled");
      } finally {
        pendingCreates.delete(tempId);
      }
      if (!created) throw new Error("Could not create chat.");
      return created;
    },
    async rename(id: string, title: string) {
      await threads
        .update(id, (draft) => {
          draft.title = title;
        })
        .when("settled");
    },
    async remove(id: string) {
      await threads.delete(id).when("settled");
    },
    async cleanup() {
      await threads.cleanup();
    },
  };
}
