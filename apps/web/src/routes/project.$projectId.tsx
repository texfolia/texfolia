import {
  createFileRoute,
  notFound,
  redirect,
  Link,
} from "@tanstack/react-router";
import { lazy } from "react";

import { LinkNoLongerWorks } from "#/components/link-no-longer-works";
import { sharedPdfFile } from "#/lib/compile/shared-pdf";
import { openProject } from "#/lib/projects/project.functions";
import { ProjectSharingLimit } from "#/lib/sharing/project-sharing-limit";

// The project's one URL, for editors, commenters, viewers, anonymous guests
// with a view link, and people without access alike. Each shell is its own
// chunk, so guests never download the editor and the server never bundles it.
const loadMember = () =>
  import.meta.env.SSR
    ? Promise.reject(new Error("Client-only workspace"))
    : import("#/components/project/member-workspace");

const loadGuest = () =>
  import.meta.env.SSR
    ? Promise.reject(new Error("Client-only workspace"))
    : import("#/components/project/guest-workspace");

const MemberWorkspace = import.meta.env.SSR
  ? () => null
  : lazy(async () => ({
      default: (await loadMember()).MemberWorkspace,
    }));

const GuestWorkspace = import.meta.env.SSR
  ? () => null
  : lazy(async () => ({
      default: (await loadGuest()).GuestWorkspace,
    }));

function ProjectPage() {
  const opened = Route.useLoaderData();
  const { thread, view } = Route.useSearch();
  if (opened.kind === "collaborator-limit") return <ProjectSharingLimit />;
  if (opened.kind === "revoked") return <LinkNoLongerWorks />;
  if (opened.kind === "guest")
    return <GuestWorkspace project={opened.project} />;
  return (
    <MemberWorkspace
      project={opened.project}
      files={opened.files}
      userId={opened.userId}
      initialThread={thread}
      initialView={view}
    />
  );
}

function ProjectNotFound() {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 px-6"
    >
      <h1 className="text-2xl">Project not found</h1>
      <p className="text-muted-foreground">
        It may have been deleted, or you don’t have access. Ask its owner to
        share it with you, or open the link they sent you.
      </p>
      <Link to="/projects" className="underline">
        Go to your projects
      </Link>
    </main>
  );
}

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
      void import("#/components/project/pdf-preload")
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
