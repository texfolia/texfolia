import { createFileRoute, notFound } from "@tanstack/react-router";

import { LoadingScreen } from "#lib/components/loading-screen.tsx";
import { GuestProjectView } from "#lib/components/project/guest-project-view.tsx";
import { ProjectWorkspace } from "#lib/components/project/project-workspace.tsx";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import {
  openProject,
  projectWorkspaceQuery,
} from "#lib/projects/workspace.functions.ts";
import { RequestError } from "#lib/request-error.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";

export const Route = createFileRoute("/project/$projectId")({
  // Only the browser knows the screen, and how the workspace was left.
  ssr: "data-only",
  // Pointing at a link loads the workspace's code, but does not open the project.
  preload: false,
  loader: async ({ context, location, params: { projectId } }) => {
    const { queryClient, user } = context;
    const [{ workspace, mainSource }] = await Promise.all([
      openProject({ data: projectId }).catch((cause: unknown) => {
        if (!(cause instanceof RequestError)) throw cause;
        requireSignIn({ context, location });
        throw notFound();
      }),
      user && queryClient.ensureQueryData(navigationQuery),
    ]);
    queryClient.setQueryData(
      projectWorkspaceQuery(projectId).queryKey,
      workspace,
    );
    return { projectName: workspace.projectName, mainSource };
  },
  head: ({ loaderData }) => ({
    meta: loaderData && [{ title: `${loaderData.projectName} | Texfolia` }],
  }),
  pendingComponent: LoadingScreen,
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
