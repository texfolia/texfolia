import { and, asc, desc, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import type { Db } from "#lib/server/db/index.ts";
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
import type { ObjectBucket } from "#lib/server/storage.ts";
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

const optionalAnchorFields = {
  quote: v.optional(v.nullable(v.string())),
  contextBefore: v.optional(v.nullable(v.string())),
  contextAfter: v.optional(v.nullable(v.string())),
  fromOffset: v.optional(v.nullable(v.number())),
  toOffset: v.optional(v.nullable(v.number())),
  startLine: v.optional(v.nullable(v.number())),
  endLine: v.optional(v.nullable(v.number())),
};

export const createDiscussionSchema = v.object({
  nodeId: v.pipe(v.string(), v.minLength(1)),
  body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(10_000)),
  ...optionalAnchorFields,
});

export const createSuggestionSchema = v.object({
  nodeId: v.pipe(v.string(), v.minLength(1)),
  quote: v.pipe(v.string(), v.minLength(1)),
  suggestedText: v.string(),
  body: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(10_000))),
  contextBefore: v.optional(v.nullable(v.string())),
  contextAfter: v.optional(v.nullable(v.string())),
  fromOffset: v.optional(v.nullable(v.number())),
  toOffset: v.optional(v.nullable(v.number())),
  startLine: v.optional(v.nullable(v.number())),
  endLine: v.optional(v.nullable(v.number())),
});

export const replyReviewSchema = v.object({
  threadId: v.pipe(v.string(), v.minLength(1)),
  body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(10_000)),
});

async function assertTextNodeInProject(
  db: Db,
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

/**
 * Creates a review discussion thread (`kind = "comment"`). Kept strictly
 * separate from typed suggestions (`kind = "suggestion"`).
 */
export async function createReviewDiscussion(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  rawInput: unknown,
): Promise<
  { ok: true; threadId: string } | { ok: false; status: number; error: string }
> {
  if (!canComment(access.role)) {
    return { ok: false, status: 403, error: "Commenting is not allowed" };
  }
  const parsed = v.safeParse(createDiscussionSchema, rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.issues[0]?.message ?? "Invalid discussion payload",
    };
  }
  const input = parsed.output;
  const node = await assertTextNodeInProject(
    db,
    access.project.id,
    input.nodeId,
  );
  if (!node) {
    return { ok: false, status: 404, error: "Target file not found" };
  }

  const [thread] = await db
    .insert(projectCommentThread)
    .values({
      projectId: access.project.id,
      nodeId: input.nodeId,
      kind: "comment",
      status: "open",
      quote: input.quote ?? null,
      contextBefore: input.contextBefore ?? null,
      contextAfter: input.contextAfter ?? null,
      fromOffset: input.fromOffset ?? null,
      toOffset: input.toOffset ?? null,
      startLine: input.startLine ?? null,
      endLine: input.endLine ?? null,
      suggestedText: null,
      authorId: actor.id,
      authorName: actor.name,
      createdByAgent: actor.agent ?? false,
    })
    .returning();

  await db.insert(projectComment).values({
    threadId: thread.id,
    projectId: access.project.id,
    body: input.body,
    authorId: actor.id,
    authorName: actor.name,
    createdByAgent: actor.agent ?? false,
  });

  return { ok: true, threadId: thread.id };
}

/**
 * Creates a typed suggestion thread (`kind = "suggestion"`) with required
 * quote + `suggestedText` so it can be applied via a checked write.
 */
export async function createTypedSuggestion(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  rawInput: unknown,
): Promise<
  { ok: true; threadId: string } | { ok: false; status: number; error: string }
> {
  if (!canComment(access.role)) {
    return { ok: false, status: 403, error: "Suggesting edits is not allowed" };
  }
  const parsed = v.safeParse(createSuggestionSchema, rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.issues[0]?.message ?? "Invalid suggestion payload",
    };
  }
  const input = parsed.output;
  const node = await assertTextNodeInProject(
    db,
    access.project.id,
    input.nodeId,
  );
  if (!node) {
    return { ok: false, status: 404, error: "Target file not found" };
  }

  const [thread] = await db
    .insert(projectCommentThread)
    .values({
      projectId: access.project.id,
      nodeId: input.nodeId,
      kind: "suggestion",
      status: "open",
      quote: input.quote,
      contextBefore: input.contextBefore ?? null,
      contextAfter: input.contextAfter ?? null,
      fromOffset: input.fromOffset ?? null,
      toOffset: input.toOffset ?? null,
      startLine: input.startLine ?? null,
      endLine: input.endLine ?? null,
      suggestedText: input.suggestedText,
      authorId: actor.id,
      authorName: actor.name,
      createdByAgent: actor.agent ?? false,
    })
    .returning();

  const note = input.body?.trim() || "Suggested edit";
  await db.insert(projectComment).values({
    threadId: thread.id,
    projectId: access.project.id,
    body: note,
    authorId: actor.id,
    authorName: actor.name,
    createdByAgent: actor.agent ?? false,
  });

  return { ok: true, threadId: thread.id };
}

export async function replyToReviewThread(
  db: Db,
  access: ProjectAccess,
  actor: ReviewActor,
  rawInput: unknown,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!canComment(access.role)) {
    return { ok: false, status: 403, error: "Commenting is not allowed" };
  }
  const parsed = v.safeParse(replyReviewSchema, rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.issues[0]?.message ?? "Invalid reply payload",
    };
  }
  const { threadId, body } = parsed.output;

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
    body,
    authorId: actor.id,
    authorName: actor.name,
    createdByAgent: actor.agent ?? false,
  });
  return { ok: true };
}

export async function updateReviewThreadStatus(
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

export async function deleteReviewThread(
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
export async function acceptTypedSuggestion(
  db: Db,
  sources: ObjectBucket,
  access: ProjectAccess,
  actor: ReviewActor,
  threadId: string,
  opts: { onExternalWrite?: (nodeId: string, text: string) => void } = {},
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

  const result = await db.transaction(async (tx) => {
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
      tx as unknown as Db,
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
      tx as unknown as Db,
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
  if (result.ok) opts.onExternalWrite?.(result.nodeId, result.updatedText);
  return result;
}
