import type { Db } from "@texfolia/db";
import {
  projectComment,
  projectCommentMention,
  projectCommentThread,
  projectNode,
  user,
} from "@texfolia/db/schema";
import { and, asc, count, eq, inArray, isNull, max, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type * as v from "valibot";

import { notifyProjectCommentChanged } from "#/lib/builds/client";
import type { EmailDelivery } from "#/lib/email/delivery";
import {
  type AccessibleProjectPerson,
  listProjectAccessiblePeople,
  resolveProjectMentions,
} from "#/lib/mentions/people.server";
import {
  extractMentionedUserIds,
  mentionExcerpt,
  type ResolvedMention,
  sanitizeUnauthorizedMentions,
} from "#/lib/mentions/tokens";
import {
  deliverQueuedEmails,
  recordMentionNotifications,
} from "#/lib/notifications/notifications.server";
import type { ProjectTransaction } from "#/lib/projects/access";
import {
  lockProject,
  requireProjectAccess,
  shareLinkIdOf,
} from "#/lib/projects/access";
import { projectPaths } from "#/lib/projects/paths";

import { decodeCommentPosition } from "./anchor";
import {
  commentQuote,
  type createCommentThreadSchema,
  type deleteCommentSchema,
  type deleteCommentThreadSchema,
  maxCommentThreads,
  maxThreadComments,
  type replyToCommentThreadSchema,
  type resolveCommentThreadSchema,
  type updateCommentSchema,
} from "./project-comments.schema";

// Google Docs rules: viewers read comments; commenters also add, reply, resolve
// and reopen any thread, and edit or delete their own comments; editors also
// delete anyone's. Anonymous share-link guests have no account, so they can
// neither read nor write comments.
async function lockForComments(
  tx: ProjectTransaction,
  projectId: string,
  userId: string,
) {
  if (shareLinkIdOf(userId) !== null) throw new Error("Project not found");
  const found = await lockProject({ tx, projectId, userId, access: "read" });
  if (!found.canComment)
    throw new Error("You can only view comments on this project.");
  return found;
}

// Reading takes no locks, so it never waits behind a save.
function checkCommentReader(db: Db, projectId: string, userId: string) {
  if (shareLinkIdOf(userId) !== null) throw new Error("Project not found");
  return lockProject({
    tx: db,
    projectId,
    userId,
    access: "read",
    lock: "none",
  });
}

// Mentions need the people who can see the project; most comments have none.
function mentionablePeople(
  tx: ProjectTransaction,
  found: Parameters<typeof listProjectAccessiblePeople>[1],
  body: string,
) {
  return extractMentionedUserIds(body).length
    ? listProjectAccessiblePeople(tx, found)
    : Promise.resolve(new Map<string, AccessibleProjectPerson>());
}

// Threads on deleted files are hidden and cannot change. The row lock
// serializes concurrent changes to one thread.
async function lockThread(
  tx: ProjectTransaction,
  projectId: string,
  threadId: string,
) {
  const [thread] = await tx
    .select({
      id: projectCommentThread.id,
      createdBy: projectCommentThread.createdBy,
    })
    .from(projectCommentThread)
    .innerJoin(projectNode, eq(projectNode.id, projectCommentThread.nodeId))
    .where(
      and(
        eq(projectCommentThread.id, threadId),
        eq(projectCommentThread.projectId, projectId),
        isNull(projectNode.deletedAt),
      ),
    )
    .for("update", { of: projectCommentThread });
  if (!thread) throw new Error("Comment not found");
  return thread;
}

function touchThread(tx: ProjectTransaction, threadId: string) {
  return tx
    .update(projectCommentThread)
    .set({ updatedAt: sql`now()` })
    .where(eq(projectCommentThread.id, threadId));
}

// Locks a comment written by `authorId`, or by anyone when it is null; other
// people's comments are not found.
async function lockComment(
  tx: ProjectTransaction,
  projectId: string,
  commentId: string,
  authorId: string | null,
) {
  const [found] = await tx
    .select({ threadId: projectComment.threadId })
    .from(projectComment)
    .where(
      and(
        eq(projectComment.id, commentId),
        authorId === null ? undefined : eq(projectComment.authorId, authorId),
      ),
    );
  if (!found) throw new Error("Comment not found");
  await lockThread(tx, projectId, found.threadId);
  return found;
}

async function loadCommentThreads(
  tx: ProjectTransaction | Db,
  found: Awaited<ReturnType<typeof checkCommentReader>>,
  projectId: string,
  threadId?: string,
) {
  const resolver = alias(user, "resolver");
  const threads = await tx
    .select({
      id: projectCommentThread.id,
      nodeId: projectCommentThread.nodeId,
      anchorStart: projectCommentThread.anchorStart,
      anchorEnd: projectCommentThread.anchorEnd,
      quote: projectCommentThread.quote,
      createdBy: projectCommentThread.createdBy,
      createdAt: projectCommentThread.createdAt,
      resolvedAt: projectCommentThread.resolvedAt,
      resolvedByName: resolver.name,
    })
    .from(projectCommentThread)
    .innerJoin(projectNode, eq(projectNode.id, projectCommentThread.nodeId))
    .leftJoin(resolver, eq(resolver.id, projectCommentThread.resolvedBy))
    .where(
      and(
        threadId ? eq(projectCommentThread.id, threadId) : undefined,
        eq(projectCommentThread.projectId, projectId),
        isNull(projectNode.deletedAt),
      ),
    )
    .orderBy(asc(projectCommentThread.createdAt));
  if (!threads.length)
    return { threads: [], mentions: {} as Record<string, ResolvedMention> };
  const comments = await tx
    .select({
      id: projectComment.id,
      threadId: projectComment.threadId,
      authorId: projectComment.authorId,
      authorName: user.name,
      authorImage: user.image,
      body: projectComment.body,
      createdAt: projectComment.createdAt,
      editedAt: projectComment.editedAt,
    })
    .from(projectComment)
    .innerJoin(user, eq(user.id, projectComment.authorId))
    .where(
      inArray(
        projectComment.threadId,
        threads.map((thread) => thread.id),
      ),
    )
    .orderBy(asc(projectComment.createdAt), asc(projectComment.id));
  const mentionedIds = new Set<string>();
  for (const comment of comments) {
    for (const id of extractMentionedUserIds(comment.body))
      mentionedIds.add(id);
  }
  if (!threadId && comments.length) {
    const storedMentions = await tx
      .select({ mentionedUserId: projectCommentMention.mentionedUserId })
      .from(projectCommentMention)
      .where(
        inArray(
          projectCommentMention.commentId,
          comments.map((comment) => comment.id),
        ),
      );
    for (const row of storedMentions) mentionedIds.add(row.mentionedUserId);
  }
  const mentions = await resolveProjectMentions(tx, found, [...mentionedIds]);
  const byThread = new Map<string, typeof comments>();
  for (const comment of comments) {
    const items = byThread.get(comment.threadId);
    if (items) items.push(comment);
    else byThread.set(comment.threadId, [comment]);
  }
  return {
    mentions,
    threads: threads.flatMap((thread) => {
      const items = byThread.get(thread.id);
      return items ? [{ ...thread, comments: items }] : [];
    }),
  };
}

async function storeCommentMentions({
  tx,
  actorId,
  projectId,
  projectName,
  threadId,
  commentId,
  recipientIds,
  accessiblePeople,
  sanitizedBody,
  email,
}: {
  tx: ProjectTransaction;
  actorId: string;
  projectId: string;
  projectName: string;
  threadId: string;
  commentId: string;
  recipientIds: string[];
  accessiblePeople: Awaited<ReturnType<typeof listProjectAccessiblePeople>>;
  sanitizedBody: string;
  email?: EmailDelivery;
}) {
  if (!recipientIds.length) return [];
  await tx
    .insert(projectCommentMention)
    .values(
      recipientIds.map((mentionedUserId) => ({ commentId, mentionedUserId })),
    )
    .onConflictDoNothing();
  return recordMentionNotifications({
    tx,
    actorId,
    projectId,
    projectName,
    kind: "comment_mention",
    threadId,
    commentId,
    recipientIds,
    accessiblePeople,
    excerpt: mentionExcerpt(
      sanitizedBody,
      (id, fallback) => accessiblePeople.get(id)?.name ?? fallback,
    ),
    emailBaseURL: email?.baseURL,
  });
}

export async function listComments({
  db,
  userId,
  projectId,
}: {
  db: Db;
  userId: string;
  projectId: string;
}) {
  const found = await checkCommentReader(db, projectId, userId);
  const { threads, mentions } = await loadCommentThreads(db, found, projectId);
  return {
    userId,
    canComment: found.canComment,
    canModerate: found.canWrite,
    mentions,
    threads,
  };
}

async function commentFilePaths(db: Db, projectId: string) {
  const nodes = await db.query.projectNode.findMany({
    columns: { id: true, parentId: true, name: true, kind: true },
    where: { projectId, deletedAt: { isNull: true } },
  });
  return { nodes, paths: projectPaths(nodes) };
}

export async function listCommentsWithPaths({
  db,
  userId,
  projectId,
  includeResolved = false,
}: Parameters<typeof listComments>[0] & { includeResolved?: boolean }) {
  const result = await listComments({ db, userId, projectId });
  const { paths } = await commentFilePaths(db, projectId);
  return {
    ...result,
    threads: result.threads
      .filter((thread) => includeResolved || !thread.resolvedAt)
      .map((thread) => ({ ...thread, path: paths.get(thread.nodeId) ?? null })),
  };
}

export async function commentOnPassage({
  db,
  collaboration,
  projectId,
  userId,
  path,
  quote,
  body,
  email,
}: {
  db: Db;
  collaboration: Env["COLLABORATION"];
  projectId: string;
  userId: string;
  path: string;
  quote: string;
  body: string;
  email?: EmailDelivery;
}) {
  await requireProjectAccess({ tx: db, projectId, userId, access: "comment" });
  const { nodes, paths } = await commentFilePaths(db, projectId);
  const node = nodes.find(
    (node) => node.kind === "text" && paths.get(node.id) === path,
  );
  if (!node) throw new Error("Text file not found.");
  const anchor = await collaboration.getByName(projectId).commentAnchor({
    projectId,
    nodeId: node.id,
    userId,
    quote,
  });
  return createCommentThread({
    db,
    userId,
    data: {
      projectId,
      nodeId: node.id,
      ...anchor,
      quote: commentQuote(quote),
      body,
    },
    email,
  });
}

type CommentThreads = Awaited<ReturnType<typeof listComments>>;
export type CommentThread = CommentThreads["threads"][number];

export async function getCommentThread({
  db,
  userId,
  projectId,
  threadId,
}: {
  db: Db;
  userId: string;
  projectId: string;
  threadId: string;
}): Promise<{
  userId: string;
  canComment: boolean;
  canModerate: boolean;
  mentions: Record<string, ResolvedMention>;
  thread: CommentThread | null;
}> {
  const found = await checkCommentReader(db, projectId, userId);
  const { threads, mentions } = await loadCommentThreads(
    db,
    found,
    projectId,
    threadId,
  );
  return {
    userId,
    canComment: found.canComment,
    canModerate: found.canWrite,
    mentions,
    thread: threads[0] ?? null,
  };
}

// A version of the project's comments for the workspace metadata poll. Every
// change bumps a thread's updatedAt or changes the thread count. It also
// changes with whether the viewer may comment, so the panel reloads when
// their role does.
export async function commentsVersion(
  tx: ProjectTransaction | Db,
  projectId: string,
  canComment: boolean,
) {
  const [row] = await tx
    .select({
      threads: count(),
      updatedAt: max(projectCommentThread.updatedAt),
    })
    .from(projectCommentThread)
    .where(eq(projectCommentThread.projectId, projectId));
  return `${row?.threads ?? 0}:${row?.updatedAt?.getTime() ?? 0}:${canComment ? "c" : "v"}`;
}

export async function createCommentThread({
  db,
  userId,
  data,
  email,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof createCommentThreadSchema>;
  email?: EmailDelivery;
}) {
  if (
    !decodeCommentPosition(data.anchorStart) ||
    !decodeCommentPosition(data.anchorEnd)
  )
    throw new Error("The comment range is invalid. Select the text again.");
  const { threadId, emails } = await db.transaction(async (tx) => {
    const found = await lockForComments(tx, data.projectId, userId);
    const [node] = await tx
      .select({ id: projectNode.id })
      .from(projectNode)
      .where(
        and(
          eq(projectNode.id, data.nodeId),
          eq(projectNode.projectId, data.projectId),
          eq(projectNode.kind, "text"),
          isNull(projectNode.deletedAt),
        ),
      );
    if (!node) throw new Error("File not found");
    // Commenters hold the project lock in shared mode, so it does not
    // serialize the count.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`comment-threads:${data.projectId}`}, 0))`,
    );
    const [existing] = await tx
      .select({ count: count() })
      .from(projectCommentThread)
      .where(eq(projectCommentThread.projectId, data.projectId));
    if ((existing?.count ?? 0) >= maxCommentThreads)
      throw new Error(
        `A project can have at most ${maxCommentThreads} comment threads. Delete resolved threads first.`,
      );
    const accessiblePeople = await mentionablePeople(tx, found, data.body);
    const allowedIds = new Set(accessiblePeople.keys());
    const sanitizedBody = sanitizeUnauthorizedMentions(data.body, allowedIds);
    const mentionedIds = extractMentionedUserIds(sanitizedBody);

    const [thread] = await tx
      .insert(projectCommentThread)
      .values({
        projectId: data.projectId,
        nodeId: data.nodeId,
        anchorStart: data.anchorStart,
        anchorEnd: data.anchorEnd,
        quote: data.quote,
        createdBy: userId,
      })
      .returning({ id: projectCommentThread.id });
    if (!thread) throw new Error("Comment could not be created.");
    const [comment] = await tx
      .insert(projectComment)
      .values({ threadId: thread.id, authorId: userId, body: sanitizedBody })
      .returning({ id: projectComment.id });
    const queuedEmails = comment
      ? await storeCommentMentions({
          tx,
          actorId: userId,
          projectId: data.projectId,
          projectName: found.name,
          threadId: thread.id,
          commentId: comment.id,
          recipientIds: mentionedIds,
          accessiblePeople,
          sanitizedBody,
          email,
        })
      : [];
    return { threadId: thread.id, emails: queuedEmails };
  });
  await deliverQueuedEmails(email, emails);
  await notifyProjectCommentChanged(data.projectId, threadId);
  return { threadId };
}

export async function replyToCommentThread({
  db,
  userId,
  data,
  email,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof replyToCommentThreadSchema>;
  email?: EmailDelivery;
}) {
  const { commentId, emails } = await db.transaction(async (tx) => {
    const found = await lockForComments(tx, data.projectId, userId);
    await lockThread(tx, data.projectId, data.threadId);
    const [existing] = await tx
      .select({ count: count() })
      .from(projectComment)
      .where(eq(projectComment.threadId, data.threadId));
    if ((existing?.count ?? 0) >= maxThreadComments)
      throw new Error(
        `A thread can have at most ${maxThreadComments} comments. Start a new thread.`,
      );
    const accessiblePeople = await mentionablePeople(tx, found, data.body);
    const allowedIds = new Set(accessiblePeople.keys());
    const sanitizedBody = sanitizeUnauthorizedMentions(data.body, allowedIds);
    const mentionedIds = extractMentionedUserIds(sanitizedBody);

    const [comment] = await tx
      .insert(projectComment)
      .values({
        threadId: data.threadId,
        authorId: userId,
        body: sanitizedBody,
      })
      .returning({ id: projectComment.id });
    await tx
      .update(projectCommentThread)
      .set({ resolvedAt: null, resolvedBy: null, updatedAt: sql`now()` })
      .where(eq(projectCommentThread.id, data.threadId));
    const queuedEmails = comment
      ? await storeCommentMentions({
          tx,
          actorId: userId,
          projectId: data.projectId,
          projectName: found.name,
          threadId: data.threadId,
          commentId: comment.id,
          recipientIds: mentionedIds,
          accessiblePeople,
          sanitizedBody,
          email,
        })
      : [];
    return { commentId: comment?.id, emails: queuedEmails };
  });
  await deliverQueuedEmails(email, emails);
  await notifyProjectCommentChanged(data.projectId, data.threadId);
  return { commentId };
}

export async function resolveCommentThread({
  db,
  userId,
  data,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof resolveCommentThreadSchema>;
}) {
  await db.transaction(async (tx) => {
    await lockForComments(tx, data.projectId, userId);
    await lockThread(tx, data.projectId, data.threadId);
    await tx
      .update(projectCommentThread)
      .set(
        data.resolved
          ? {
              resolvedAt: sql`now()`,
              resolvedBy: userId,
              updatedAt: sql`now()`,
            }
          : { resolvedAt: null, resolvedBy: null, updatedAt: sql`now()` },
      )
      .where(eq(projectCommentThread.id, data.threadId));
  });
  await notifyProjectCommentChanged(data.projectId, data.threadId);
}

// The thread's author, if they can still comment, and project editors can
// delete a whole thread.
export async function deleteCommentThread({
  db,
  userId,
  data,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof deleteCommentThreadSchema>;
}) {
  await db.transaction(async (tx) => {
    const { canWrite } = await lockForComments(tx, data.projectId, userId);
    const thread = await lockThread(tx, data.projectId, data.threadId);
    if (!canWrite && thread.createdBy !== userId)
      throw new Error("Only the thread's author or an editor can delete it.");
    await tx
      .delete(projectCommentThread)
      .where(eq(projectCommentThread.id, data.threadId));
  });
  await notifyProjectCommentChanged(data.projectId, data.threadId);
}

export async function updateComment({
  db,
  userId,
  data,
  email,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof updateCommentSchema>;
  email?: EmailDelivery;
}) {
  const { threadId, emails } = await db.transaction(async (tx) => {
    const found = await lockForComments(tx, data.projectId, userId);
    const { threadId } = await lockComment(
      tx,
      data.projectId,
      data.commentId,
      userId,
    );
    const existingRows = await tx
      .select({ mentionedUserId: projectCommentMention.mentionedUserId })
      .from(projectCommentMention)
      .where(eq(projectCommentMention.commentId, data.commentId));
    const existingIds = new Set(existingRows.map((row) => row.mentionedUserId));

    const accessiblePeople = await mentionablePeople(tx, found, data.body);
    // Keep previously stored historical mentions intact on edits, while
    // dropping any newly introduced unauthorized mention IDs.
    const allowedForStorage = new Set([
      ...accessiblePeople.keys(),
      ...existingIds,
    ]);
    const sanitizedBody = sanitizeUnauthorizedMentions(
      data.body,
      allowedForStorage,
    );
    const mentionedIds = extractMentionedUserIds(sanitizedBody);
    const mentionedSet = new Set(mentionedIds);

    const added = mentionedIds.filter(
      (id) => !existingIds.has(id) && accessiblePeople.has(id),
    );
    const removed = [...existingIds].filter((id) => !mentionedSet.has(id));

    await tx
      .update(projectComment)
      .set({ body: sanitizedBody, editedAt: sql`now()` })
      .where(eq(projectComment.id, data.commentId));
    if (removed.length) {
      await tx
        .delete(projectCommentMention)
        .where(
          and(
            eq(projectCommentMention.commentId, data.commentId),
            inArray(projectCommentMention.mentionedUserId, removed),
          ),
        );
    }
    await touchThread(tx, threadId);

    const queuedEmails = await storeCommentMentions({
      tx,
      actorId: userId,
      projectId: data.projectId,
      projectName: found.name,
      threadId,
      commentId: data.commentId,
      recipientIds: added,
      accessiblePeople,
      sanitizedBody,
      email,
    });
    return { threadId, emails: queuedEmails };
  });
  await deliverQueuedEmails(email, emails);
  await notifyProjectCommentChanged(data.projectId, threadId);
}

// Authors delete their own comments, and editors anyone's. Deleting a thread's
// last comment deletes the thread.
export async function deleteComment({
  db,
  userId,
  data,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof deleteCommentSchema>;
}) {
  const threadId = await db.transaction(async (tx) => {
    const { canWrite } = await lockForComments(tx, data.projectId, userId);
    const { threadId } = await lockComment(
      tx,
      data.projectId,
      data.commentId,
      canWrite ? null : userId,
    );
    await tx
      .delete(projectComment)
      .where(eq(projectComment.id, data.commentId));
    const [remaining] = await tx
      .select({ count: count() })
      .from(projectComment)
      .where(eq(projectComment.threadId, threadId));
    if (remaining?.count) await touchThread(tx, threadId);
    else
      await tx
        .delete(projectCommentThread)
        .where(eq(projectCommentThread.id, threadId));
    return threadId;
  });
  await notifyProjectCommentChanged(data.projectId, threadId);
}
