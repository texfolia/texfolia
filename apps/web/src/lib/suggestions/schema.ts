import * as v from "valibot";

import {
  maxAnchorContextLength,
  maxCommentBodyLength,
  maxQuoteLength,
} from "~/lib/review/types";

export const maxSuggestedTextLength = 16_000;

const uuidSchema = v.pipe(v.string(), v.uuid());
const optionalBodySchema = v.optional(
  v.pipe(v.string(), v.trim(), v.maxLength(maxCommentBodyLength)),
);

export const createSuggestionSchema = v.object({
  projectId: uuidSchema,
  nodeId: uuidSchema,
  body: optionalBodySchema,
  quote: v.pipe(v.string(), v.minLength(1), v.maxLength(maxQuoteLength)),
  suggestedText: v.pipe(v.string(), v.maxLength(maxSuggestedTextLength)),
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

export const reviewSuggestionSchema = v.object({
  projectId: uuidSchema,
  threadId: uuidSchema,
});
