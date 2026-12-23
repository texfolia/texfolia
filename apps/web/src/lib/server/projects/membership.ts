import { eq, inArray, or } from "drizzle-orm";

import { revokeAgentRuns } from "#lib/server/agent/runs.ts";
import { collaborationRoom } from "#lib/server/collaboration.ts";
import { projectRoomName } from "#lib/server/collaboration/doc.ts";
import type { Db } from "#lib/server/db/index.ts";
import { member, project, projectCollaborator } from "#lib/server/db/schema.ts";
import { discardProject } from "#lib/server/projects/garbage.ts";

/**
 * Applies a sharing or role change to editors and agent runs that are already
 * open. Call it after the change is committed.
 */
export async function accessChanged(db: Db, projectIds: string[]) {
  const results = await Promise.allSettled([
    ...projectIds.map(async (projectId) =>
      (await collaborationRoom(projectRoomName(projectId))).accessChanged(),
    ),
    revokeAgentRuns(db, projectIds),
  ]);
  const failed = results.filter((result) => result.status === "rejected");
  if (failed.length)
    throw new AggregateError(
      failed.map(({ reason }) => reason),
      "The change was saved, but people who have the project open may keep their old access until they reconnect.",
    );
}

export async function organizationAccessChanged(
  db: Db,
  organizationId: string,
) {
  const projects = await db
    .select({ id: project.id })
    .from(project)
    .where(eq(project.organizationId, organizationId));
  await accessChanged(
    db,
    projects.map(({ id }) => id),
  );
}

/** The projects a person may have open, to notify once their account is gone. */
export async function projectsOpenTo(db: Db, userId: string) {
  const rows = await db
    .select({ id: project.id })
    .from(project)
    .where(
      or(
        inArray(
          project.organizationId,
          db
            .select({ id: member.organizationId })
            .from(member)
            .where(eq(member.userId, userId)),
        ),
        inArray(
          project.id,
          db
            .select({ id: projectCollaborator.projectId })
            .from(projectCollaborator)
            .where(eq(projectCollaborator.userId, userId)),
        ),
      ),
    );
  return rows.map(({ id }) => id);
}

/** Queues what an organization's projects stored, before their rows go. */
export async function discardOrganization(db: Db, organizationId: string) {
  const projects = await db
    .select({ id: project.id })
    .from(project)
    .where(eq(project.organizationId, organizationId));
  for (const { id } of projects)
    await discardProject(db, { organizationId, projectId: id });
}
