import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import {
  commentsSchema,
  createCommentThreadSchema,
  deleteCommentSchema,
  deleteCommentThreadSchema,
  replyToCommentThreadSchema,
  resolveCommentThreadSchema,
  updateCommentSchema,
} from "~/features/collaboration/comments/project-comments.schema";
import {
  createCommentThread,
  deleteComment,
  deleteCommentThread,
  listComments,
  replyToCommentThread,
  resolveCommentThread,
  updateComment,
} from "~/features/collaboration/comments/project-comments.server";
import { loginRedirect, readSession, requestEvent } from "~/lib/auth/session";
import { createEmailDelivery } from "~/lib/email/delivery";

async function commentSession(projectId: string) {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(`/project/${projectId}`);
  return { db: event.locals.web.db, userId: session.user.id };
}

export async function readComments(projectId: string) {
  "use server";
  const parsed = v.parse(commentsSchema, { projectId });
  return listComments({
    ...(await commentSession(parsed.projectId)),
    ...parsed,
  });
}

export const loadComments = query(readComments, "comments");

const commentActionSchema = v.variant("type", [
  v.object({ type: v.literal("create"), ...createCommentThreadSchema.entries }),
  v.object({ type: v.literal("reply"), ...replyToCommentThreadSchema.entries }),
  v.object({
    type: v.literal("resolve"),
    ...resolveCommentThreadSchema.entries,
  }),
  v.object({
    type: v.literal("remove-thread"),
    ...deleteCommentThreadSchema.entries,
  }),
  v.object({ type: v.literal("edit"), ...updateCommentSchema.entries }),
  v.object({
    type: v.literal("remove-comment"),
    ...deleteCommentSchema.entries,
  }),
]);

export type CommentAction = v.InferInput<typeof commentActionSchema>;
export type CommentSelection = Pick<
  v.InferInput<typeof createCommentThreadSchema>,
  "nodeId" | "anchorStart" | "anchorEnd" | "quote"
>;

export async function changeComment(input: CommentAction) {
  "use server";
  const data = v.parse(commentActionSchema, input);
  const session = await commentSession(data.projectId);
  const email = () =>
    createEmailDelivery(env.BACKGROUND, process.env.BETTER_AUTH_URL);
  switch (data.type) {
    case "create":
      return createCommentThread({ ...session, data, email: email() });
    case "reply":
      return replyToCommentThread({ ...session, data, email: email() });
    case "resolve":
      return resolveCommentThread({ ...session, data });
    case "remove-thread":
      return deleteCommentThread({ ...session, data });
    case "edit":
      return updateComment({ ...session, data, email: email() });
    case "remove-comment":
      return deleteComment({ ...session, data });
  }
}
