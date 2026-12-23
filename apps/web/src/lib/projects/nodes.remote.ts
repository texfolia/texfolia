import { command, getRequestEvent } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { notifyProjectChanged } from "#lib/server/collaboration.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects/access.ts";
import {
  createNodeSchema,
  createProjectNode,
  deleteProjectNode,
  renameMoveNodeSchema,
  renameOrMoveProjectNode,
} from "#lib/server/projects/tree.ts";

const id = v.pipe(v.string(), v.uuid());
const nodeOperation = v.variant("action", [
  v.object({
    projectId: id,
    action: v.literal("create"),
    ...createNodeSchema.entries,
  }),
  v.object({
    projectId: id,
    action: v.literal("move"),
    ...renameMoveNodeSchema.entries,
  }),
  v.object({ projectId: id, action: v.literal("delete"), nodeId: id }),
]);

export const changeProjectNode = command(nodeOperation, async (operation) => {
  const { locals, cookies } = getRequestEvent();
  const projectId = operation.projectId;
  const access = await resolveProjectAccess(
    locals.db,
    projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access || !canWrite(access.role)) error(403, "Write access required");

  if (operation.action === "create") {
    const result = await createProjectNode(
      locals.db,
      locals.s3,
      projectId,
      operation,
    );
    if (!result.ok) return result;
    await notifyProjectChanged(locals.bindings, projectId);
    return {
      action: operation.action,
      nodeId: result.node.id,
      nodes: result.nodes,
    };
  }
  const result =
    operation.action === "move"
      ? await renameOrMoveProjectNode(locals.db, projectId, operation)
      : await deleteProjectNode(locals.db, projectId, operation.nodeId);
  if (!result.ok) return result;
  await notifyProjectChanged(locals.bindings, projectId);
  return {
    action: operation.action,
    nodeId: operation.nodeId,
    nodes: result.nodes,
  };
});
