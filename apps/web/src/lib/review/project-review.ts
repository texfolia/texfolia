import { createSignal } from "solid-js";

import { readProjectCommentThreads } from "~/data/projects/comments";
import type {
  CommentKind,
  ProjectCommentThreadItem,
} from "~/lib/comments/schema";
import type { TextAnchor } from "~/lib/review/anchor";

export type ReviewDraft = {
  nodeId: string;
  path: string;
  kind: CommentKind;
  anchor?: TextAnchor;
};

export function createProjectReview(projectId: string, open: () => void) {
  const [reviewThreads, setReviewThreads] = createSignal<
    ProjectCommentThreadItem[]
  >([]);
  const [reviewLoading, setReviewLoading] = createSignal(false);
  const [selectedReviewThreadId, setSelectedReviewThreadId] = createSignal<
    string | null
  >(null);
  const [reviewDraft, setReviewDraft] = createSignal<ReviewDraft | null>(null);

  let reviewQueue = Promise.resolve();
  function refreshReviewThreads() {
    reviewQueue = reviewQueue.then(async () => {
      setReviewLoading(true);
      try {
        const list = await readProjectCommentThreads({ projectId });
        setReviewThreads(list);
      } catch {
        // Ignore transient errors during background refresh.
      } finally {
        setReviewLoading(false);
      }
    });
    return reviewQueue;
  }

  function startReviewDraft(draft: ReviewDraft) {
    setReviewDraft(draft);
    open();
  }

  function clearReviewDraft() {
    setReviewDraft(null);
  }

  function selectReviewThread(threadId: string | null) {
    setSelectedReviewThreadId(threadId);
    if (threadId) open();
  }

  return {
    reviewThreads,
    reviewLoading,
    selectedReviewThreadId,
    reviewDraft,
    refreshReviewThreads,
    startReviewDraft,
    clearReviewDraft,
    selectReviewThread,
  };
}
