import { and, asc, eq, gt, isNotNull, or, sql } from "drizzle-orm";

import type { Db } from "~/db";
import { project, collaborationRoom } from "~/db/schema";
import type { ProjectCollaboration } from "~/server/collaboration/room";

const projectGone = sql`NOT EXISTS (SELECT 1 FROM ${project} WHERE ${project.id} = ${collaborationRoom.projectId})`;

// Records that a room holds documents of deleted files, in the transaction that
// deletes them. The room clears it once they are gone.
export async function requestCollaborationCleanup(
  tx: Pick<Db, "update">,
  projectId: string,
) {
  await tx
    .update(collaborationRoom)
    .set({ pendingCleanupAt: new Date() })
    .where(eq(collaborationRoom.projectId, projectId));
}

export type CollaborationCleanup = {
  getByName(
    projectId: string,
  ): Pick<ProjectCollaboration, "purgeDeletedSources">;
};

export async function cleanupDeletedCollaboration(
  collaboration: CollaborationCleanup | undefined,
  projectId: string,
) {
  if (!collaboration) return;
  try {
    await collaboration.getByName(projectId).purgeDeletedSources(projectId);
  } catch (error) {
    // The request, or the registration of a deleted project, remains until a
    // scheduled sweep reaches the room.
    console.error("Deleted source collaboration cleanup failed", {
      projectId,
      error,
    });
  }
}

// Reaches the rooms that a deletion could not. Every other room is left asleep.
export async function collectCollaborationSources({
  db,
  collaboration,
}: {
  db: Db;
  collaboration?: CollaborationCleanup;
}) {
  let cursor: string | undefined;
  const failures: unknown[] = [];
  for (;;) {
    const rooms = await db
      .select({ projectId: collaborationRoom.projectId })
      .from(collaborationRoom)
      .where(
        and(
          cursor ? gt(collaborationRoom.projectId, cursor) : undefined,
          or(isNotNull(collaborationRoom.pendingCleanupAt), projectGone),
        ),
      )
      .orderBy(asc(collaborationRoom.projectId))
      .limit(100);
    if (!rooms.length) break;
    if (!collaboration)
      throw new Error("Collaboration cleanup binding required");
    for (const { projectId } of rooms) {
      cursor = projectId;
      try {
        // Never hold a project lock across RPC: an in-flight source flush needs it.
        const { projectDeleted } = await collaboration
          .getByName(projectId)
          .purgeDeletedSources(projectId);
        // A project deleted after the DO's read still needs another sweep.
        if (projectDeleted)
          await db
            .delete(collaborationRoom)
            .where(
              and(eq(collaborationRoom.projectId, projectId), projectGone),
            );
      } catch (error) {
        console.error("Collaborative source collection failed", {
          projectId,
          error,
        });
        failures.push(error);
      }
    }
  }
  if (failures.length)
    throw new AggregateError(failures, "Collaboration cleanup failed");
}
