import { command, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { gitOperationSchema, runGitOperation } from "#lib/server/git.ts";
import { canManage, canWrite } from "#lib/server/projects/access.ts";
import { requireProject } from "#lib/server/projects/request.ts";

import { projectWorkspace } from "./workspace.remote.ts";

const id = v.pipe(v.string(), v.uuid());

export const gitStatus = query(id, async (projectId) => {
  const { locals } = await requireProject(projectId);
  const result = await runGitOperation(locals, { projectId, action: "status" });
  if (!result.changes) error(500, "Git status unavailable");
  return result;
});

export const changeGit = command(
  v.object({ projectId: id, ...gitOperationSchema.entries }),
  async ({ projectId, ...operation }) => {
    const { action } = operation;
    const { locals } = await requireProject(
      projectId,
      action === "diff"
        ? undefined
        : action === "link" || action === "unlink"
          ? canManage
          : canWrite,
    );
    const result = await runGitOperation(locals, {
      ...operation,
      projectId,
      userId: locals.user?.id,
      authorName: locals.user?.name,
      authorEmail: locals.user?.email,
    }).catch((cause: unknown) =>
      error(
        422,
        cause instanceof Error ? cause.message : "Git operation failed",
      ),
    );
    if (action !== "diff") {
      await gitStatus(projectId).refresh();
      await projectWorkspace(projectId).refresh();
    }
    return result;
  },
);
