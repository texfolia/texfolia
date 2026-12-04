import { createFileRoute, notFound, redirect } from "@tanstack/react-router";

import { openProject } from "#/lib/projects/project.functions";
import {
  loadGuest,
  loadMember,
  ProjectNotFound,
  ProjectPage,
} from "#/routes/project/$projectId/-components/project-page";

export const Route = createFileRoute("/project/$projectId")({
  ssr: false,
  validateSearch: (
    search: Record<string, unknown>,
  ): { thread?: string; view?: "scratchpad" } => ({
    thread:
      typeof search.thread === "string" && search.thread
        ? search.thread
        : undefined,
    view: search.view === "scratchpad" ? "scratchpad" : undefined,
  }),
  loader: async ({ params, context, location }) => {
    // Start downloading the likely shell while the project loads.
    void (context.appUser ? loadMember() : loadGuest()).catch(() => {});
    const opened = await openProject({ data: { projectId: params.projectId } });
    if (opened.kind === "sign-in")
      throw redirect({
        to: "/login",
        search: { redirectTo: location.pathname },
      });
    if (opened.kind === "missing") throw notFound();
    if (opened.kind === "revoked" || opened.kind === "collaborator-limit")
      return opened;
    if (opened.kind === "guest") {
      await loadGuest();
      return opened;
    }
    const { project, userId } = opened;
    // Loaders are part of every page's first bundle; the store is not.
    const [{ createProjectFilesStore }] = await Promise.all([
      import("#/providers/project-files-provider"),
      loadMember(),
      // The WebAssembly core reads texfolia.toml, so settings apply on first
      // render. Without it the workspace still opens, with the row's settings.
      import("@texfolia/lint")
        .then(({ initLint }) => initLint())
        .catch(() => {}),
    ]);
    const files = createProjectFilesStore({
      initial: project.nodes,
      projectId: project.id,
      initialSourceVersions: project.sourceVersions,
      commentsVersion: project.commentsVersion,
      gitVersion: project.gitVersion,
    });
    await files.nodes.preload();
    return { kind: "workspace" as const, project, userId, files };
  },
  head: ({ loaderData }) => ({
    meta: [
      ...(loaderData?.kind === "workspace" || loaderData?.kind === "guest"
        ? [{ title: `${loaderData.project.name} | Texfolia` }]
        : []),
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  remountDeps: ({ params }) => params.projectId,
  notFoundComponent: ProjectNotFound,
  component: ProjectPage,
});
