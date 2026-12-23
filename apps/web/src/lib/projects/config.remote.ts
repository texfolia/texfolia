import { command, getRequestEvent } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import {
  notifyCollaborationExternalWrite,
  notifyProjectChanged,
} from "#lib/server/collaboration.ts";
import {
  canManage,
  canWrite,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";
import {
  projectConfigPatchSchema,
  updateProjectConfig,
} from "#lib/server/projects/config.ts";

export const changeProjectConfig = command(
  v.object({
    projectId: v.pipe(v.string(), v.uuid()),
    patch: projectConfigPatchSchema,
  }),
  async ({ projectId, patch }) => {
    const { locals, cookies } = getRequestEvent();
    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canWrite(access.role)) error(403, "Write access required");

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
    if (result.ok) await notifyProjectChanged(locals.bindings, projectId);
    return result.ok ? { ok: true as const } : result;
  },
);
