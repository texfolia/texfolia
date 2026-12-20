import { and, asc, eq, isNull } from "drizzle-orm";

import type { Db } from "~/db";
import { projectComment, projectCommentThread, projectNode } from "~/db/schema";
import { encodeReviewEvent } from "~/lib/collaboration/protocol";
import { projectNodePaths } from "~/lib/projects/paths";
import { anchorFromQuote } from "~/lib/review/anchor";
import type {
  ProjectCommentItem,
  ProjectCommentThreadItem,
} from "~/lib/review/types";

import { liveNodes } from "./metadata.server";

export type SourceBucket = Env["SOURCES"];
export type CollaborationNamespace = Env["COLLABORATION"];

export async function notifyReviewChanged(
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

export function serializeComment(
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

export function serializeThread(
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

export async function loadThreadItem(
  db: Db,
  projectId: string,
  threadRow: typeof projectCommentThread.$inferSelect,
): Promise<ProjectCommentThreadItem> {
  const [nodes, replies] = await Promise.all([
    liveNodes(db, projectId),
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

export async function requireReviewableTextNode(
  db: Db,
  projectId: string,
  nodeId: string,
  missingMessage = "Only text files can have comments or suggestions.",
) {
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
  if (!node || node.kind !== "text") throw new Error(missingMessage);
  return node;
}

export async function resolveNormalizedAnchor({
  node,
  bucket,
  quote,
  contextBefore,
  contextAfter,
  fromOffset,
  toOffset,
  startLine,
  endLine,
  requireQuoteMatch,
}: {
  node: typeof projectNode.$inferSelect;
  bucket?: SourceBucket;
  quote?: string | null;
  contextBefore?: string | null;
  contextAfter?: string | null;
  fromOffset?: number | null;
  toOffset?: number | null;
  startLine?: number | null;
  endLine?: number | null;
  requireQuoteMatch: boolean;
}) {
  let finalQuote = quote ?? null;
  let finalContextBefore = contextBefore ?? null;
  let finalContextAfter = contextAfter ?? null;
  let finalFrom = fromOffset ?? null;
  let finalTo = toOffset ?? null;
  let finalStartLine = startLine ?? null;
  let finalEndLine = endLine ?? null;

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
      if (requireQuoteMatch) {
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

  return {
    quote: finalQuote,
    contextBefore: finalContextBefore,
    contextAfter: finalContextAfter,
    fromOffset: finalFrom,
    toOffset: finalTo,
    startLine: finalStartLine,
    endLine: finalEndLine,
  };
}

export async function findReviewThread(
  db: Db,
  projectId: string,
  threadId: string,
) {
  const [thread] = await db
    .select()
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, projectId),
      ),
    );
  return thread;
}

type NewThread = Awaited<ReturnType<typeof resolveNormalizedAnchor>> & {
  projectId: string;
  nodeId: string;
  authorId: string;
  authorName: string;
  createdByAgent: boolean;
} & (
    | { kind: "comment"; suggestedText: null }
    | { kind: "suggestion"; suggestedText: string }
  );

export async function insertReviewThread(
  db: Db,
  values: NewThread,
  body: string,
  collaboration?: CollaborationNamespace,
) {
  const { projectId, nodeId, authorId, authorName, createdByAgent } = values;
  const created = await db.transaction(async (tx) => {
    const [thread] = await tx
      .insert(projectCommentThread)
      .values({ ...values, status: "open" })
      .returning();
    if (!thread)
      throw new Error(
        values.kind === "comment"
          ? "Failed to create comment thread."
          : "Failed to create suggestion.",
      );
    if (body)
      await tx.insert(projectComment).values({
        threadId: thread.id,
        projectId,
        authorId,
        authorName,
        createdByAgent,
        body,
      });
    return thread;
  });
  await notifyReviewChanged(collaboration, projectId, nodeId);
  return loadThreadItem(db, projectId, created);
}
