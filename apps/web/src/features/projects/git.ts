import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { gitAccounts } from "#/features/git/actions";
import { runGitAction } from "#/features/git/git-action.server";
import { importRepository } from "#/features/git/git-project-import.server";
import { gitActionSchema, gitRemoteSchema } from "#/features/git/schema";
import {
  projectIdSchema,
  projectNameSchema,
} from "#/features/projects/project.schema";
import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";

async function gitSession(path: string) {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(path);
  return { db: event.locals.web.db, user: session.user };
}

export async function readGitConnections() {
  "use server";
  const { db, user } = await gitSession("/projects");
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
  const { user } = await gitSession(`/project/${project.projectId}`);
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
  const { db, user } = await gitSession("/projects");
  return importRepository({
    db,
    user,
    collaboration: env.COLLABORATION,
    ...data,
  });
}
