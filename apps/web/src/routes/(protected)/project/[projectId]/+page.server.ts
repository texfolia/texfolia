import { redirect } from "@sveltejs/kit";

import { projectWorkspace } from "#lib/projects/workspace.remote.ts";
import { readDocument } from "#lib/server/collaboration.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import { pickMainFile } from "#lib/server/projects/tree.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({
  params: { projectId },
  locals,
  cookies,
  url,
}) => {
  if (
    !locals.user &&
    !(await resolveProjectAccess(
      locals.db,
      projectId,
      null,
      cookies.get("texfolia_share"),
    ))
  )
    redirect(302, `/login?redirectTo=${encodeURIComponent(url.pathname)}`);

  const workspace = await projectWorkspace(projectId);
  const main = pickMainFile(workspace.nodes, workspace.mainFile);
  return {
    projectId,
    userId: locals.user?.id ?? "guest",
    userName: locals.user?.name ?? "Guest",
    isGuest: !locals.user,
    workspace,
    mainSource: main && {
      nodeId: main.id,
      text: (await readDocument(locals.db, locals.s3, projectId, main)).text,
    },
  };
};
