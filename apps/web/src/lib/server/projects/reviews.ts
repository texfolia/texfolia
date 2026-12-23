import type { S3Client } from "@aws-sdk/client-s3";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import {
  anchorContextRadius,
  anchorFromQuote,
  createAnchor,
} from "#lib/review/anchor.ts";
import {
  notifyCollaborationExternalWrite,
  notifyProjectReviewsChanged,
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
import { readNodeText, saveNodeContent } from "#lib/server/projects/tree.ts";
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
  { db, s3: sources, bindings }: App.Locals,
  access: ProjectAccess,
  actor: ReviewActor,
  operation: ReviewOperation,
  allowDraft = false,
) {
  const { action } = operation;
  const projectId = access.project.id;
  if (operation.projectId !== projectId) {
    return { ok: false as const, status: 404, error: "Project not found" };
  }
  if (action === "accept") {
    const accepted = await acceptTypedSuggestion(
      db,
      sources,
      access,
      actor,
      operation.threadId,
    );
    if (!accepted.ok) return accepted;
    await notifyCollaborationExternalWrite(
      bindings,
      projectId,
      accepted.nodeId,
      accepted.updatedText,
    );
    await notifyProjectReviewsChanged(bindings, projectId);
    return { ...accepted, action };
  }
  const result = await (async () => {
    switch (action) {
      case "comment":
      case "suggest":
        return createReviewThread(
          db,
          sources,
          access,
          actor,
          operation,
          allowDraft,
        );
      case "reply":
        return replyToReviewThread(db, access, actor, operation);
      case "delete":
        return deleteReviewThread(db, access, actor, operation.threadId);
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

  if (!result.ok) return result;
  await notifyProjectReviewsChanged(bindings, projectId);
  return { ...result, action };
}

async function assertTextNodeInProject(
  db: Db | Transaction,
  projectId: string,
  nodeId: string,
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
    )
    .limit(1);
  if (!node || node.kind !== "text") return null;
  return node;
}

async function createReviewThread(
  db: Db,
  sources: S3Client,
  access: ProjectAccess,
  actor: ReviewActor,
  operation: Extract<ReviewOperation, { action: "comment" | "suggest" }>,
  allowDraft: boolean,
): Promise<
  { ok: true; threadId: string } | { ok: false; status: number; error: string }
> {
  if (!canComment(access.role)) {
    return { ok: false, status: 403, error: "Review access required" };
  }
  const { body, action, projectId: _projectId, ...input } = operation;
  const projectId = access.project.id;
  const author = {
    authorId: actor.id,
    authorName: actor.name,
    createdByAgent: actor.agent ?? false,
  };

  return db.transaction(async (tx) => {
    const node = await assertTextNodeInProject(tx, projectId, input.nodeId);
    if (!node) {
      return { ok: false, status: 404, error: "Target file not found" };
    }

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
      const text = await readNodeText(sources, node.objectKey);
      if (
        fromOffset != null &&
        toOffset != null &&
        text.slice(fromOffset, toOffset) === quote
      ) {
        anchor = createAnchor(text, fromOffset, toOffset);
      } else if (
        allowDraft &&
        canWrite(access.role) &&
        fromOffset != null &&
        toOffset === fromOffset + quote.length &&
        startLine != null &&
        endLine != null &&
        endLine >= startLine &&
        contextBefore != null &&
        contextAfter != null
      ) {
        anchor = {
          quote,
          fromOffset,
          toOffset,
          startLine,
          endLine,
          contextBefore,
          contextAfter,
        };
      } else {
        const selection = anchorFromQuote(text, quote, startLine ?? undefined);
        if (!selection.ok) {
          return {
            ok: false,
            status: 409,
            error:
              selection.reason === "ambiguous"
                ? "The review quote matches multiple passages."
                : "The review quote no longer matches the file.",
          };
        }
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
    return { ok: true, threadId: thread.id };
  });
}

async function replyToReviewThread(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  { threadId, body }: Extract<ReviewOperation, { action: "reply" }>,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!canComment(access.role)) {
    return { ok: false, status: 403, error: "Commenting is not allowed" };
  }
  const [thread] = await db
    .select({ id: projectCommentThread.id })
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, access.project.id),
      ),
    )
    .limit(1);
  if (!thread) {
    return { ok: false, status: 404, error: "Thread not found" };
  }

  await db.insert(projectComment).values({
    threadId,
    projectId: access.project.id,
    body: body.trim(),
    authorId: actor.id,
    authorName: actor.name,
    createdByAgent: actor.agent ?? false,
  });
  return { ok: true };
}

async function updateReviewThreadStatus(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  threadId: string,
  nextStatus: "open" | "resolved" | "rejected",
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!canComment(access.role)) {
    return { ok: false, status: 403, error: "Not permitted" };
  }
  const [thread] = await db
    .select()
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, access.project.id),
      ),
    )
    .limit(1);
  if (!thread) {
    return { ok: false, status: 404, error: "Thread not found" };
  }

  if (nextStatus === "rejected" && thread.kind !== "suggestion") {
    return {
      ok: false,
      status: 400,
      error: "Only typed suggestions can be rejected",
    };
  }
  if (nextStatus === "rejected" && !canWrite(access.role)) {
    return {
      ok: false,
      status: 403,
      error: "Only editors can reject suggestions",
    };
  }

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
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, access.project.id),
      ),
    );

  return { ok: true };
}

async function deleteReviewThread(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  threadId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!canComment(access.role)) {
    return { ok: false, status: 403, error: "Not permitted" };
  }
  const [thread] = await db
    .select({
      id: projectCommentThread.id,
      authorId: projectCommentThread.authorId,
    })
    .from(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, access.project.id),
      ),
    )
    .limit(1);
  if (!thread) {
    return { ok: false, status: 404, error: "Thread not found" };
  }
  const isAuthor = actor.id !== null && thread.authorId === actor.id;
  if (!canWrite(access.role) && !isAuthor) {
    return {
      ok: false,
      status: 403,
      error: "Only editors or the thread author can delete this thread",
    };
  }

  await db
    .delete(projectCommentThread)
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, access.project.id),
      ),
    );
  return { ok: true };
}

/**
 * Applies a typed suggestion via a checked write to R2 + PostgreSQL and ONLY
 * marks the suggestion `"accepted"` after the write succeeds.
 */
async function acceptTypedSuggestion(
  db: Db,
  sources: S3Client,
  access: ProjectAccess,
  actor: ReviewActor,
  threadId: string,
): Promise<
  | { ok: true; nodeId: string; updatedText: string; objectKey: string }
  | { ok: false; status: number; error: string; reason?: string }
> {
  if (!canWrite(access.role)) {
    return {
      ok: false,
      status: 403,
      error: "Only editors can apply suggestions",
    };
  }

  return db.transaction(async (tx) => {
    const [thread] = await tx
      .select()
      .from(projectCommentThread)
      .where(
        and(
          eq(projectCommentThread.id, threadId),
          eq(projectCommentThread.projectId, access.project.id),
        ),
      )
      .limit(1)
      .for("update");
    if (!thread) {
      return { ok: false as const, status: 404, error: "Suggestion not found" };
    }
    if (thread.kind !== "suggestion" || thread.suggestedText === null) {
      return {
        ok: false as const,
        status: 400,
        error: "Only typed suggestions can be applied",
      };
    }
    if (thread.status !== "open") {
      return {
        ok: false as const,
        status: 409,
        error: `Suggestion is already ${thread.status}`,
      };
    }

    const node = await assertTextNodeInProject(
      tx,
      access.project.id,
      thread.nodeId,
    );
    if (!node) {
      return {
        ok: false as const,
        status: 404,
        error: "Target file no longer exists",
      };
    }

    const currentText = await readNodeText(sources, node.objectKey);
    const applied = applySuggestionReplacement(
      currentText,
      {
        quote: thread.quote,
        contextBefore: thread.contextBefore,
        contextAfter: thread.contextAfter,
        fromOffset: thread.fromOffset,
        toOffset: thread.toOffset,
      },
      thread.suggestedText,
    );

    if (!applied.ok) {
      return {
        ok: false as const,
        status: 409,
        reason: applied.reason,
        error:
          applied.reason === "ambiguous"
            ? "Suggestion matches multiple places in the file and cannot be safely applied"
            : "The original passage has changed since this suggestion was created",
      };
    }

    const writeResult = await saveNodeContent(
      tx,
      sources,
      access.project.id,
      node.id,
      applied.updatedText,
      "text/plain; charset=utf-8",
      {
        expectedObjectKey: node.objectKey,
      },
    );
    if (!writeResult.ok) {
      return {
        ok: false as const,
        status: writeResult.status,
        error: writeResult.error,
      };
    }

    // Only mark accepted AFTER the checked write succeeded.
    await tx
      .update(projectCommentThread)
      .set({
        status: "accepted",
        resolvedById: actor.id,
        resolvedByName: actor.name,
        resolvedAt: new Date(),
      })
      .where(
        and(
          eq(projectCommentThread.id, threadId),
          eq(projectCommentThread.projectId, access.project.id),
        ),
      );

    return {
      ok: true as const,
      nodeId: node.id,
      updatedText: applied.updatedText,
      objectKey: writeResult.objectKey,
    };
  });
}
