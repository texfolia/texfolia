import { createProject } from "~/data/projects.server";
import { deleteTrashedProject, trashProject } from "~/data/trash.server";
import type { Db } from "~/db";

import type { GitAction } from "../../lib/git/schema";
import { runGitAction, type GitIdentity } from "./git-action.server";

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
