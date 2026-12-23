import { command } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import {
  notifyCollaborationExternalWrite,
  notifyProjectChanged,
} from "#lib/server/collaboration.ts";
import { canManage, canWrite } from "#lib/server/projects/access.ts";
import {
  projectConfigPatchSchema,
  updateProjectConfig,
} from "#lib/server/projects/config.ts";
import { requireProject } from "#lib/server/projects/request.ts";

import { projectWorkspace } from "./workspace.remote.ts";

export const changeProjectConfig = command(
  v.object({
    projectId: v.pipe(v.string(), v.uuid()),
    patch: projectConfigPatchSchema,
  }),
  async ({ projectId, patch }) => {
    const { locals, access } = await requireProject(projectId, canWrite);
    const result = await updateProjectConfig(
      locals.db,
      locals.s3,
      projectId,
      patch,
      {
        canRename: canManage(access.role),
        onExternalWrite: (nodeId, text) =>
          notifyCollaborationExternalWrite(
            locals.bindings,
            projectId,
            nodeId,
            text,
          ),
      },
    );
    if (!result.ok) error(result.status, result.error);
    await notifyProjectChanged(locals.bindings, projectId);
    await projectWorkspace(projectId).refresh();
  },
);
