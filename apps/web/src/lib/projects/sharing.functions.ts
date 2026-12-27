import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import {
  member,
  projectCollaborator,
  projectShareLink,
  user,
} from "#lib/server/db/schema.ts";
import { canManage, sha256Hex } from "#lib/server/projects/access.ts";
import { accessChanged } from "#lib/server/projects/membership.ts";
import { requireProject, requireUser } from "#lib/server/projects/request.ts";

const id = v.pipe(v.string(), v.uuid());
const role = v.picklist(["editor", "reviewer", "viewer"]);

const getProjectSharing = createServerFn()
  .validator(id)
  .handler(async ({ context, data: projectId }) => {
    const { db } = context;
    const access = await requireProject(context, projectId);
    if (access.guest)
      throw new RequestError(403, "Sign in to see who has access");
    const owners = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(
        and(
          eq(member.organizationId, access.project.organizationId),
          eq(member.role, "owner"),
        ),
      );
    const collaborators = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: projectCollaborator.role,
        shareLinkId: projectCollaborator.shareLinkId,
      })
      .from(projectCollaborator)
      .innerJoin(user, eq(user.id, projectCollaborator.userId))
      .where(eq(projectCollaborator.projectId, projectId));
    const links = canManage(access.role)
      ? await db
          .select({ id: projectShareLink.id, role: projectShareLink.role })
          .from(projectShareLink)
          .where(eq(projectShareLink.projectId, projectId))
      : [];
    return { owners, collaborators, links };
  });

export const projectSharingQuery = (projectId: string) =>
  queryOptions({
    queryKey: ["project", projectId, "sharing"],
    queryFn: ({ signal }) => getProjectSharing({ data: projectId, signal }),
  });

export const createShareLink = createServerFn({ method: "POST" })
  .validator(v.object({ projectId: id, role }))
  .handler(async ({ context, data: { projectId, role } }) => {
    const access = await requireProject(context, projectId, canManage);
    const { id: createdBy } = requireUser(context);
    if (access.guest) throw new RequestError(401, "Sign in to share a project");
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    await context.db.insert(projectShareLink).values({
      projectId,
      role,
      tokenHash: await sha256Hex(token),
      createdBy,
    });
    return `${env.ORIGIN}/share/${token}`;
  });

export const changeSharing = createServerFn({ method: "POST" })
  .validator(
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
  )
  .handler(async ({ context, data: change }) => {
    const { db } = context;
    const { projectId } = change;
    await requireProject(context, projectId, canManage);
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
      if (!target)
        throw new RequestError(404, "No user found with that email.");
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
  });
