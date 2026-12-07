import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { ensureSession } from "#/features/auth/auth.functions";
import { gitActionSchema, gitRemoteSchema } from "#/lib/git/schema";
import { projectNameSchema } from "#/lib/projects/project.schema";

export const getGitAccounts = createServerFn({ method: "GET" }).handler(
  async ({ context }) => {
    const session = await ensureSession();
    const { gitAccounts } = await import("./actions");
    return gitAccounts({ db: context.db, userId: session.user.id });
  },
);

export const getGitBranch = createServerFn({ method: "GET" })
  .validator(v.object({ projectId: v.pipe(v.string(), v.uuid()) }))
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { gitBranch } = await import("./actions");
    return gitBranch({
      db: context.db,
      projectId: data.projectId,
      userId: session.user.id,
    });
  });

export const gitAction = createServerFn({ method: "POST" })
  .validator(
    v.object({
      projectId: v.pipe(v.string(), v.uuid()),
      action: gitActionSchema,
    }),
  )
  .handler(async ({ data }) => {
    const session = await ensureSession();
    if (data.action.kind === "import")
      throw new Error("Import a repository as a new project.");
    const result = await env.COLLABORATION.getByName(data.projectId).gitAction({
      ...data,
      user: {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
      },
    });
    return { status: result.status, diff: result.diff };
  });

export const importGitProject = createServerFn({ method: "POST" })
  .validator(v.object({ name: projectNameSchema, remote: gitRemoteSchema }))
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { createProject } = await import("#/lib/projects/projects.server");
    const { deleteTrashedProject, trashProject } =
      await import("#/lib/projects/trash.server");
    const created = await createProject({
      db: context.db,
      ownerId: session.user.id,
      data: { id: crypto.randomUUID(), name: data.name },
    });
    try {
      await env.COLLABORATION.getByName(created.id).gitAction({
        projectId: created.id,
        user: {
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
        },
        action: { kind: "import", remote: data.remote },
      });
      return { projectId: created.id };
    } catch (error) {
      // A failed import leaves nothing to recover, so it skips the trash.
      const failed = {
        db: context.db,
        userId: session.user.id,
        projectId: created.id,
      };
      await trashProject(failed);
      await deleteTrashedProject({
        ...failed,
        collaboration: env.COLLABORATION,
      });
      throw error;
    }
  });
