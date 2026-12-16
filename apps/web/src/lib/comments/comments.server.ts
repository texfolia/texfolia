import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

import type { Db } from "~/db";
import { projectComment, projectCommentThread, projectNode } from "~/db/schema";
import { encodeReviewEvent } from "~/lib/collaboration/protocol";
import { requireProjectAccess } from "~/lib/projects/access";
import { projectNodePaths } from "~/lib/projects/paths";
import { encodeSource } from "~/lib/storage";

import { anchorFromQuote, resolveAnchor } from "./anchor";
import type {
  CommentKind,
  CommentStatus,
  ProjectCommentItem,
  ProjectCommentThreadItem,
} from "./schema";

type SourceBucket = Env["SOURCES"];
type CollaborationNamespace = Env["COLLABORATION"];

async function notifyReviewChanged(
  collaboration: CollaborationNamespace | undefined,
  projectId: string,
  nodeId?: string,
) {
  if (!collaboration) return;
  try {
    await collaboration
      .getByName(projectId)
      .publishEvents([{ frame: encodeReviewEvent(nodeId) }]);
  } catch (error) {
    console.error("Failed to broadcast review update", {
      projectId,
      nodeId,
      error,
    });
  }
}

function serializeComment(
  row: typeof projectComment.$inferSelect,
): ProjectCommentItem {
  return {
    id: row.id,
    threadId: row.threadId,
    authorId: row.authorId,
    authorName: row.authorName,
    createdByAgent: row.createdByAgent,
    body: row.body,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

function serializeThread(
  row: typeof projectCommentThread.$inferSelect,
  path: string | null,
  comments: ProjectCommentItem[],
): ProjectCommentThreadItem {
  return {
    id: row.id,
    projectId: row.projectId,
    nodeId: row.nodeId,
    path,
    kind: row.kind,
    status: row.status,
    quote: row.quote,
    contextBefore: row.contextBefore,
    contextAfter: row.contextAfter,
    fromOffset: row.fromOffset,
    toOffset: row.toOffset,
    startLine: row.startLine,
    endLine: row.endLine,
    suggestedText: row.suggestedText,
    authorId: row.authorId,
    authorName: row.authorName,
    createdByAgent: row.createdByAgent,
    resolvedById: row.resolvedById,
    resolvedByName: row.resolvedByName,
    resolvedAt: row.resolvedAt ? row.resolvedAt.getTime() : null,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    comments,
  };
}

async function loadThreadItem(
  db: Db,
  projectId: string,
  threadRow: typeof projectCommentThread.$inferSelect,
): Promise<ProjectCommentThreadItem> {
  const [nodes, replies] = await Promise.all([
    db.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    }),
    db
      .select()
      .from(projectComment)
      .where(eq(projectComment.threadId, threadRow.id))
      .orderBy(asc(projectComment.createdAt)),
  ]);
  const paths = projectNodePaths(nodes);
  return serializeThread(
    threadRow,
    paths.get(threadRow.nodeId) ?? null,
    replies.map(serializeComment),
  );
}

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

export async function createCommentThread({
  db,
  projectId,
  userId,
  authorName,
  createdByAgent = false,
  nodeId,
  kind = "comment",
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
  kind?: CommentKind;
  body?: string;
  quote?: string | null;
  contextBefore?: string | null;
  contextAfter?: string | null;
  fromOffset?: number | null;
  toOffset?: number | null;
  startLine?: number | null;
  endLine?: number | null;
  suggestedText?: string | null;
  bucket?: SourceBucket;
  collaboration?: CollaborationNamespace;
}): Promise<ProjectCommentThreadItem> {
  await requireProjectAccess({ tx: db, projectId, userId, access: "review" });

  const [node] = await db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.id, nodeId),
        eq(projectNode.projectId, projectId),
        isNull(projectNode.deletedAt),
      ),
    );
  if (!node || node.kind !== "text")
    throw new Error("Only text files can have comments or suggestions.");

  const trimmedBody = body?.trim() ?? "";
  if (kind === "comment" && trimmedBody.length === 0)
    throw new Error("Comment cannot be empty.");

  if (kind === "suggestion") {
    if (quote === null || quote === undefined || quote.length === 0)
      throw new Error("A suggestion must quote the text to replace.");
    if (suggestedText === null || suggestedText === undefined)
      throw new Error("A suggestion must include replacement text.");
    if (suggestedText === quote)
      throw new Error("Suggested text must differ from the original passage.");
  }

  let finalQuote = quote ?? null;
  let finalContextBefore = contextBefore ?? null;
  let finalContextAfter = contextAfter ?? null;
  let finalFrom = fromOffset ?? null;
  let finalTo = toOffset ?? null;
  let finalStartLine = startLine ?? null;
  let finalEndLine = endLine ?? null;

  // When an anchor quote is provided without offsets (e.g. from an AI/MCP agent),
  // resolve it against the saved file so editor highlights & acceptance work.
  if (
    finalQuote !== null &&
    finalQuote.length > 0 &&
    (finalFrom === null || finalTo === null) &&
    bucket
  ) {
    const text = node.objectKey
      ? await bucket.get(node.objectKey).then((obj) => (obj ? obj.text() : ""))
      : "";
    const resolved = anchorFromQuote(
      text,
      finalQuote,
      finalStartLine ?? undefined,
    );
    if (!resolved.ok) {
      if (kind === "suggestion") {
        throw new Error(
          resolved.reason === "not-found"
            ? "Could not find the quoted passage in the file."
            : `The quoted passage appears ${resolved.count} times. Include more surrounding text or specify startLine.`,
        );
      }
    } else {
      finalQuote = resolved.anchor.quote;
      finalContextBefore = resolved.anchor.contextBefore;
      finalContextAfter = resolved.anchor.contextAfter;
      finalFrom = resolved.anchor.fromOffset;
      finalTo = resolved.anchor.toOffset;
      finalStartLine = resolved.anchor.startLine;
      finalEndLine = resolved.anchor.endLine;
    }
  }

  if (
    (finalFrom === null) !== (finalTo === null) ||
    (finalFrom !== null && finalTo !== null && finalTo < finalFrom)
  ) {
    finalFrom = null;
    finalTo = null;
  }
  if (
    (finalStartLine === null) !== (finalEndLine === null) ||
    (finalStartLine !== null &&
      finalEndLine !== null &&
      finalEndLine < finalStartLine)
  ) {
    finalStartLine = null;
    finalEndLine = null;
  }

  const created = await db.transaction(async (tx) => {
    const [thread] = await tx
      .insert(projectCommentThread)
      .values({
        projectId,
        nodeId,
        kind,
        status: "open",
        quote: finalQuote,
        contextBefore: finalContextBefore,
        contextAfter: finalContextAfter,
        fromOffset: finalFrom,
        toOffset: finalTo,
        startLine: finalStartLine,
        endLine: finalEndLine,
        suggestedText: kind === "suggestion" ? (suggestedText ?? "") : null,
        authorId: userId,
        authorName,
        createdByAgent,
      })
      .returning();
    if (!thread) throw new Error("Failed to create comment thread.");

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

  const resolved = resolveAnchor(currentText, thread);
  if (!resolved)
    throw new Error(
      "Could not apply suggestion because the original passage changed. Resolve or reject it manually.",
    );

  const updatedText =
    currentText.slice(0, resolved.from) +
    thread.suggestedText +
    currentText.slice(resolved.to);

  await collaboration.getByName(projectId).saveSource({
    userId,
    name: actorName,
    data: {
      projectId,
      nodeId: node.id,
      expectedObjectKey: node.objectKey,
      content: encodeSource(new TextEncoder().encode(updatedText)),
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
