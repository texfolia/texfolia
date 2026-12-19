import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { gitAccounts } from "~/data/git-accounts.server";
import { requireSession } from "~/lib/auth/session";
import { gitActionSchema, gitRemoteSchema } from "~/lib/git/schema";
import {
  projectIdSchema,
  projectNameSchema,
} from "~/lib/projects/project.schema";
import { runGitAction } from "~/server/git/git-action.server";
import { importRepository } from "~/server/git/git-project-import.server";

export async function readGitConnections() {
  "use server";
  const { db, user } = await requireSession("/projects");
  return gitAccounts({ db, userId: user.id });
}

export const loadGitConnections = query(readGitConnections, "git-connections");

export type GitRequest = Exclude<
  v.InferInput<typeof gitActionSchema>,
  { kind: "import" }
>;

export async function changeRepository(projectId: string, input: GitRequest) {
  "use server";
  const project = v.parse(projectIdSchema, { projectId });
  const action = v.parse(gitActionSchema, input);
  if (action.kind === "import")
    throw new Error("Import a repository as a new project.");
  const { user } = await requireSession(`/project/${project.projectId}`);
  return runGitAction({
    collaboration: env.COLLABORATION,
    ...project,
    user,
    action,
  });
}

export async function importGitProject(name: string, remote: string) {
  "use server";
  const data = v.parse(
    v.object({ name: projectNameSchema, remote: gitRemoteSchema }),
    { name, remote },
  );
  const { db, user } = await requireSession("/projects");
  return importRepository({
    db,
    user,
    collaboration: env.COLLABORATION,
    ...data,
  });
}
