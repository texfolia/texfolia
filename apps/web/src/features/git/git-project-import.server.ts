import type { Db } from "#/db";
import { createProject } from "#/features/projects/projects.server";
import {
  deleteTrashedProject,
  trashProject,
} from "#/features/projects/trash.server";

import { runGitAction, type GitIdentity } from "./git-action.server";
import type { GitAction } from "./schema";

export async function importRepository({
  db,
  collaboration,
  user,
  name,
  remote,
}: {
  db: Db;
  collaboration: Env["COLLABORATION"];
  user: GitIdentity;
  name: string;
  remote: Extract<GitAction, { kind: "import" }>["remote"];
}) {
  const { id: projectId } = await createProject({
    db,
    ownerId: user.id,
    data: { id: crypto.randomUUID(), name },
  });
  try {
    await runGitAction({
      collaboration,
      projectId,
      user,
      action: { kind: "import", remote },
    });
    return { projectId };
  } catch (error) {
    const project = { db, userId: user.id, projectId };
    await trashProject(project);
    await deleteTrashedProject({ ...project, collaboration });
    throw error;
  }
}
