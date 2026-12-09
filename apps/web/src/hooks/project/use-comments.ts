import { useLiveQuery } from "@tanstack/react-db";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  type CommentDraft,
  type CommentsApi,
  type CommentThread,
  type CommentThreadsResponse,
  createCommentsStore,
} from "#/lib/comments/comments-collection";
import {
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
  useProjectBuildEvents,
  useProjectFiles,
} from "#/lib/workspace/project-files-provider";

export type { CommentThread };

const commentsApi: CommentsApi = {
  listComments: (projectId) => listComments({ data: { projectId } }),
  getCommentThread: (projectId, threadId) =>
    getCommentThread({ data: { projectId, threadId } }),
  createCommentThread: (data) => createCommentThread({ data }),
  replyToCommentThread: (data) => replyToCommentThread({ data }),
  resolveCommentThread: (data) => resolveCommentThread({ data }),
  deleteCommentThread: (data) => deleteCommentThread({ data }),
  updateComment: (data) => updateComment({ data }),
  deleteComment: (data) => deleteComment({ data }),
};

export type Comments = {
  data: CommentThreadsResponse | undefined;
  error: string;
  draft: CommentDraft | null;
  activeId: string | undefined;
  // Bumped whenever a thread is selected from the editor, so the Comments
  // view scrolls to it even when it was already active.
  focusSequence: number;
  startComment: (draft: CommentDraft) => void;
  cancelDraft: () => void;
  selectThread: (id: string | undefined, focus?: boolean) => void;
  createThread: (draft: CommentDraft, body: string) => Promise<string>;
  reply: (threadId: string, body: string) => Promise<void>;
  resolve: (threadId: string, resolved: boolean) => Promise<void>;
  editComment: (
    threadId: string,
    commentId: string,
    body: string,
  ) => Promise<void>;
  deleteComment: (threadId: string, commentId: string) => Promise<void>;
  deleteThread: (threadId: string) => Promise<void>;
};

// Review comments for the project workspace. Single-thread updates arrive via
// WebSocket push and write into the local TanStack DB collection; full reloads
// happen on open and whenever metadata resyncs report a new comments version.
export function useComments({
  projectId,
  userId,
  canComment,
  canWrite,
  onShow,
}: {
  projectId: string;
  userId: string;
  canComment: boolean;
  canWrite: boolean;
  // Opens the Comments view.
  onShow: () => void;
}): Comments {
  const files = useProjectFiles();
  const buildEvents = useProjectBuildEvents();
  const version = useSyncExternalStore(
    files.subscribe,
    () => files.getStatus().commentsVersion,
    () => undefined,
  );
  const store = useMemo(
    () =>
      createCommentsStore(projectId, commentsApi, {
        userId,
        canComment,
        canModerate: canWrite,
        mentions: {},
      }),
    // Initial meta seeds empty projects; subsequent role changes update via setMeta.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [projectId],
  );
  const { data: threads } = useLiveQuery(store.threads);
  const meta = useSyncExternalStore(
    store.subscribeMeta,
    store.getMeta,
    store.getMeta,
  );
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const [activeId, setActiveId] = useState<string>();
  const [focusSequence, setFocusSequence] = useState(0);
  const show = useRef(onShow);
  show.current = onShow;

  useEffect(() => () => void store.cleanup(), [store]);

  const refresh = useCallback(async () => {
    try {
      await store.refresh();
      setError("");
    } catch {
      setError("Could not load comments. They will retry when connected.");
    }
  }, [store]);

  // Full load on open and on metadata resyncs (reconnect, role change, file deletion).
  // Skip the RPC when commentsVersion reports 0 threads.
  useEffect(() => {
    if (version?.startsWith("0:")) {
      store.setMeta({
        userId,
        canComment,
        canModerate: canWrite,
        mentions: store.getMeta()?.mentions ?? {},
      });
      if (store.threads.size > 0) void store.clear();
      return;
    }
    void refresh();
  }, [refresh, version, store, userId, canComment, canWrite]);

  // Incremental single-thread updates pushed over the live WebSocket.
  useEffect(() => {
    if (!buildEvents) return;
    const unsubscribe = buildEvents.subscribe((event) => {
      if (event.kind === "comment") {
        void store.refreshThread(event.threadId).catch(() => {
          // Keep existing threads; a reconnect resync will reconcile.
        });
      }
    });
    return () => {
      unsubscribe();
    };
  }, [buildEvents, store]);

  const data = useMemo<CommentThreadsResponse | undefined>(
    () => (meta ? { ...meta, threads } : undefined),
    [meta, threads],
  );

  const createThread = useCallback(
    async (nextDraft: CommentDraft, body: string) => {
      let optimisticId: string | undefined;
      const { threadId } = await store.createThread(
        nextDraft,
        body,
        (tempId) => {
          optimisticId = tempId;
          setDraft(null);
          setActiveId(tempId);
        },
      );
      setActiveId((current) => (current === optimisticId ? threadId : current));
      return threadId;
    },
    [store],
  );

  return useMemo<Comments>(
    () => ({
      data,
      error,
      draft,
      activeId,
      focusSequence,
      startComment: (next) => {
        setDraft(next);
        setActiveId(undefined);
        show.current();
      },
      cancelDraft: () => setDraft(null),
      selectThread: (id, focus = false) => {
        setActiveId(id);
        if (focus && id) {
          setFocusSequence((sequence) => sequence + 1);
          show.current();
        }
      },
      createThread,
      reply: store.reply,
      resolve: store.resolve,
      editComment: store.editComment,
      deleteComment: store.deleteComment,
      deleteThread: store.deleteThread,
    }),
    [data, error, draft, activeId, focusSequence, createThread, store],
  );
}
