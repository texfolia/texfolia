import type { CommentAnchor } from "#/lib/comments/anchor";
import type {
  createCommentThread,
  deleteComment,
  deleteCommentThread,
  getCommentThread,
  listComments,
  replyToCommentThread,
  resolveCommentThread,
  updateComment,
} from "#/lib/comments/project-comments.functions";
import {
  createCollectionQueryClient,
  createQueryCollection,
} from "#/lib/query-collection";

export type CommentThreadsResponse = Awaited<ReturnType<typeof listComments>>;
export type CommentThread = CommentThreadsResponse["threads"][number];
export type CommentThreadResponse = Awaited<
  ReturnType<typeof getCommentThread>
>;
export type CommentDraft = CommentAnchor & { nodeId: string; quote: string };

export type CommentsMeta = Omit<CommentThreadsResponse, "threads">;

export type CommentsApi = {
  listComments: (projectId: string) => Promise<CommentThreadsResponse>;
  getCommentThread: (
    projectId: string,
    threadId: string,
  ) => Promise<CommentThreadResponse>;
  createCommentThread: (
    input: Parameters<typeof createCommentThread>[0]["data"],
  ) => Promise<{ threadId: string }>;
  replyToCommentThread: (
    input: Parameters<typeof replyToCommentThread>[0]["data"],
  ) => Promise<unknown>;
  resolveCommentThread: (
    input: Parameters<typeof resolveCommentThread>[0]["data"],
  ) => Promise<unknown>;
  deleteCommentThread: (
    input: Parameters<typeof deleteCommentThread>[0]["data"],
  ) => Promise<unknown>;
  updateComment: (
    input: Parameters<typeof updateComment>[0]["data"],
  ) => Promise<unknown>;
  deleteComment: (
    input: Parameters<typeof deleteComment>[0]["data"],
  ) => Promise<unknown>;
};

type PendingUpdateAction =
  | { kind: "reply"; body: string }
  | { kind: "resolve"; resolved: boolean }
  | { kind: "edit"; commentId: string; body: string }
  | { kind: "deleteComment"; commentId: string };

type PendingInsertAction = {
  draft: CommentDraft;
  body: string;
  resolveId: (threadId: string) => void;
};

export function createCommentsStore(
  projectId: string,
  api: CommentsApi,
  initialMeta?: CommentsMeta,
) {
  const queryClient = createCollectionQueryClient();
  let meta: CommentsMeta | undefined = initialMeta;
  const listeners = new Set<() => void>();
  const pendingInserts = new Map<string, PendingInsertAction>();
  const pendingUpdates = new Map<string, PendingUpdateAction[]>();

  function emitMeta(next: CommentsMeta) {
    meta = next;
    for (const listener of listeners) listener();
  }

  function mergeMeta(update: Omit<CommentThreadResponse, "thread">) {
    emitMeta({
      userId: update.userId,
      canComment: update.canComment,
      canModerate: update.canModerate,
      mentions: { ...meta?.mentions, ...update.mentions },
    });
  }

  function enqueueUpdate(threadId: string, action: PendingUpdateAction) {
    const queue = pendingUpdates.get(threadId) ?? [];
    queue.push(action);
    pendingUpdates.set(threadId, queue);
  }

  function dequeueUpdate(threadId: string): PendingUpdateAction | undefined {
    const queue = pendingUpdates.get(threadId);
    if (!queue?.length) return undefined;
    const next = queue.shift();
    if (!queue.length) pendingUpdates.delete(threadId);
    return next;
  }

  const { collection: threads } = createQueryCollection<CommentThread>({
    queryClient,
    queryKey: ["project-comments", projectId],
    initialData: [],
    queryFn: async () => {
      const response = await api.listComments(projectId);
      emitMeta({
        userId: response.userId,
        canComment: response.canComment,
        canModerate: response.canModerate,
        mentions: response.mentions,
      });
      return response.threads;
    },
    getKey: (thread) => thread.id,
    onInsert: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const tempId = mutation.modified.id;
        const pending = pendingInserts.get(tempId);
        pendingInserts.delete(tempId);
        if (!pending) continue;
        const { threadId } = await api.createCommentThread({
          projectId,
          ...pending.draft,
          body: pending.body,
        });
        pending.resolveId(threadId);
        const fetched = await api.getCommentThread(projectId, threadId);
        mergeMeta(fetched);
        if (fetched.thread) await collection.utils.writeUpsert(fetched.thread);
      }
    },
    onUpdate: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const threadId = mutation.modified.id;
        const action = dequeueUpdate(threadId);
        if (!action) {
          await collection.utils.writeUpdate(mutation.modified);
          continue;
        }
        if (action.kind === "reply") {
          await api.replyToCommentThread({
            projectId,
            threadId,
            body: action.body,
          });
        } else if (action.kind === "resolve") {
          await api.resolveCommentThread({
            projectId,
            threadId,
            resolved: action.resolved,
          });
        } else if (action.kind === "edit") {
          await api.updateComment({
            projectId,
            commentId: action.commentId,
            body: action.body,
          });
        } else if (action.kind === "deleteComment") {
          await api.deleteComment({
            projectId,
            commentId: action.commentId,
          });
        }
        const fetched = await api.getCommentThread(projectId, threadId);
        mergeMeta(fetched);
        if (fetched.thread) await collection.utils.writeUpsert(fetched.thread);
        else if (collection.has(threadId))
          await collection.utils.writeDelete(threadId);
      }
    },
    onDelete: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        await api.deleteCommentThread({
          projectId,
          threadId: mutation.original.id,
        });
        await collection.utils.writeDelete(mutation.key);
      }
    },
  });

  return {
    threads,
    getMeta: () => meta,
    subscribeMeta(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setMeta(next: CommentsMeta) {
      emitMeta(next);
    },
    async clear() {
      const keys = [...threads.keys()];
      for (const key of keys) await threads.utils.writeDelete(key);
    },
    async refresh() {
      await threads.utils.refetch({ throwOnError: true });
    },
    async refreshThread(threadId: string) {
      const fetched = await api.getCommentThread(projectId, threadId);
      mergeMeta(fetched);
      if (fetched.thread) await threads.utils.writeUpsert(fetched.thread);
      else if (threads.has(threadId)) await threads.utils.writeDelete(threadId);
    },
    async createThread(
      draft: CommentDraft,
      body: string,
      onOptimisticId?: (tempId: string) => void,
    ) {
      const tempId = `optimistic:${crypto.randomUUID()}`;
      const now = new Date();
      const userId = meta?.userId ?? "";
      let createdThreadId: string | undefined;
      pendingInserts.set(tempId, {
        draft,
        body,
        resolveId: (threadId) => {
          createdThreadId = threadId;
        },
      });
      onOptimisticId?.(tempId);
      try {
        await threads
          .insert({
            id: tempId,
            nodeId: draft.nodeId,
            anchorStart: draft.anchorStart,
            anchorEnd: draft.anchorEnd,
            quote: draft.quote,
            createdBy: userId,
            createdAt: now,
            resolvedAt: null,
            resolvedByName: null,
            comments: [
              {
                id: `optimistic-comment:${crypto.randomUUID()}`,
                threadId: tempId,
                authorId: userId,
                authorName: "You",
                authorImage: null,
                body,
                createdAt: now,
                editedAt: null,
              },
            ],
          })
          .when("settled");
      } finally {
        pendingInserts.delete(tempId);
      }
      if (!createdThreadId) throw new Error("Comment could not be created.");
      return { threadId: createdThreadId };
    },
    async reply(threadId: string, body: string) {
      const now = new Date();
      const userId = meta?.userId ?? "";
      enqueueUpdate(threadId, { kind: "reply", body });
      await threads
        .update(threadId, (draft) => {
          draft.resolvedAt = null;
          draft.resolvedByName = null;
          draft.comments = [
            ...draft.comments,
            {
              id: `optimistic-comment:${crypto.randomUUID()}`,
              threadId,
              authorId: userId,
              authorName: "You",
              authorImage: null,
              body,
              createdAt: now,
              editedAt: null,
            },
          ];
        })
        .when("settled");
    },
    async resolve(threadId: string, resolved: boolean) {
      const now = new Date();
      enqueueUpdate(threadId, { kind: "resolve", resolved });
      await threads
        .update(threadId, (draft) => {
          draft.resolvedAt = resolved ? now : null;
          draft.resolvedByName = resolved ? "You" : null;
        })
        .when("settled");
    },
    async editComment(threadId: string, commentId: string, body: string) {
      const now = new Date();
      enqueueUpdate(threadId, { kind: "edit", commentId, body });
      await threads
        .update(threadId, (draft) => {
          draft.comments = draft.comments.map((comment) =>
            comment.id === commentId
              ? { ...comment, body, editedAt: now }
              : comment,
          );
        })
        .when("settled");
    },
    async deleteComment(threadId: string, commentId: string) {
      enqueueUpdate(threadId, { kind: "deleteComment", commentId });
      await threads
        .update(threadId, (draft) => {
          draft.comments = draft.comments.filter(
            (comment) => comment.id !== commentId,
          );
        })
        .when("settled");
    },
    async deleteThread(threadId: string) {
      await threads.delete(threadId).when("settled");
    },
    async cleanup() {
      await threads.cleanup();
    },
  };
}
