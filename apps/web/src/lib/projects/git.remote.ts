import { command, getRequestEvent, query, requested } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { gitOperationSchema, runGitOperation } from "#lib/server/git.ts";
import {
  canManage,
  canWrite,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";

const projectIdSchema = v.pipe(v.string(), v.uuid());

async function gitAccess(projectId: string) {
  const { locals, cookies } = getRequestEvent();
  const access = await resolveProjectAccess(
    locals.db,
    projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) error(404, "Project not found");
  return { locals, role: access.role };
}

export const gitStatus = query(projectIdSchema, async (projectId) => {
  const { locals } = await gitAccess(projectId);
  const result = await runGitOperation(locals, { projectId, action: "status" });
  if (!result.changes) error(500, "Git status unavailable");
  return result;
});

export const changeGit = command(
  v.object({ projectId: projectIdSchema, ...gitOperationSchema.entries }),
  async ({ projectId, ...operation }) => {
    const { locals, role } = await gitAccess(projectId);
    const { action } = operation;
    if (action !== "diff" && !canWrite(role))
      error(403, "Write access required");
    if ((action === "link" || action === "unlink") && !canManage(role)) {
      error(403, "Manage access required");
    }

    let result;
    try {
      result = await runGitOperation(locals, {
        ...operation,
        projectId,
        userId: locals.user?.id,
        authorName: locals.user?.name,
        authorEmail: locals.user?.email,
      });
    } catch (cause) {
      await requested(gitStatus, 1).ignoreAll();
      return {
        ok: false as const,
        message:
          cause instanceof Error ? cause.message : "Git operation failed",
      };
    }
    if (result.ok && action !== "diff") await gitStatus(projectId).refresh();
    else await requested(gitStatus, 1).ignoreAll();
    return result;
  },
);
