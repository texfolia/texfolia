import { command, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import {
  readDocument,
  resolveDraftConflict,
} from "#lib/server/collaboration.ts";
import { canWrite } from "#lib/server/projects/access.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import { listProjectNodes } from "#lib/server/projects/tree.ts";

const id = v.pipe(v.string(), v.uuid());

/** Reads the current text of files, each with the revision it belongs to. */
export const projectSource = query.batch(
  v.object({ projectId: id, nodeId: id }),
  async (requests) => {
    const sources = new Map<string, Awaited<ReturnType<typeof readDocument>>>();
    for (const projectId of new Set(requests.map((item) => item.projectId))) {
      const { locals } = await requireProject(projectId);
      const wanted = new Set(requests.map(({ nodeId }) => nodeId));
      const nodes = await listProjectNodes(locals.db, projectId);
      await Promise.all(
        nodes.map(async (node) => {
          if (node.kind === "text" && wanted.has(node.id))
            sources.set(
              node.id,
              await readDocument(locals.db, locals.s3, projectId, node),
            );
        }),
      );
    }
    return ({ nodeId }) => sources.get(nodeId) ?? error(404, "File not found");
  },
);

export const resolveDraft = command(
  v.object({
    projectId: id,
    nodeId: id,
    keep: v.picklist(["draft", "saved"]),
  }),
  async ({ projectId, nodeId, keep }) => {
    await requireProject(projectId, canWrite);
    await resolveDraftConflict(projectId, nodeId, keep);
  },
);
