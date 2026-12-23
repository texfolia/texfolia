import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import {
  announce,
  readDocument,
  resolveDraftConflict,
} from "#lib/server/collaboration.ts";
import { canWrite } from "#lib/server/projects/access.ts";
import { collectGarbage } from "#lib/server/projects/garbage.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import {
  createNodeSchema,
  createProjectNode,
  deleteProjectNode,
  listProjectNodes,
  renameMoveNodeSchema,
  renameOrMoveProjectNode,
} from "#lib/server/projects/tree.ts";
import { readUpload } from "#lib/server/projects/uploads.ts";

const id = v.pipe(v.string(), v.uuid());

/** Reads the current text of files, each with the revision it belongs to. */
export const readProjectSources = createServerFn()
  .validator(v.object({ projectId: id, nodeIds: v.array(id) }))
  .handler(async ({ context, data: { projectId, nodeIds } }) => {
    await requireProject(context, projectId);
    const wanted = new Set(nodeIds);
    const nodes = (await listProjectNodes(context.db, projectId)).filter(
      (node) => node.kind === "text" && wanted.has(node.id),
    );
    return Promise.all(
      nodes.map(async (node) => ({
        nodeId: node.id,
        ...(await readDocument(context.db, context.s3, projectId, node)),
      })),
    );
  });

export const resolveDraft = createServerFn({ method: "POST" })
  .validator(
    v.object({
      projectId: id,
      nodeId: id,
      keep: v.picklist(["draft", "saved"]),
    }),
  )
  .handler(async ({ context, data: { projectId, nodeId, keep } }) => {
    await requireProject(context, projectId, canWrite);
    await resolveDraftConflict(projectId, nodeId, keep);
  });

export const changeProjectNode = createServerFn({ method: "POST" })
  .validator(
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
  )
  .handler(async ({ context, data: operation }) => {
    const { db, s3 } = context;
    const { projectId } = operation;
    await requireProject(context, projectId, canWrite);
    let nodeId: string | null = null;
    if (operation.action === "create") {
      const created = await createProjectNode(db, s3, projectId, operation);
      if (!created.ok) throw new RequestError(created.status, created.error);
      nodeId = created.node.id;
    } else {
      const result =
        operation.action === "move"
          ? await renameOrMoveProjectNode(db, projectId, operation)
          : await deleteProjectNode(db, projectId, operation.nodeId);
      if (!result.ok) throw new RequestError(result.status, result.error);
      if (operation.action === "delete")
        await collectGarbage(db, s3, projectId);
    }
    await announce(projectId, "project-changed");
    return nodeId;
  });

const uploadSchema = v.object({
  projectId: id,
  parentId: v.nullable(id),
  files: v.pipe(v.array(v.file()), v.minLength(1)),
});

/** Takes a form with a `projectId`, an optional `parentId` and `files`. */
export const uploadProjectFiles = createServerFn({ method: "POST" })
  .validator((form: FormData) =>
    v.parse(uploadSchema, {
      projectId: form.get("projectId"),
      parentId: form.get("parentId"),
      files: form.getAll("files"),
    }),
  )
  .handler(async ({ context, data: { projectId, parentId, files } }) => {
    await requireProject(context, projectId, canWrite);
    for (const file of files) {
      const created = await createProjectNode(
        context.db,
        context.s3,
        projectId,
        { name: file.name, parentId, ...(await readUpload(file)) },
      );
      if (!created.ok) throw new RequestError(created.status, created.error);
    }
    await announce(projectId, "project-changed");
  });
