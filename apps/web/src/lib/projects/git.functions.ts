import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import { gitOperationSchema, runGitOperation } from "#lib/server/git.ts";
import { canManage, canWrite } from "#lib/server/projects/access.ts";
import { requireProject } from "#lib/server/projects/request.ts";

const id = v.pipe(v.string(), v.uuid());

const getGitStatus = createServerFn()
  .validator(id)
  .handler(async ({ context, data: projectId }) => {
    await requireProject(context, projectId);
    return runGitOperation(context, { projectId, action: "status" });
  });

export const gitStatusQuery = (projectId: string) =>
  queryOptions({
    queryKey: ["project", projectId, "git"],
    queryFn: ({ signal }) => getGitStatus({ data: projectId, signal }),
    // The project's room reports changes. This is for those it missed.
    staleTime: 5 * 60_000,
  });

/** The working tree's changes to one file, or to all of them. */
export const gitDiffQuery = (projectId: string, path?: string) =>
  queryOptions({
    queryKey: [...gitStatusQuery(projectId).queryKey, "diff", path ?? null],
    queryFn: async ({ signal }) => {
      const data = { projectId, action: "diff" as const, path };
      const result = await changeGit({ data, signal });
      return result.diff ?? "";
    },
    staleTime: 0,
  });

export const changeGit = createServerFn({ method: "POST" })
  .validator(v.object({ projectId: id, ...gitOperationSchema.entries }))
  .handler(async ({ context, data: { projectId, ...operation } }) => {
    const { action } = operation;
    await requireProject(
      context,
      projectId,
      action === "diff"
        ? undefined
        : action === "link" || action === "unlink"
          ? canManage
          : canWrite,
    );
    return runGitOperation(context, {
      ...operation,
      projectId,
      userId: context.user?.id,
      authorName: context.user?.name,
      authorEmail: context.user?.email,
    }).catch((cause: unknown) => {
      throw new RequestError(
        422,
        cause instanceof Error ? cause.message : "Git operation failed",
      );
    });
  });
