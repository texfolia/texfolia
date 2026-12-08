import { getRouteApi, Link } from "@tanstack/react-router";
import { lazy } from "react";

import { LinkNoLongerWorks } from "#/components/link-no-longer-works";
import { ProjectSharingLimit } from "#/lib/sharing/project-sharing-limit";

const route = getRouteApi("/project/$projectId");

// The project's one URL, for editors, commenters, viewers, anonymous guests
// with a view link, and people without access alike. Each shell is its own
// chunk, so guests never download the editor and the server never bundles it.
export const loadMember = () =>
  import.meta.env.SSR
    ? Promise.reject(new Error("Client-only workspace"))
    : import("./member-workspace");

export const loadGuest = () =>
  import.meta.env.SSR
    ? Promise.reject(new Error("Client-only workspace"))
    : import("./guest-workspace");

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

export function ProjectPage() {
  const opened = route.useLoaderData();
  const { thread, view } = route.useSearch();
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

export function ProjectNotFound() {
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
