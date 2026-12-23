import { command } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { announce } from "#lib/server/collaboration.ts";
import { canWrite } from "#lib/server/projects/access.ts";
import { collectGarbage } from "#lib/server/projects/garbage.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import {
  createNodeSchema,
  createProjectNode,
  deleteProjectNode,
  renameMoveNodeSchema,
  renameOrMoveProjectNode,
} from "#lib/server/projects/tree.ts";

import { projectWorkspace } from "./workspace.remote.ts";

const id = v.pipe(v.string(), v.uuid());
const textFile = /\.(tex|bib|sty|cls|bst|txt|md|json|toml|yaml|yml|csv)$/i;

export const changeProjectNode = command(
  v.variant("action", [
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
  ]),
  async (operation) => {
    const { projectId } = operation;
    const { locals } = await requireProject(projectId, canWrite);
    let nodeId: string | null = null;
    if (operation.action === "create") {
      const created = await createProjectNode(
        locals.db,
        locals.s3,
        projectId,
        operation,
      );
      if (!created.ok) error(created.status, created.error);
      nodeId = created.node.id;
    } else {
      const result =
        operation.action === "move"
          ? await renameOrMoveProjectNode(locals.db, projectId, operation)
          : await deleteProjectNode(locals.db, projectId, operation.nodeId);
      if (!result.ok) error(result.status, result.error);
      if (operation.action === "delete")
        await collectGarbage(locals.db, locals.s3, projectId);
    }
    await announce(projectId, "project-changed");
    await projectWorkspace(projectId).refresh();
    return nodeId;
  },
);

export const uploadProjectFiles = command(
  v.object({
    projectId: id,
    parentId: v.nullable(id),
    files: v.pipe(v.array(v.file()), v.minLength(1)),
  }),
  async ({ projectId, parentId, files }) => {
    const { locals } = await requireProject(projectId, canWrite);
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isText = textFile.test(file.name) || file.type.startsWith("text/");
      const created = await createProjectNode(locals.db, locals.s3, projectId, {
        name: file.name,
        kind: isText ? "text" : "binary",
        parentId,
        content: isText ? new TextDecoder().decode(bytes) : bytes,
        contentType: file.type || undefined,
      });
      if (!created.ok) error(created.status, created.error);
    }
    await announce(projectId, "project-changed");
    await projectWorkspace(projectId).refresh();
  },
);
