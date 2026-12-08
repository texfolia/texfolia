import { afterEach, expect, test } from "bun:test";

import {
  type CommentsApi,
  type CommentThread,
  createCommentsStore,
} from "./comments-collection";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const baseThread: CommentThread = {
  id: "thread-1",
  nodeId: "node-1",
  anchorStart: "a",
  anchorEnd: "b",
  quote: "Theorem 1",
  createdBy: "user-1",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  resolvedAt: null,
  resolvedByName: null,
  comments: [
    {
      id: "comment-1",
      threadId: "thread-1",
      authorId: "user-1",
      authorName: "Nate",
      authorImage: null,
      body: "Check proof",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      editedAt: null,
    },
  ],
};

function makeApi(overrides: Partial<CommentsApi> = {}): CommentsApi {
  let thread: CommentThread | null = structuredClone(baseThread);
  return {
    listComments: async () => ({
      userId: "user-1",
      canComment: true,
      canModerate: true,
      mentions: {},
      threads: thread ? [structuredClone(thread)] : [],
    }),
    getCommentThread: async () => ({
      userId: "user-1",
      canComment: true,
      canModerate: true,
      mentions: {},
      thread: thread ? structuredClone(thread) : null,
    }),
    createCommentThread: async () => ({ threadId: "thread-2" }),
    replyToCommentThread: async ({ body }) => {
      if (thread) {
        thread.resolvedAt = null;
        thread.comments.push({
          id: "comment-2",
          threadId: "thread-1",
          authorId: "user-1",
          authorName: "Nate",
          authorImage: null,
          body,
          createdAt: new Date("2026-01-02T00:00:00Z"),
          editedAt: null,
        });
      }
    },
    resolveCommentThread: async ({ resolved }) => {
      if (thread) {
        thread.resolvedAt = resolved ? new Date("2026-01-02T00:00:00Z") : null;
        thread.resolvedByName = resolved ? "Nate" : null;
      }
    },
    deleteCommentThread: async () => {
      thread = null;
    },
    updateComment: async ({ commentId, body }) => {
      if (thread) {
        const target = thread.comments.find((c) => c.id === commentId);
        if (target) {
          target.body = body;
          target.editedAt = new Date("2026-01-02T00:00:00Z");
        }
      }
    },
    deleteComment: async ({ commentId }) => {
      if (thread) {
        thread.comments = thread.comments.filter((c) => c.id !== commentId);
      }
    },
    ...overrides,
  };
}

test("resolving and replying apply optimistically and settle to server data", async () => {
  let listCalls = 0;
  const base = makeApi();
  const store = createCommentsStore(
    "proj-1",
    makeApi({
      listComments: async (projectId) => {
        listCalls++;
        return base.listComments(projectId);
      },
    }),
  );
  cleanups.push(() => store.cleanup());

  expect(listCalls).toBe(0);

  await store.refresh();

  expect(listCalls).toBe(1);

  const resolving = store.resolve("thread-1", true);

  expect(store.threads.get("thread-1")?.resolvedAt).not.toBeNull();

  await resolving;

  expect(store.threads.get("thread-1")?.resolvedByName).toBe("Nate");

  const replying = store.reply("thread-1", "Looks good now");

  expect(store.threads.get("thread-1")?.resolvedAt).toBeNull();
  expect(store.threads.get("thread-1")?.comments).toHaveLength(2);

  await replying;

  expect(store.threads.get("thread-1")?.comments[1]?.id).toBe("comment-2");
});

test("rejected comment edit rolls back optimistic body", async () => {
  const gate = Promise.withResolvers<void>();
  const store = createCommentsStore(
    "proj-1",
    makeApi({
      updateComment: () => gate.promise,
    }),
  );
  cleanups.push(() => store.cleanup());
  await store.refresh();

  const editing = store.editComment("thread-1", "comment-1", "Forbidden edit");

  expect(store.threads.get("thread-1")?.comments[0]?.body).toBe(
    "Forbidden edit",
  );

  gate.reject(new Error("forbidden"));

  await expect(editing).rejects.toThrow("forbidden");
  expect(store.threads.get("thread-1")?.comments[0]?.body).toBe("Check proof");
});

test("WebSocket single-thread refresh writes directly into the collection", async () => {
  const remoteThread: CommentThread = {
    ...structuredClone(baseThread),
    id: "thread-remote",
    quote: "Lemma 2",
  };
  const store = createCommentsStore(
    "proj-1",
    makeApi({
      getCommentThread: async () => ({
        userId: "user-1",
        canComment: true,
        canModerate: true,
        mentions: {},
        thread: remoteThread,
      }),
    }),
  );
  cleanups.push(() => store.cleanup());
  await store.refresh();

  await store.refreshThread("thread-remote");

  expect(store.threads.get("thread-remote")?.quote).toBe("Lemma 2");

  await store.clear();

  expect(store.threads.size).toBe(0);
});
