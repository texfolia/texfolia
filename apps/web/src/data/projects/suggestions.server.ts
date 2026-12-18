import { eq } from "drizzle-orm";

import { requireProjectAccess } from "~/data/projects/access";
import {
  type CollaborationNamespace,
  findReviewThread,
  insertReviewThread,
  loadThreadItem,
  notifyReviewChanged,
  requireReviewableTextNode,
  resolveNormalizedAnchor,
  type SourceBucket,
} from "~/data/projects/review.server";
import type { Db } from "~/db";
import { projectCommentThread } from "~/db/schema";
import type { ProjectCommentThreadItem } from "~/lib/review/types";
import { encodeSource } from "~/lib/storage";

export async function createSuggestion({
  db,
  projectId,
  userId,
  authorName,
  createdByAgent = false,
  nodeId,
  body,
  quote,
  contextBefore,
  contextAfter,
  fromOffset,
  toOffset,
  startLine,
  endLine,
  suggestedText,
  bucket,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  authorName: string;
  createdByAgent?: boolean;
  nodeId: string;
  body?: string;
  quote: string;
  contextBefore?: string | null;
  contextAfter?: string | null;
  fromOffset?: number | null;
  toOffset?: number | null;
  startLine?: number | null;
  endLine?: number | null;
  suggestedText: string;
  bucket?: SourceBucket;
  collaboration?: CollaborationNamespace;
}): Promise<ProjectCommentThreadItem> {
  await requireProjectAccess({ tx: db, projectId, userId, access: "review" });

  const node = await requireReviewableTextNode(db, projectId, nodeId);

  if (quote.length === 0)
    throw new Error("A suggestion must quote the text to replace.");
  if (suggestedText === quote)
    throw new Error("Suggested text must differ from the original passage.");

  const trimmedBody = body?.trim() ?? "";
  const anchor = await resolveNormalizedAnchor({
    node,
    bucket,
    quote,
    contextBefore,
    contextAfter,
    fromOffset,
    toOffset,
    startLine,
    endLine,
    requireQuoteMatch: true,
  });

  return insertReviewThread(
    db,
    {
      projectId,
      nodeId,
      kind: "suggestion",
      ...anchor,
      authorId: userId,
      authorName,
      createdByAgent,
      suggestedText,
    },
    trimmedBody,
    collaboration,
  );
}

type SuggestionReview = {
  db: Db;
  projectId: string;
  userId: string;
  actorName: string;
  threadId: string;
  collaboration?: CollaborationNamespace;
};

export type SuggestionAcceptance = SuggestionReview & {
  bucket: SourceBucket;
  collaboration: CollaborationNamespace;
};

type Resolution = "accepted" | "rejected";

async function requireOpenSuggestion(
  { db, projectId, userId, threadId }: SuggestionReview,
  status: Resolution,
) {
  const access = await requireProjectAccess({
    tx: db,
    projectId,
    userId,
    access: status === "accepted" ? "write" : "review",
  });
  const thread = await findReviewThread(db, projectId, threadId);
  if (!thread) throw new Error("Suggestion not found.");
  if (thread.kind !== "suggestion")
    throw new Error(`Only suggestions can be ${status}.`);
  if (thread.status !== "open")
    throw new Error(`Suggestion is already ${thread.status}.`);
  if (status === "rejected" && !access.canWrite && thread.authorId !== userId)
    throw new Error(
      "Only editors or the suggestion author can reject a suggestion.",
    );
  return thread;
}

async function resolveSuggestion(
  { db, projectId, userId, actorName, collaboration }: SuggestionReview,
  thread: typeof projectCommentThread.$inferSelect,
  status: Resolution,
) {
  const [updated] = await db
    .update(projectCommentThread)
    .set({
      status,
      resolvedById: userId,
      resolvedByName: actorName,
      resolvedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(projectCommentThread.id, thread.id))
    .returning();

  await notifyReviewChanged(collaboration, projectId, thread.nodeId);
  return loadThreadItem(db, projectId, updated ?? thread);
}

export async function rejectSuggestion(input: SuggestionReview) {
  const thread = await requireOpenSuggestion(input, "rejected");
  return resolveSuggestion(input, thread, "rejected");
}

export async function loadSuggestionForAcceptance(input: SuggestionAcceptance) {
  const { db, projectId, userId, actorName, bucket, collaboration } = input;
  const thread = await requireOpenSuggestion(input, "accepted");
  if (thread.suggestedText === null || thread.quote === null)
    throw new Error("Suggestion is missing replacement text.");

  const node = await requireReviewableTextNode(
    db,
    projectId,
    thread.nodeId,
    "Target file no longer exists.",
  );
  const currentText = node.objectKey
    ? await bucket.get(node.objectKey).then((obj) => (obj ? obj.text() : ""))
    : "";

  return {
    thread,
    currentText,
    suggestedText: thread.suggestedText,
    saveSource(text: string) {
      return collaboration.getByName(projectId).saveSource({
        userId,
        name: actorName,
        data: {
          projectId,
          nodeId: node.id,
          expectedObjectKey: node.objectKey,
          content: encodeSource(new TextEncoder().encode(text)),
        },
      });
    },
    markAccepted: () => resolveSuggestion(input, thread, "accepted"),
  };
}
