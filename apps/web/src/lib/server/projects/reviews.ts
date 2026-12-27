import type { S3Client } from "@aws-sdk/client-s3";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import {
  anchorContextRadius,
  anchorFromQuote,
  createAnchor,
} from "#lib/review/anchor.ts";
import {
  announce,
  readDocument,
  reviseDocument,
} from "#lib/server/collaboration.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import {
  projectComment,
  projectCommentThread,
  projectNode,
} from "#lib/server/db/schema.ts";
import {
  canComment,
  canWrite,
  type ProjectAccess,
} from "#lib/server/projects/access.ts";
import type { Services } from "#lib/server/services.ts";
import { applySuggestionReplacement } from "#lib/suggestions/apply.ts";

export async function listProjectReviews(db: Db, projectId: string) {
  const [threads, comments] = await Promise.all([
    db
      .select()
      .from(projectCommentThread)
      .where(eq(projectCommentThread.projectId, projectId))
      .orderBy(
        desc(projectCommentThread.updatedAt),
        asc(projectCommentThread.id),
      ),
    db
      .select({
        id: projectComment.id,
        threadId: projectComment.threadId,
        authorName: projectComment.authorName,
        body: projectComment.body,
        createdAt: projectComment.createdAt,
      })
      .from(projectComment)
      .where(eq(projectComment.projectId, projectId))
      .orderBy(asc(projectComment.createdAt), asc(projectComment.id)),
  ]);
  const commentsByThread = new Map<
    string,
    {
      id: string;
      authorName: string;
      body: string;
      createdAt: string;
    }[]
  >();
  for (const { threadId, createdAt, ...comment } of comments) {
    const replies = commentsByThread.get(threadId) ?? [];
    replies.push({ ...comment, createdAt: createdAt.toISOString() });
    commentsByThread.set(threadId, replies);
  }

  return threads.map((t) => ({
    id: t.id,
    nodeId: t.nodeId,
    kind: t.kind,
    status: t.status,
    quote: t.quote,
    suggestedText: t.suggestedText,
    contextBefore: t.contextBefore,
    contextAfter: t.contextAfter,
    fromOffset: t.fromOffset,
    toOffset: t.toOffset,
    startLine: t.startLine,
    endLine: t.endLine,
    authorName: t.authorName,
    createdAt: t.createdAt.toISOString(),
    comments: commentsByThread.get(t.id) ?? [],
  }));
}

export interface ReviewActor {
  id: string | null;
  name: string;
  agent?: boolean;
}

const anchorFields = {
  quote: v.optional(v.nullable(v.string())),
  contextBefore: v.optional(
    v.nullable(v.pipe(v.string(), v.maxLength(anchorContextRadius))),
  ),
  contextAfter: v.optional(
    v.nullable(v.pipe(v.string(), v.maxLength(anchorContextRadius))),
  ),
  fromOffset: v.optional(
    v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0))),
  ),
  toOffset: v.optional(
    v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0))),
  ),
  startLine: v.optional(
    v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))),
  ),
  endLine: v.optional(
    v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))),
  ),
};
const body = v.pipe(v.string(), v.regex(/\S/), v.maxLength(10_000));
const id = v.pipe(v.string(), v.uuid());

export const reviewOperationSchema = v.variant("action", [
  v.object({
    ...anchorFields,
    projectId: id,
    action: v.literal("comment"),
    nodeId: id,
    body,
  }),
  v.object({
    ...anchorFields,
    projectId: id,
    action: v.literal("suggest"),
    nodeId: id,
    quote: v.pipe(v.string(), v.minLength(1)),
    suggestedText: v.string(),
    body: v.optional(v.pipe(v.string(), v.maxLength(10_000))),
  }),
  v.object({
    projectId: id,
    action: v.literal("reply"),
    threadId: id,
    body,
  }),
  v.object({
    projectId: id,
    action: v.picklist(["resolve", "reject", "reopen", "delete", "accept"]),
    threadId: id,
  }),
]);

type ReviewOperation = v.InferOutput<typeof reviewOperationSchema>;

export async function applyReviewOperation(
  { db, s3 }: Pick<Services, "db" | "s3">,
  access: ProjectAccess,
  actor: ReviewActor,
  operation: ReviewOperation,
) {
  const { action } = operation;
  const projectId = access.project.id;
  if (operation.projectId !== projectId)
    throw new RequestError(404, "Project not found");
  const result = await (() => {
    switch (action) {
      case "comment":
      case "suggest":
        return createReviewThread(db, s3, access, actor, operation);
      case "reply":
        return replyToReviewThread(db, access, actor, operation);
      case "delete":
        return deleteReviewThread(db, access, actor, operation.threadId);
      case "accept":
        return acceptTypedSuggestion(db, s3, access, actor, operation.threadId);
      case "resolve":
      case "reject":
      case "reopen":
        return updateReviewThreadStatus(
          db,
          access,
          actor,
          operation.threadId,
          action === "resolve"
            ? "resolved"
            : action === "reject"
              ? "rejected"
              : "open",
        );
    }
  })();
  await announce(projectId, "reviews-changed");
  return { ...result, action };
}

async function requireTextNode(
  db: Db | Transaction,
  projectId: string,
  nodeId: string,
  missing: string,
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
  if (node?.kind !== "text") throw new RequestError(404, missing);
  return node;
}

const threadIn = (access: ProjectAccess, threadId: string) =>
  and(
    eq(projectCommentThread.id, threadId),
    eq(projectCommentThread.projectId, access.project.id),
  );

async function requireThread(db: Db, access: ProjectAccess, threadId: string) {
  const [thread] = await db
    .select()
    .from(projectCommentThread)
    .where(threadIn(access, threadId));
  if (!thread) throw new RequestError(404, "Thread not found");
  return thread;
}

async function createReviewThread(
  db: Db,
  sources: S3Client,
  access: ProjectAccess,
  actor: ReviewActor,
  operation: Extract<ReviewOperation, { action: "comment" | "suggest" }>,
) {
  if (!canComment(access.role))
    throw new RequestError(403, "Review access required");
  const { body, action, projectId: _projectId, ...input } = operation;
  const projectId = access.project.id;
  const author = {
    authorId: actor.id,
    authorName: actor.name,
    createdByAgent: actor.agent ?? false,
  };

  return db.transaction(async (tx) => {
    const node = await requireTextNode(
      tx,
      projectId,
      input.nodeId,
      "Target file not found",
    );
    const {
      quote,
      fromOffset,
      toOffset,
      startLine,
      endLine,
      contextBefore,
      contextAfter,
      ...threadInput
    } = input;
    let anchor;
    if (quote) {
      const { text } = await readDocument(tx, sources, projectId, node);
      if (
        fromOffset != null &&
        toOffset != null &&
        text.slice(fromOffset, toOffset) === quote
      ) {
        anchor = createAnchor(text, fromOffset, toOffset);
      } else {
        const selection = anchorFromQuote(text, quote, startLine ?? undefined);
        if (!selection.ok)
          throw new RequestError(
            409,
            selection.reason === "ambiguous"
              ? "The review quote matches multiple passages."
              : "The review quote no longer matches the file.",
          );
        anchor = selection.anchor;
      }
    }
    const [thread] = await tx
      .insert(projectCommentThread)
      .values({
        ...threadInput,
        kind: action === "suggest" ? "suggestion" : "comment",
        startLine,
        endLine,
        ...anchor,
        ...author,
        projectId,
        status: "open",
      })
      .returning({ id: projectCommentThread.id });
    await tx.insert(projectComment).values({
      ...author,
      projectId,
      threadId: thread.id,
      body: body?.trim() || "Suggested edit",
    });
    return { threadId: thread.id };
  });
}

async function replyToReviewThread(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  { threadId, body }: Extract<ReviewOperation, { action: "reply" }>,
) {
  if (!canComment(access.role))
    throw new RequestError(403, "Commenting is not allowed");
  await requireThread(db, access, threadId);
  await db.insert(projectComment).values({
    threadId,
    projectId: access.project.id,
    body: body.trim(),
    authorId: actor.id,
    authorName: actor.name,
    createdByAgent: actor.agent ?? false,
  });
}

async function updateReviewThreadStatus(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  threadId: string,
  nextStatus: "open" | "resolved" | "rejected",
) {
  if (!canComment(access.role)) throw new RequestError(403, "Not permitted");
  const thread = await requireThread(db, access, threadId);
  if (nextStatus === "rejected" && thread.kind !== "suggestion")
    throw new RequestError(400, "Only typed suggestions can be rejected");
  if (nextStatus === "rejected" && !canWrite(access.role))
    throw new RequestError(403, "Only editors can reject suggestions");

  await db
    .update(projectCommentThread)
    .set(
      nextStatus === "open"
        ? {
            status: "open",
            resolvedById: null,
            resolvedByName: null,
            resolvedAt: null,
          }
        : {
            status: nextStatus,
            resolvedById: actor.id,
            resolvedByName: actor.name,
            resolvedAt: new Date(),
          },
    )
    .where(threadIn(access, threadId));
}

async function deleteReviewThread(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  threadId: string,
) {
  if (!canComment(access.role)) throw new RequestError(403, "Not permitted");
  const thread = await requireThread(db, access, threadId);
  const isAuthor = actor.id !== null && thread.authorId === actor.id;
  if (!canWrite(access.role) && !isAuthor)
    throw new RequestError(
      403,
      "Only editors or the thread author can delete this thread",
    );
  await db.delete(projectCommentThread).where(threadIn(access, threadId));
}

/**
 * Applies a typed suggestion to the live document, and marks it accepted only
 * once that edit was made.
 */
async function acceptTypedSuggestion(
  db: Db,
  sources: S3Client,
  access: ProjectAccess,
  actor: ReviewActor,
  threadId: string,
) {
  if (!canWrite(access.role))
    throw new RequestError(403, "Only editors can apply suggestions");

  return db.transaction(async (tx) => {
    const [thread] = await tx
      .select()
      .from(projectCommentThread)
      .where(threadIn(access, threadId))
      .for("update");
    if (!thread) throw new RequestError(404, "Suggestion not found");
    const { suggestedText } = thread;
    if (thread.kind !== "suggestion" || suggestedText === null)
      throw new RequestError(400, "Only typed suggestions can be applied");
    if (thread.status !== "open")
      throw new RequestError(409, `Suggestion is already ${thread.status}`);

    const node = await requireTextNode(
      tx,
      access.project.id,
      thread.nodeId,
      "Target file no longer exists",
    );
    const { revision, undo } = await reviseDocument(
      tx,
      sources,
      access.project.id,
      node,
      (text) => {
        const applied = applySuggestionReplacement(
          text,
          {
            quote: thread.quote,
            contextBefore: thread.contextBefore,
            contextAfter: thread.contextAfter,
            fromOffset: thread.fromOffset,
            toOffset: thread.toOffset,
          },
          suggestedText,
        );
        if (applied.ok) return applied.updatedText;
        throw new RequestError(
          409,
          applied.reason === "ambiguous"
            ? "Suggestion matches multiple places in the file and cannot be safely applied"
            : "The original passage has changed since this suggestion was created",
        );
      },
    );

    // Mark accepted only after the live edit succeeded.
    await tx
      .update(projectCommentThread)
      .set({
        status: "accepted",
        resolvedById: actor.id,
        resolvedByName: actor.name,
        resolvedAt: new Date(),
      })
      .where(threadIn(access, threadId));

    return { nodeId: node.id, revision, undo };
  });
}
