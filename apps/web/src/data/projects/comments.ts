import { env } from "cloudflare:workers";
import * as v from "valibot";

import {
  createCommentThread,
  deleteComment,
  deleteCommentThread,
  listCommentThreads,
  replyToCommentThread,
  resolveCommentThread,
} from "~/data/projects/comments.server";
import { requireSession } from "~/lib/auth/session";
import {
  createCommentThreadSchema,
  deleteCommentSchema,
  deleteCommentThreadSchema,
  listCommentThreadsSchema,
  replyToCommentThreadSchema,
  resolveCommentThreadSchema,
} from "~/lib/comments/schema";
import { withBuckets } from "~/lib/storage/buckets";

export type ListCommentThreadsInput = v.InferInput<
  typeof listCommentThreadsSchema
>;
export type CreateCommentThreadInput = v.InferInput<
  typeof createCommentThreadSchema
>;
export type ReplyToCommentThreadInput = v.InferInput<
  typeof replyToCommentThreadSchema
>;
export type ResolveCommentThreadInput = v.InferInput<
  typeof resolveCommentThreadSchema
>;
export type DeleteCommentThreadInput = v.InferInput<
  typeof deleteCommentThreadSchema
>;
export type DeleteCommentInput = v.InferInput<typeof deleteCommentSchema>;

export async function readProjectCommentThreads(
  input: ListCommentThreadsInput,
) {
  "use server";
  const data = v.parse(listCommentThreadsSchema, input);
  const { db, userId } = await requireSession(`/project/${data.projectId}`);
  return listCommentThreads({
    db,
    projectId: data.projectId,
    userId,
    nodeId: data.nodeId,
    kind: data.kind,
    status: data.status,
  });
}

export async function createProjectCommentThread(
  input: CreateCommentThreadInput,
) {
  "use server";
  const data = v.parse(createCommentThreadSchema, input);
  const { db, userId, user } = await requireSession(
    `/project/${data.projectId}`,
  );
  return createCommentThread({
    db,
    projectId: data.projectId,
    userId,
    authorName: user.name || user.email,
    nodeId: data.nodeId,
    body: data.body,
    quote: data.quote,
    contextBefore: data.contextBefore,
    contextAfter: data.contextAfter,
    fromOffset: data.fromOffset,
    toOffset: data.toOffset,
    startLine: data.startLine,
    endLine: data.endLine,
    bucket: withBuckets(env).SOURCES,
    collaboration: env.COLLABORATION,
  });
}

export async function replyProjectCommentThread(
  input: ReplyToCommentThreadInput,
) {
  "use server";
  const data = v.parse(replyToCommentThreadSchema, input);
  const { db, userId, user } = await requireSession(
    `/project/${data.projectId}`,
  );
  return replyToCommentThread({
    db,
    projectId: data.projectId,
    userId,
    authorName: user.name || user.email,
    threadId: data.threadId,
    body: data.body,
    collaboration: env.COLLABORATION,
  });
}

export async function resolveProjectCommentThread(
  input: ResolveCommentThreadInput,
) {
  "use server";
  const data = v.parse(resolveCommentThreadSchema, input);
  const { db, userId, user } = await requireSession(
    `/project/${data.projectId}`,
  );
  return resolveCommentThread({
    db,
    projectId: data.projectId,
    userId,
    actorName: user.name || user.email,
    threadId: data.threadId,
    resolved: data.resolved,
    collaboration: env.COLLABORATION,
  });
}

export async function removeProjectCommentThread(
  input: DeleteCommentThreadInput,
) {
  "use server";
  const data = v.parse(deleteCommentThreadSchema, input);
  const { db, userId } = await requireSession(`/project/${data.projectId}`);
  await deleteCommentThread({
    db,
    projectId: data.projectId,
    userId,
    threadId: data.threadId,
    collaboration: env.COLLABORATION,
  });
}

export async function removeProjectComment(input: DeleteCommentInput) {
  "use server";
  const data = v.parse(deleteCommentSchema, input);
  const { db, userId } = await requireSession(`/project/${data.projectId}`);
  await deleteComment({
    db,
    projectId: data.projectId,
    userId,
    commentId: data.commentId,
    collaboration: env.COLLABORATION,
  });
}
