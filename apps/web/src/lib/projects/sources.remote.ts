import { getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import { and, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import { projectNode } from "#lib/server/db/schema.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import { readNodeText } from "#lib/server/projects/tree.ts";

const id = v.pipe(v.string(), v.uuid());

export const projectSource = query(
  v.object({ projectId: id, nodeId: id }),
  async ({ projectId, nodeId }) => {
    const { locals, cookies } = getRequestEvent();
    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) error(404, "Project not found");
    const [node] = await locals.db
      .select()
      .from(projectNode)
      .where(
        and(
          eq(projectNode.id, nodeId),
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
        ),
      )
      .limit(1);
    if (!node || node.kind !== "text") error(404, "File not found");
    return {
      content: await readNodeText(locals.s3, node.objectKey),
      objectKey: node.objectKey,
    };
  },
);
