import * as v from "valibot";

export const mentionCandidatesSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
});

export const syncScratchpadMentionsSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  body: v.pipe(v.string(), v.maxLength(500_000)),
});

export const resolveMentionsSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  userIds: v.pipe(
    v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(128))),
    v.maxLength(200),
  ),
});
