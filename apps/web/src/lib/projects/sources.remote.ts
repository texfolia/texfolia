import { command, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import {
  checkpointProjectDrafts,
  commitLiveProjectText,
  DraftRevisionConflict,
  resolveDraftConflict,
} from "#lib/server/collaboration.ts";
import { canWrite } from "#lib/server/projects/access.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import { listProjectNodes, readNodeText } from "#lib/server/projects/tree.ts";

import { projectWorkspace } from "./workspace.remote.ts";

const id = v.pipe(v.string(), v.uuid());

/** Reads saved text. The object key identifies the revision, so a new save is a new query. */
export const projectSource = query.batch(
  v.object({ projectId: id, nodeId: id, objectKey: v.string() }),
  async (requests) => {
    const texts = new Map<string, string>();
    for (const projectId of new Set(requests.map((item) => item.projectId))) {
      const { locals } = await requireProject(projectId);
      const wanted = new Set(requests.map(({ nodeId }) => nodeId));
      const nodes = await listProjectNodes(locals.db, projectId);
      await Promise.all(
        nodes.map(async (node) => {
          if (node.kind === "text" && wanted.has(node.id))
            texts.set(node.id, await readNodeText(locals.s3, node.objectKey));
        }),
      );
    }
    return ({ nodeId }) => texts.get(nodeId) ?? error(404, "File not found");
  },
);

export const saveSources = command(
  v.object({
    projectId: id,
    files: v.array(
      v.object({
        nodeId: id,
        content: v.string(),
        objectKey: v.nullable(v.string()),
      }),
    ),
  }),
  async ({ projectId, files }) => {
    const { locals } = await requireProject(projectId, canWrite);
    const saved: { nodeId: string; objectKey: string | null; text: string }[] =
      [];
    let message: string | undefined;
    for (const { nodeId, content, objectKey } of files) {
      if (locals.bindings?.COLLABORATION) {
        try {
          saved.push(
            ...(await checkpointProjectDrafts({
              bindings: locals.bindings,
              db: locals.db,
              sources: locals.s3,
              projectId,
              nodeId,
            })),
          );
        } catch (cause) {
          if (!(cause instanceof DraftRevisionConflict)) throw cause;
          message ??= cause.message;
        }
        continue;
      }
      const result = await commitLiveProjectText({
        bindings: locals.bindings,
        db: locals.db,
        sources: locals.s3,
        projectId,
        nodeId,
        content,
        expectedObjectKey: objectKey,
      });
      if (result.ok)
        saved.push({ nodeId, objectKey: result.objectKey, text: content });
      else message ??= result.error;
    }
    await projectWorkspace(projectId).refresh();
    return { saved, error: message };
  },
);

export const resolveDraft = command(
  v.object({
    projectId: id,
    nodeId: id,
    keep: v.picklist(["draft", "saved"]),
  }),
  async ({ projectId, nodeId, keep }) => {
    const { locals } = await requireProject(projectId, canWrite);
    await resolveDraftConflict({
      bindings: locals.bindings,
      db: locals.db,
      sources: locals.s3,
      projectId,
      nodeId,
      keep,
    });
  },
);
