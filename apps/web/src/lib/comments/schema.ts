import * as v from "valibot";

export const commentKinds = ["comment", "suggestion"] as const;
export type CommentKind = (typeof commentKinds)[number];

export const commentStatuses = [
  "open",
  "resolved",
  "accepted",
  "rejected",
] as const;
export type CommentStatus = (typeof commentStatuses)[number];

export const maxCommentBodyLength = 8_000;
export const maxQuoteLength = 16_000;
export const maxSuggestedTextLength = 16_000;
export const maxAnchorContextLength = 120;

const uuidSchema = v.pipe(v.string(), v.uuid());
const nonEmptyBodySchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "Comment cannot be empty"),
  v.maxLength(maxCommentBodyLength, "Comment is too long"),
);
const optionalBodySchema = v.optional(
  v.pipe(v.string(), v.trim(), v.maxLength(maxCommentBodyLength)),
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
  kind: v.optional(v.picklist(commentKinds), "comment"),
  body: optionalBodySchema,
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
  suggestedText: v.optional(
    v.nullable(v.pipe(v.string(), v.maxLength(maxSuggestedTextLength))),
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

export const reviewSuggestionSchema = v.object({
  projectId: uuidSchema,
  threadId: uuidSchema,
});

export const deleteCommentThreadSchema = v.object({
  projectId: uuidSchema,
  threadId: uuidSchema,
});

export const deleteCommentSchema = v.object({
  projectId: uuidSchema,
  commentId: uuidSchema,
});

export type ProjectCommentItem = {
  id: string;
  threadId: string;
  authorId: string | null;
  authorName: string;
  createdByAgent: boolean;
  body: string;
  createdAt: number;
  updatedAt: number;
};

export type ProjectCommentThreadItem = {
  id: string;
  projectId: string;
  nodeId: string;
  path: string | null;
  kind: CommentKind;
  status: CommentStatus;
  quote: string | null;
  contextBefore: string | null;
  contextAfter: string | null;
  fromOffset: number | null;
  toOffset: number | null;
  startLine: number | null;
  endLine: number | null;
  suggestedText: string | null;
  authorId: string | null;
  authorName: string;
  createdByAgent: boolean;
  resolvedById: string | null;
  resolvedByName: string | null;
  resolvedAt: number | null;
  createdAt: number;
  updatedAt: number;
  comments: ProjectCommentItem[];
};
