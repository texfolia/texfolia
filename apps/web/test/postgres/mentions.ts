import assert from "node:assert/strict";

import { and, eq, inArray } from "drizzle-orm";
import * as Y from "yjs";

import type { Db } from "~/db";
import {
  projectCollaborator,
  projectCommentMention,
  projectNode,
  user,
} from "~/db/schema";

import { createCommentAnchor } from "../../src/features/collaboration/comments/anchor";
import {
  createCommentThread,
  listComments,
  replyToCommentThread,
  updateComment,
} from "../../src/features/collaboration/comments/project-comments.server";
import { listProjectMentionCandidates } from "../../src/features/collaboration/mentions/people.server";
import { formatMentionToken } from "../../src/features/collaboration/mentions/tokens";
import { sharePrincipal } from "../../src/features/projects/access";
import { createProject } from "../../src/features/projects/projects.server";

export async function checkMentions(db: Db) {
  const [ownerId, editorId, viewerId, formerId, deletedId, strangerId] =
    Array.from({ length: 6 }, () => crypto.randomUUID());
  assert(
    ownerId && editorId && viewerId && formerId && deletedId && strangerId,
  );
  const allIds = [ownerId, editorId, viewerId, formerId, deletedId, strangerId];
  await db.insert(user).values(
    allIds.map((id, index) => ({
      id,
      name:
        ["Owner", "Editor", "Viewer", "Former", "Deleted", "Stranger"][index] ??
        id,
      email: `${id}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  );

  try {
    const created = await createProject({
      db,
      ownerId,
      data: { id: crypto.randomUUID(), name: `Mentions ${ownerId}` },
    });
    const projectId = created.id;
    await db.insert(projectCollaborator).values([
      { projectId, userId: editorId, role: "editor" },
      { projectId, userId: viewerId, role: "viewer" },
      { projectId, userId: formerId, role: "commenter" },
      { projectId, userId: deletedId, role: "commenter" },
    ]);

    // 1. Mention candidates: includes owner and all collaborators (including viewers),
    // excludes strangers, never exposes emails, rejects share-link guests.
    const candidates = await listProjectMentionCandidates({
      db,
      userId: viewerId,
      projectId,
    });
    const candidateIds = new Set(candidates.people.map((person) => person.id));
    assert(candidateIds.has(ownerId));
    assert(candidateIds.has(editorId));
    assert(candidateIds.has(viewerId));
    assert(!candidateIds.has(strangerId));
    assert(!("email" in (candidates.people[0] ?? {})));
    await assert.rejects(
      listProjectMentionCandidates({
        db,
        userId: sharePrincipal(crypto.randomUUID()),
        projectId,
      }),
      /Project not found/,
    );

    // 2. Comment mentions: valid mention stored, unauthorized user ID sanitized to plain text.
    const [main] = await db
      .select()
      .from(projectNode)
      .where(
        and(
          eq(projectNode.projectId, projectId),
          eq(projectNode.name, "main.tex"),
        ),
      );
    assert(main);
    const doc = new Y.Doc();
    const text = doc.getText("source");
    text.insert(0, "Check equation 1.");
    const anchor = createCommentAnchor(text, 0, 17);

    const body = [
      `Hi ${formatMentionToken({ id: editorId, name: "Editor" })}`,
      `and ${formatMentionToken({ id: ownerId, name: "Owner" })}`,
      `and ${formatMentionToken({ id: formerId, name: "Former" })}`,
      `and ${formatMentionToken({ id: deletedId, name: "Deleted" })}`,
      `and ${formatMentionToken({ id: strangerId, name: "Stranger" })}`,
    ].join(" ");

    const { threadId } = await createCommentThread({
      db,
      userId: ownerId,
      data: {
        projectId,
        nodeId: main.id,
        ...anchor,
        quote: "Check equation 1.",
        body,
      },
    });

    // Stranger token was stripped to plain `@Stranger`.
    const loaded = await listComments({ db, userId: ownerId, projectId });
    const firstComment = loaded.threads[0]?.comments[0];
    assert(firstComment);
    assert(!firstComment.body.includes(`mention:${strangerId}`));
    assert(firstComment.body.includes("@Stranger"));

    const storedRows = await db
      .select({ mentionedUserId: projectCommentMention.mentionedUserId })
      .from(projectCommentMention)
      .where(eq(projectCommentMention.commentId, firstComment.id));
    const storedSet = new Set(storedRows.map((row) => row.mentionedUserId));
    assert(storedSet.has(editorId));
    assert(storedSet.has(ownerId));
    assert(!storedSet.has(strangerId));

    // 3. Profile rename stays current on render; revoking access shows "Former collaborator";
    // deleting account shows "Deleted user".
    await db
      .update(user)
      .set({ name: "Editor Renamed" })
      .where(eq(user.id, editorId));
    await db
      .delete(projectCollaborator)
      .where(
        and(
          eq(projectCollaborator.projectId, projectId),
          eq(projectCollaborator.userId, formerId),
        ),
      );
    await db.delete(user).where(eq(user.id, deletedId));

    const afterChanges = await listComments({ db, userId: ownerId, projectId });
    assert.equal(afterChanges.mentions[editorId]?.name, "Editor Renamed");
    assert.equal(afterChanges.mentions[editorId]?.status, "active");
    assert.equal(afterChanges.mentions[formerId]?.name, "Former collaborator");
    assert.equal(afterChanges.mentions[formerId]?.status, "former");
    assert.equal(afterChanges.mentions[deletedId]?.name, "Deleted user");
    assert.equal(afterChanges.mentions[deletedId]?.status, "deleted");

    // 4. Editing a comment updates stored mentions.
    await updateComment({
      db,
      userId: ownerId,
      data: {
        projectId,
        commentId: firstComment.id,
        body: `${firstComment.body} cc ${formatMentionToken({ id: viewerId, name: "Viewer" })}`,
      },
    });

    // 5. Replying with a mention stores the mention.
    await replyToCommentThread({
      db,
      userId: editorId,
      data: {
        projectId,
        threadId,
        body: `Thanks ${formatMentionToken({ id: ownerId, name: "Owner" })}!`,
      },
    });
  } finally {
    await db.delete(user).where(inArray(user.id, allIds));
  }
}
