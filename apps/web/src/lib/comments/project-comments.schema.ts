import * as v from "valibot";

export const maxCommentLength = 10_000;
export const maxCommentQuoteLength = 1_000;
export const maxCommentThreads = 2_000;
export const maxThreadComments = 200;

// An encoded Yjs relative position is a few varints; 256 base64 characters is
// far more than any valid one needs.
const anchorSchema = v.pipe(
  v.string(),
  v.base64(),
  v.minLength(4),
  v.maxLength(256),
);
const bodySchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "Write a comment first."),
  v.maxLength(
    maxCommentLength,
    `Comments can be at most ${maxCommentLength} characters.`,
  ),
);

export const commentsSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
});
export const commentThreadSchema = v.object({
  ...commentsSchema.entries,
  threadId: v.pipe(v.string(), v.uuid()),
});
export const createCommentThreadSchema = v.object({
  ...commentsSchema.entries,
  nodeId: v.pipe(v.string(), v.uuid()),
  anchorStart: anchorSchema,
  anchorEnd: anchorSchema,
  quote: v.pipe(v.string(), v.maxLength(maxCommentQuoteLength)),
  body: bodySchema,
});
export const replyToCommentThreadSchema = v.object({
  ...commentsSchema.entries,
  threadId: v.pipe(v.string(), v.uuid()),
  body: bodySchema,
});
export const resolveCommentThreadSchema = v.object({
  ...commentsSchema.entries,
  threadId: v.pipe(v.string(), v.uuid()),
  resolved: v.boolean(),
});
export const deleteCommentThreadSchema = v.object({
  ...commentsSchema.entries,
  threadId: v.pipe(v.string(), v.uuid()),
});
export const updateCommentSchema = v.object({
  ...commentsSchema.entries,
  commentId: v.pipe(v.string(), v.uuid()),
  body: bodySchema,
});
export const deleteCommentSchema = v.object({
  ...commentsSchema.entries,
  commentId: v.pipe(v.string(), v.uuid()),
});

// Truncates the selected text stored with a new thread.
export function commentQuote(text: string) {
  return text.length > maxCommentQuoteLength
    ? `${text.slice(0, maxCommentQuoteLength - 1)}…`
    : text;
}
