import { command, getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import {
  member,
  projectCollaborator,
  projectShareLink,
  user,
} from "#lib/server/db/schema.ts";
import { canManage, sha256Hex } from "#lib/server/projects/access.ts";
import { accessChanged } from "#lib/server/projects/membership.ts";
import { requireProject } from "#lib/server/projects/request.ts";

const id = v.pipe(v.string(), v.uuid());
const role = v.picklist(["editor", "reviewer", "viewer"]);

export const projectSharing = query(id, async (projectId) => {
  const { locals, access } = await requireProject(projectId);
  if (access.guest) error(403, "Sign in to see who has access");
  const [owners, collaborators, links] = await Promise.all([
    locals.db
      .select({ id: user.id, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(
        and(
          eq(member.organizationId, access.project.organizationId),
          eq(member.role, "owner"),
        ),
      ),
    locals.db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: projectCollaborator.role,
      })
      .from(projectCollaborator)
      .innerJoin(user, eq(user.id, projectCollaborator.userId))
      .where(eq(projectCollaborator.projectId, projectId)),
    canManage(access.role)
      ? locals.db
          .select({ id: projectShareLink.id, role: projectShareLink.role })
          .from(projectShareLink)
          .where(eq(projectShareLink.projectId, projectId))
      : [],
  ]);
  return { owners, collaborators, links };
});

export const createShareLink = command(
  v.object({ projectId: id, role }),
  async ({ projectId, role }) => {
    const { locals, access } = await requireProject(projectId, canManage);
    if (!locals.user || access.guest) error(401, "Sign in to share a project");
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    await locals.db.insert(projectShareLink).values({
      projectId,
      role,
      tokenHash: await sha256Hex(token),
      createdBy: locals.user.id,
    });
    await projectSharing(projectId).refresh();
    return `${getRequestEvent().url.origin}/share/${token}`;
  },
);

export const changeSharing = command(
  v.variant("action", [
    v.object({ projectId: id, action: v.literal("revoke-link"), linkId: id }),
    v.object({
      projectId: id,
      action: v.literal("add"),
      email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email()),
      role,
    }),
    v.object({
      projectId: id,
      action: v.literal("remove"),
      userId: v.string(),
    }),
  ]),
  async (change) => {
    const { projectId } = change;
    const {
      locals: { db },
    } = await requireProject(projectId, canManage);
    if (change.action === "revoke-link") {
      await db
        .delete(projectShareLink)
        .where(
          and(
            eq(projectShareLink.id, change.linkId),
            eq(projectShareLink.projectId, projectId),
          ),
        );
    } else if (change.action === "add") {
      const [target] = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, change.email));
      if (!target) error(404, "No user found with that email.");
      await db
        .insert(projectCollaborator)
        .values({ projectId, userId: target.id, role: change.role })
        .onConflictDoUpdate({
          target: [
            projectCollaborator.projectId,
            projectCollaborator.userId,
            projectCollaborator.shareLinkId,
          ],
          set: { role: change.role },
        });
    } else {
      await db
        .delete(projectCollaborator)
        .where(
          and(
            eq(projectCollaborator.projectId, projectId),
            eq(projectCollaborator.userId, change.userId),
          ),
        );
    }
    await accessChanged(db, [projectId]);
    await projectSharing(projectId).refresh();
  },
);
