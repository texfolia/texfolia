import { command, getRequestEvent, requested } from "$app/server";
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

import { projectWorkspace } from "./workspace.remote.ts";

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

  const result =
    operation.action === "create"
      ? await createProjectNode(
          locals.db,
          locals.s3,
          projectId,
          operation,
        ).then((created) =>
          created.ok ? { ok: true as const, nodeId: created.node.id } : created,
        )
      : operation.action === "move"
        ? await renameOrMoveProjectNode(locals.db, projectId, operation)
        : await deleteProjectNode(locals.db, projectId, operation.nodeId);
  if (!result.ok) {
    await requested(projectWorkspace, 1).ignoreAll();
    return result;
  }
  await notifyProjectChanged(locals.bindings, projectId);
  await projectWorkspace(projectId).refresh();
  return {
    nodeId:
      "nodeId" in result && typeof result.nodeId === "string"
        ? result.nodeId
        : null,
  };
});
