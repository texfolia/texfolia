import * as v from "valibot";

import {
  commentKinds,
  commentStatuses,
  maxAnchorContextLength,
  maxCommentBodyLength,
  maxQuoteLength,
} from "~/lib/review/types";

export {
  commentKinds,
  commentStatuses,
  maxAnchorContextLength,
  maxCommentBodyLength,
  maxQuoteLength,
  type CommentKind,
  type CommentStatus,
  type ProjectCommentItem,
  type ProjectCommentThreadItem,
} from "~/lib/review/types";

const uuidSchema = v.pipe(v.string(), v.uuid());
const nonEmptyBodySchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "Comment cannot be empty"),
  v.maxLength(maxCommentBodyLength, "Comment is too long"),
);

export const listCommentThreadsSchema = v.object({
  projectId: uuidSchema,
  nodeId: v.optional(uuidSchema),
  kind: v.optional(v.picklist(commentKinds)),
  status: v.optional(v.picklist(commentStatuses)),
});

export const createCommentThreadSchema = v.object({
  projectId: uuidSchema,
  nodeId: uuidSchema,
  body: nonEmptyBodySchema,
  quote: v.optional(
    v.nullable(v.pipe(v.string(), v.maxLength(maxQuoteLength))),
  ),
  contextBefore: v.optional(
    v.nullable(v.pipe(v.string(), v.maxLength(maxAnchorContextLength))),
  ),
  contextAfter: v.optional(
    v.nullable(v.pipe(v.string(), v.maxLength(maxAnchorContextLength))),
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
});

export const replyToCommentThreadSchema = v.object({
  projectId: uuidSchema,
  threadId: uuidSchema,
  body: nonEmptyBodySchema,
});

export const resolveCommentThreadSchema = v.object({
  projectId: uuidSchema,
  threadId: uuidSchema,
  resolved: v.boolean(),
});

export const deleteCommentThreadSchema = v.object({
  projectId: uuidSchema,
  threadId: uuidSchema,
});

export const deleteCommentSchema = v.object({
  projectId: uuidSchema,
  commentId: uuidSchema,
});
