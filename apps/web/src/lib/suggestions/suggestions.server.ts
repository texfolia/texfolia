import { and, eq, isNull } from "drizzle-orm";

import type { Db } from "~/db";
import { projectComment, projectCommentThread, projectNode } from "~/db/schema";
import { requireProjectAccess } from "~/lib/projects/access";
import {
  type CollaborationNamespace,
  loadThreadItem,
  notifyReviewChanged,
  requireReviewableTextNode,
  resolveNormalizedAnchor,
  type SourceBucket,
} from "~/lib/review/store.server";
import type { ProjectCommentThreadItem } from "~/lib/review/types";
import { encodeSource } from "~/lib/storage";

import { applySuggestionReplacement } from "./apply";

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

  const created = await db.transaction(async (tx) => {
    const [thread] = await tx
      .insert(projectCommentThread)
      .values({
        projectId,
        nodeId,
        kind: "suggestion",
        status: "open",
        quote: anchor.quote,
        contextBefore: anchor.contextBefore,
        contextAfter: anchor.contextAfter,
        fromOffset: anchor.fromOffset,
        toOffset: anchor.toOffset,
        startLine: anchor.startLine,
        endLine: anchor.endLine,
        suggestedText,
        authorId: userId,
        authorName,
        createdByAgent,
      })
      .returning();
    if (!thread) throw new Error("Failed to create suggestion.");

    if (trimmedBody.length > 0) {
      await tx.insert(projectComment).values({
        threadId: thread.id,
        projectId,
        authorId: userId,
        authorName,
        createdByAgent,
        body: trimmedBody,
      });
    }
    return thread;
  });

  await notifyReviewChanged(collaboration, projectId, nodeId);
  return loadThreadItem(db, projectId, created);
}

export async function acceptSuggestion({
  db,
  projectId,
  userId,
  actorName,
  threadId,
  bucket,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  actorName: string;
  threadId: string;
  bucket: SourceBucket;
  collaboration: CollaborationNamespace;
}): Promise<ProjectCommentThreadItem> {
  await requireProjectAccess({ tx: db, projectId, userId, access: "write" });

  const [thread] = await db
    .select()
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, projectId),
      ),
    );
  if (!thread) throw new Error("Suggestion not found.");
  if (thread.kind !== "suggestion")
    throw new Error("Only suggestions can be accepted.");
  if (thread.status !== "open")
    throw new Error(`Suggestion is already ${thread.status}.`);
  if (thread.suggestedText === null || thread.quote === null)
    throw new Error("Suggestion is missing replacement text.");

  const [node] = await db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.id, thread.nodeId),
        eq(projectNode.projectId, projectId),
        isNull(projectNode.deletedAt),
      ),
    );
  if (!node || node.kind !== "text")
    throw new Error("Target file no longer exists.");

  const currentText = node.objectKey
    ? await bucket.get(node.objectKey).then((obj) => (obj ? obj.text() : ""))
    : "";

  const applied = applySuggestionReplacement(
    currentText,
    thread,
    thread.suggestedText,
  );
  if (!applied.ok) {
    throw new Error(
      applied.reason === "ambiguous"
        ? "Could not apply suggestion because the original passage is now ambiguous. Resolve or reject it manually."
        : "Could not apply suggestion because the original passage changed. Resolve or reject it manually.",
    );
  }

  await collaboration.getByName(projectId).saveSource({
    userId,
    name: actorName,
    data: {
      projectId,
      nodeId: node.id,
      expectedObjectKey: node.objectKey,
      content: encodeSource(new TextEncoder().encode(applied.updatedText)),
    },
  });

  const [updated] = await db
    .update(projectCommentThread)
    .set({
      status: "accepted",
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

export async function rejectSuggestion({
  db,
  projectId,
  userId,
  actorName,
  threadId,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  actorName: string;
  threadId: string;
  collaboration?: CollaborationNamespace;
}): Promise<ProjectCommentThreadItem> {
  const access = await requireProjectAccess({
    tx: db,
    projectId,
    userId,
    access: "review",
  });

  const [thread] = await db
    .select()
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, projectId),
      ),
    );
  if (!thread) throw new Error("Suggestion not found.");
  if (thread.kind !== "suggestion")
    throw new Error("Only suggestions can be rejected.");
  if (thread.status !== "open")
    throw new Error(`Suggestion is already ${thread.status}.`);
  if (!access.canWrite && thread.authorId !== userId)
    throw new Error(
      "Only editors or the suggestion author can reject a suggestion.",
    );

  const [updated] = await db
    .update(projectCommentThread)
    .set({
      status: "rejected",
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
