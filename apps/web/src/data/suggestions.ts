import { env } from "cloudflare:workers";
import * as v from "valibot";

import { acceptSuggestion } from "~/data/apply-suggestion.server";
import { requireSession } from "~/lib/auth/session";
import {
  createSuggestionSchema,
  reviewSuggestionSchema,
} from "~/lib/suggestions/schema";
import { withBuckets } from "~/server/storage/buckets";

import { createSuggestion, rejectSuggestion } from "./suggestions.server";

export type CreateSuggestionInput = v.InferInput<typeof createSuggestionSchema>;
export type ReviewSuggestionInput = v.InferInput<typeof reviewSuggestionSchema>;

export async function createProjectSuggestion(input: CreateSuggestionInput) {
  "use server";
  const data = v.parse(createSuggestionSchema, input);
  const { db, userId, user } = await requireSession(
    `/project/${data.projectId}`,
  );
  return createSuggestion({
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
    suggestedText: data.suggestedText,
    bucket: withBuckets(env).SOURCES,
    collaboration: env.COLLABORATION,
  });
}

export async function acceptProjectSuggestion(input: ReviewSuggestionInput) {
  "use server";
  const data = v.parse(reviewSuggestionSchema, input);
  const { db, userId, user } = await requireSession(
    `/project/${data.projectId}`,
  );
  return acceptSuggestion({
    db,
    projectId: data.projectId,
    userId,
    actorName: user.name || user.email,
    threadId: data.threadId,
    bucket: withBuckets(env).SOURCES,
    collaboration: env.COLLABORATION,
  });
}

export async function rejectProjectSuggestion(input: ReviewSuggestionInput) {
  "use server";
  const data = v.parse(reviewSuggestionSchema, input);
  const { db, userId, user } = await requireSession(
    `/project/${data.projectId}`,
  );
  return rejectSuggestion({
    db,
    projectId: data.projectId,
    userId,
    actorName: user.name || user.email,
    threadId: data.threadId,
    collaboration: env.COLLABORATION,
  });
}
