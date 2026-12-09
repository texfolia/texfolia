import { createFileRoute, notFound, redirect } from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";
import { sharedPdfFile } from "#/lib/compile/shared-pdf";
import { openProject } from "#/lib/projects/project.functions";
import {
  loadGuest,
  loadMember,
  ProjectNotFound,
} from "#/routes/project/$projectId/-components/project-page";

const ProjectPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (await import("#/routes/project/$projectId/-components/project-page"))
          .ProjectPage,
);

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
    if (import.meta.env.SSR) throw new Error("Client-only route");
    // While the project loads, start downloading the likely shell and, for
    // people signed in, the files store. Loaders are part of every page's
    // first bundle; none of these are.
    const signedIn = context.appUser !== null;
    void (signedIn ? loadMember() : loadGuest()).catch(() => {});
    const filesStore = signedIn
      ? import("#/lib/workspace/project-files-provider")
      : undefined;
    filesStore?.catch(() => {});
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
    // Start downloading pdfjs-dist and pdf.worker in parallel with the shell
    // and PDF binary as soon as we know a compiled PDF exists.
    if (sharedPdfFile(project.initialBuild))
      void import("#/routes/project/$projectId/-components/pdf-preload")
        .then(({ preloadPdfViewer }) => preloadPdfViewer())
        .catch(() => {});
    const [{ createProjectFilesStore }] = await Promise.all([
      filesStore ?? import("#/lib/workspace/project-files-provider"),
      loadMember(),
    ]);
    const files = createProjectFilesStore({
      initial: project.nodes,
      projectId: project.id,
      initialSourceVersions: project.sourceVersions,
      commentsVersion: project.commentsVersion,
      gitVersion: project.gitVersion,
      opened: project.opened && {
        ...project.opened,
        canWrite: project.canWrite,
        canComment: project.canComment,
      },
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
