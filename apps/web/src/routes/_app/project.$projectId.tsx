import { createFileRoute, notFound } from "@tanstack/react-router";

import { GuestProjectView } from "#lib/components/project/guest-project-view.tsx";
import { ProjectWorkspace } from "#lib/components/project/project-workspace.tsx";
import {
  openProject,
  projectWorkspaceQuery,
} from "#lib/projects/workspace.functions.ts";
import { RequestError } from "#lib/request-error.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";

export const Route = createFileRoute("/_app/project/$projectId")({
  // Pointing at a link loads the workspace's code, but does not open the project.
  preload: false,
  loader: async ({ context, location, params: { projectId } }) => {
    const { workspace, mainSource } = await openProject({
      data: projectId,
    }).catch((cause: unknown) => {
      if (!(cause instanceof RequestError)) throw cause;
      requireSignIn({ context, location });
      throw notFound();
    });
    context.queryClient.setQueryData(
      projectWorkspaceQuery(projectId).queryKey,
      workspace,
    );
    return { projectName: workspace.projectName, mainSource };
  },
  head: ({ loaderData }) => ({
    meta: loaderData && [{ title: `${loaderData.projectName} | Texfolia` }],
  }),
  component: ProjectPage,
});

function ProjectPage() {
  const { projectId } = Route.useParams();
  const { mainSource } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  if (!user) return <GuestProjectView projectId={projectId} />;
  return (
    <ProjectWorkspace
      key={projectId}
      projectId={projectId}
      userId={user.id}
      userName={user.name || user.email}
      mainSource={mainSource}
    />
  );
}
