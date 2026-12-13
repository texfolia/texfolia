import { env } from "cloudflare:workers";
import * as v from "valibot";

import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";
import {
  createProjectNode,
  renameProjectNode,
} from "#/features/projects/nodes.server";
import { deleteProjectNode } from "#/features/projects/project-source.server";
import {
  createNodeSchema,
  projectIdSchema,
  renameNodeSchema,
} from "#/features/projects/project.schema";

const changeFileSchema = v.union([
  v.intersect([v.object({ type: v.literal("create") }), createNodeSchema]),
  v.object({ type: v.literal("rename"), ...renameNodeSchema.entries }),
  v.object({
    type: v.literal("delete"),
    ...projectIdSchema.entries,
    nodeId: renameNodeSchema.entries.nodeId,
  }),
]);

export type FileChange = v.InferInput<typeof changeFileSchema>;

export async function changeFile(input: FileChange) {
  "use server";
  const data = v.parse(changeFileSchema, input);
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(`/project/${data.projectId}`);
  const { db } = event.locals.web;
  const userId = session.user.id;
  switch (data.type) {
    case "create":
      return createProjectNode({
        db,
        ownerId: userId,
        data,
        bucket: env.SOURCES,
      });
    case "rename":
      await renameProjectNode({ db, userId, data });
      break;
    case "delete":
      await deleteProjectNode({
        db,
        userId,
        projectId: data.projectId,
        nodeId: data.nodeId,
        collaboration: env.COLLABORATION,
      });
  }
}
