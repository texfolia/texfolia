import { redirect } from "@sveltejs/kit";

import { projectWorkspace } from "#lib/projects/workspace.remote.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import { pickMainFile, readNodeText } from "#lib/server/projects/tree.ts";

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
    collaborative: Boolean(locals.bindings?.COLLABORATION),
    workspace,
    mainSource: main && {
      nodeId: main.id,
      objectKey: main.objectKey,
      text: await readNodeText(locals.s3, main.objectKey),
    },
  };
};
