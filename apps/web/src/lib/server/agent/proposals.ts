import { error } from "@sveltejs/kit";
import { and, eq, sql } from "drizzle-orm";

import { aiThread, aiTurn } from "#lib/server/db/schema.ts";
import { writeProjectFileByPath } from "#lib/server/projects/tree.ts";

/**
 * Accepts or rejects an edit the agent proposed, once. Accepting it saves the
 * file, unless the file changed since the agent read it.
 */
export function decideProposal(
  locals: Pick<App.Locals, "db" | "s3">,
  {
    projectId,
    threadId,
    userId,
    proposalId,
    accept,
  }: {
    projectId: string;
    threadId: string;
    userId: string;
    proposalId: string;
    accept: boolean;
  },
) {
  return locals.db.transaction(async (tx) => {
    const [row] = await tx
      .select({ turn: aiTurn })
      .from(aiTurn)
      .innerJoin(aiThread, eq(aiThread.id, aiTurn.threadId))
      .where(
        and(
          eq(aiThread.id, threadId),
          eq(aiThread.projectId, projectId),
          eq(aiThread.userId, userId),
          sql`${aiTurn.reply} -> 'proposals' @> ${JSON.stringify([{ id: proposalId }])}::jsonb`,
        ),
      )
      .for("update", { of: aiTurn });
    const reply = row?.turn.reply;
    const proposal = reply?.proposals.find((item) => item.id === proposalId);
    if (
      !row ||
      !reply ||
      proposal?.status !== "pending" ||
      row.turn.status === "running"
    )
      error(409, "Proposal is unavailable");

    const saved =
      accept &&
      (await writeProjectFileByPath(
        tx,
        locals.s3,
        projectId,
        proposal.path,
        proposal.content,
        { expectedObjectKey: proposal.revision },
      ));
    if (saved && !saved.ok) error(saved.status, saved.error);
    proposal.status = accept ? "accepted" : "rejected";
    await tx.update(aiTurn).set({ reply }).where(eq(aiTurn.id, row.turn.id));
    return saved && { nodeId: saved.nodeId, text: proposal.content };
  });
}
