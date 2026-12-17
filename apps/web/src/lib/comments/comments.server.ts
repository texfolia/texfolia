import { and, asc, desc, eq, inArray } from "drizzle-orm";

import type { Db } from "~/db";
import { projectComment, projectCommentThread } from "~/db/schema";
import { requireProjectAccess } from "~/lib/projects/access";
import { projectNodePaths } from "~/lib/projects/paths";
import {
  type CollaborationNamespace,
  loadThreadItem,
  notifyReviewChanged,
  requireReviewableTextNode,
  resolveNormalizedAnchor,
  serializeComment,
  serializeThread,
  type SourceBucket,
} from "~/lib/review/store.server";

import type {
  CommentKind,
  CommentStatus,
  ProjectCommentItem,
  ProjectCommentThreadItem,
} from "./schema";

export async function listCommentThreads({
  db,
  projectId,
  userId,
  nodeId,
  kind,
  status,
}: {
  db: Db;
  projectId: string;
  userId: string;
  nodeId?: string;
  kind?: CommentKind;
  status?: CommentStatus;
}): Promise<ProjectCommentThreadItem[]> {
  await requireProjectAccess({ tx: db, projectId, userId, access: "read" });
  const conditions = [eq(projectCommentThread.projectId, projectId)];
  if (nodeId) conditions.push(eq(projectCommentThread.nodeId, nodeId));
  if (kind) conditions.push(eq(projectCommentThread.kind, kind));
  if (status) conditions.push(eq(projectCommentThread.status, status));

  const [threads, nodes] = await Promise.all([
    db
      .select()
      .from(projectCommentThread)
      .where(and(...conditions))
      .orderBy(desc(projectCommentThread.updatedAt)),
    db.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    }),
  ]);
  if (threads.length === 0) return [];

  const threadIds = threads.map((t) => t.id);
  const comments = await db
    .select()
    .from(projectComment)
    .where(inArray(projectComment.threadId, threadIds))
    .orderBy(asc(projectComment.createdAt));

  const byThread = new Map<string, ProjectCommentItem[]>();
  for (const row of comments) {
    const list = byThread.get(row.threadId) ?? [];
    list.push(serializeComment(row));
    byThread.set(row.threadId, list);
  }
  const paths = projectNodePaths(nodes);
  return threads.map((row) =>
    serializeThread(
      row,
      paths.get(row.nodeId) ?? null,
      byThread.get(row.id) ?? [],
    ),
  );
}

/**
 * Creates an anchored or file-level comment thread. Comments never modify the
 * underlying source document.
 */
export async function createCommentThread({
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
  bucket,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  authorName: string;
  createdByAgent?: boolean;
  nodeId: string;
  body: string;
  quote?: string | null;
  contextBefore?: string | null;
  contextAfter?: string | null;
  fromOffset?: number | null;
  toOffset?: number | null;
  startLine?: number | null;
  endLine?: number | null;
  bucket?: SourceBucket;
  collaboration?: CollaborationNamespace;
}): Promise<ProjectCommentThreadItem> {
  await requireProjectAccess({ tx: db, projectId, userId, access: "review" });

  const node = await requireReviewableTextNode(db, projectId, nodeId);

  const trimmedBody = body.trim();
  if (trimmedBody.length === 0) throw new Error("Comment cannot be empty.");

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
    requireQuoteMatch: false,
  });

  const created = await db.transaction(async (tx) => {
    const [thread] = await tx
      .insert(projectCommentThread)
      .values({
        projectId,
        nodeId,
        kind: "comment",
        status: "open",
        quote: anchor.quote,
        contextBefore: anchor.contextBefore,
        contextAfter: anchor.contextAfter,
        fromOffset: anchor.fromOffset,
        toOffset: anchor.toOffset,
        startLine: anchor.startLine,
        endLine: anchor.endLine,
        suggestedText: null,
        authorId: userId,
        authorName,
        createdByAgent,
      })
      .returning();
    if (!thread) throw new Error("Failed to create comment thread.");

    await tx.insert(projectComment).values({
      threadId: thread.id,
      projectId,
      authorId: userId,
      authorName,
      createdByAgent,
      body: trimmedBody,
    });
    return thread;
  });

  await notifyReviewChanged(collaboration, projectId, nodeId);
  return loadThreadItem(db, projectId, created);
}

export async function replyToCommentThread({
  db,
  projectId,
  userId,
  authorName,
  createdByAgent = false,
  threadId,
  body,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  authorName: string;
  createdByAgent?: boolean;
  threadId: string;
  body: string;
  collaboration?: CollaborationNamespace;
}): Promise<ProjectCommentThreadItem> {
  await requireProjectAccess({ tx: db, projectId, userId, access: "review" });

  const trimmed = body.trim();
  if (!trimmed) throw new Error("Reply cannot be empty.");

  const [thread] = await db
    .select()
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, projectId),
      ),
    );
  if (!thread) throw new Error("Comment thread not found.");

  const [updated] = await db.transaction(async (tx) => {
    await tx.insert(projectComment).values({
      threadId: thread.id,
      projectId,
      authorId: userId,
      authorName,
      createdByAgent,
      body: trimmed,
    });
    return tx
      .update(projectCommentThread)
      .set({ updatedAt: new Date() })
      .where(eq(projectCommentThread.id, thread.id))
      .returning();
  });

  await notifyReviewChanged(collaboration, projectId, thread.nodeId);
  return loadThreadItem(db, projectId, updated ?? thread);
}

export async function resolveCommentThread({
  db,
  projectId,
  userId,
  actorName,
  threadId,
  resolved,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  actorName: string;
  threadId: string;
  resolved: boolean;
  collaboration?: CollaborationNamespace;
}): Promise<ProjectCommentThreadItem> {
  await requireProjectAccess({ tx: db, projectId, userId, access: "review" });

  const [thread] = await db
    .select()
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, projectId),
      ),
    );
  if (!thread) throw new Error("Comment thread not found.");
  if (thread.kind === "suggestion")
    throw new Error("Suggestions must be accepted or rejected instead.");

  const [updated] = await db
    .update(projectCommentThread)
    .set(
      resolved
        ? {
            status: "resolved",
            resolvedById: userId,
            resolvedByName: actorName,
            resolvedAt: new Date(),
            updatedAt: new Date(),
          }
        : {
            status: "open",
            resolvedById: null,
            resolvedByName: null,
            resolvedAt: null,
            updatedAt: new Date(),
          },
    )
    .where(eq(projectCommentThread.id, thread.id))
    .returning();

  await notifyReviewChanged(collaboration, projectId, thread.nodeId);
  return loadThreadItem(db, projectId, updated ?? thread);
}

export async function deleteCommentThread({
  db,
  projectId,
  userId,
  threadId,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  threadId: string;
  collaboration?: CollaborationNamespace;
}): Promise<void> {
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
  if (!thread) throw new Error("Comment thread not found.");
  if (!access.canWrite && thread.authorId !== userId)
    throw new Error("Only editors or the author can delete this thread.");

  await db
    .delete(projectCommentThread)
    .where(eq(projectCommentThread.id, thread.id));

  await notifyReviewChanged(collaboration, projectId, thread.nodeId);
}

export async function deleteComment({
  db,
  projectId,
  userId,
  commentId,
  collaboration,
}: {
  db: Db;
  projectId: string;
  userId: string;
  commentId: string;
  collaboration?: CollaborationNamespace;
}): Promise<void> {
  const access = await requireProjectAccess({
    tx: db,
    projectId,
    userId,
    access: "review",
  });

  const [comment] = await db
    .select()
    .from(projectComment)
    .where(
      and(
        eq(projectComment.id, commentId),
        eq(projectComment.projectId, projectId),
      ),
    );
  if (!comment) throw new Error("Comment not found.");
  if (!access.canWrite && comment.authorId !== userId)
    throw new Error("Only editors or the author can delete this comment.");

  const [thread] = await db
    .select({ nodeId: projectCommentThread.nodeId })
    .from(projectCommentThread)
    .where(eq(projectCommentThread.id, comment.threadId));

  await db.delete(projectComment).where(eq(projectComment.id, comment.id));

  await notifyReviewChanged(collaboration, projectId, thread?.nodeId);
}
