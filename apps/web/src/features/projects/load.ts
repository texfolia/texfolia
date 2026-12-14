import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { projectOpenState } from "~/features/builds/client";
import { duplicateProject } from "~/features/projects/duplicate.server";
import { projectMainFile } from "~/features/projects/main-file";
import { projectPaths } from "~/features/projects/paths";
import { importProjectFiles } from "~/features/projects/project-import.server";
import {
  createProjectSchema,
  importProjectFilesSchema,
  projectIdSchema,
  projectTagsSchema,
  projectsPageSchema,
  renameProjectSchema,
} from "~/features/projects/project.schema";
import {
  createProject,
  getProject,
  getProjects,
  getRecentProjects,
  renameProject,
  setProjectTags,
} from "~/features/projects/projects.server";
import {
  getTrashedProjects,
  restoreProject,
  trashProject,
} from "~/features/projects/trash.server";
import { CollaboratorLimitError } from "~/features/sharing/collaborator-limits.server";
import {
  getSharedProject,
  redeemShareLink,
  resolveShareToken,
} from "~/features/sharing/project-share-links.server";
import {
  clearShareCookie,
  readShareCookie,
} from "~/features/sharing/share-cookie.server";
import { loginRedirect, readSession, requestEvent } from "~/lib/auth/session";
import { withBuckets } from "~/lib/storage/buckets";

async function requireSession(redirectTo: string) {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(redirectTo);

  return { db: event.locals.web.db, userId: session.user.id };
}

export type ProjectPerson = {
  id: string;
  name: string;
  image: string | null;
  role: string;
};

/** A row of the projects list; `changedAt` is when a trashed one was deleted. */
export type ProjectRow = {
  id: string;
  name: string;
  canManage: boolean;
  tags: string[];
  people: ProjectPerson[];
  changedAt: Date;
};

export async function readProjects(redirectTo: string, cursor: string | null) {
  "use server";
  const { db, userId } = await requireSession(redirectTo);
  const url = new URL(redirectTo, requestEvent().request.url);
  if (url.searchParams.get("view") === "trash") {
    return {
      projects: (await getTrashedProjects({ db, userId })).map(
        ({ id, name, deletedAt }): ProjectRow => ({
          id,
          name,
          canManage: true,
          tags: [],
          people: [],
          changedAt: deletedAt,
        }),
      ),
      nextCursor: null,
    };
  }
  const paging = v.safeParse(projectsPageSchema, {
    cursor: cursor ?? undefined,
  });
  const { projects, nextCursor } = await getProjects({
    db,
    userId,
    ...(paging.success ? paging.output : {}),
  });
  return {
    projects: projects.map(
      ({ id, name, canManage, tags, people, updatedAt }): ProjectRow => ({
        id,
        name,
        canManage,
        tags,
        people,
        changedAt: updatedAt,
      }),
    ),
    nextCursor,
  };
}

export const loadProjects = query(readProjects, "projects");

export async function readRecentProjects(redirectTo: string) {
  "use server";
  const { db, userId } = await requireSession(redirectTo);
  return getRecentProjects({ db, userId, limit: 8 });
}

export const loadRecentProjects = query(readRecentProjects, "recent-projects");

export async function importProject(
  input: v.InferInput<typeof importProjectFilesSchema>,
) {
  "use server";
  const { db, userId } = await requireSession("/projects");
  const data = v.parse(importProjectFilesSchema, input);
  const created = await importProjectFiles({
    db,
    bucket: withBuckets(env).SOURCES,
    ownerId: userId,
    data,
  });
  return created.id;
}

export async function addProject(name: string, id: string) {
  "use server";
  const { db, userId } = await requireSession("/projects");
  const data = v.parse(createProjectSchema, { id, name });
  await createProject({ db, ownerId: userId, data });
  return data.id;
}

export async function readProject(projectId: string) {
  "use server";
  const id = v.parse(projectIdSchema, { projectId }).projectId;
  const event = requestEvent();
  const { db } = event.locals.web;
  const session = await (event.locals.session ??= readSession(event));
  const token = readShareCookie(event.request.headers.get("cookie"), id);
  const clearCookie = () => {
    event.response?.headers.append(
      "Set-Cookie",
      clearShareCookie(id, new URL(event.request.url).protocol === "https:"),
    );
  };
  event.response?.headers.set("Cache-Control", "private, no-store");

  if (!session) {
    if (!token) throw loginRedirect(`/project/${id}`);
    const link = await resolveShareToken(db, token);
    if (link?.projectId === id && link.role !== "viewer")
      throw loginRedirect(`/project/${id}`);
    const guest = await getSharedProject({
      db,
      token,
      projectId: id,
      bucket: withBuckets(env).SOURCES,
    });
    if (guest) {
      return {
        kind: "guest" as const,
        project: {
          id,
          name: guest.name,
          mainFile: projectMainFile(projectPaths(guest.nodes), guest.mainFile),
          documents: projectDocuments(guest.nodes),
        },
      };
    }
    clearCookie();
    return { kind: "unavailable" as const };
  }

  const userId = session.user.id;
  if (token) {
    try {
      await redeemShareLink({
        db,
        token,
        userId,
        live: { collaboration: env.COLLABORATION, builds: env.BUILDS },
      });
    } catch (error) {
      if (!(error instanceof CollaboratorLimitError)) throw error;
      return { kind: "collaborator-limit" as const };
    } finally {
      clearCookie();
    }
  }

  let project: Awaited<ReturnType<typeof getProject>>;
  try {
    project = await getProject({
      db,
      ownerId: userId,
      projectId: id,
      bucket: withBuckets(env).SOURCES,
      openState: projectOpenState,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Project not found") {
      if (event.response) event.response.status = 404;
      return { kind: "unavailable" as const };
    }
    throw error;
  }
  const paths = projectPaths(project.nodes);
  return {
    kind: "member" as const,
    project: {
      id,
      userId,
      name: project.name,
      gitBranch: project.gitBranch,
      canWrite: project.canWrite,
      canComment: project.canComment,
      nodes: project.nodes,
      sourceContents: project.sourceContents,
      sourceVersions: project.sourceVersions,
      configuredMainFile: project.mainFile,
      toolchain: project.initialConfig,
      initialBuild: project.initialBuild,
      mainFile: projectMainFile(paths, project.mainFile),
      documents: projectDocuments(project.nodes),
    },
  };
}

export function projectDocuments(nodes: Parameters<typeof projectPaths>[0]) {
  const paths = projectPaths(nodes);
  return nodes.flatMap((node) => {
    const path = paths.get(node.id);
    return path && node.kind !== "folder"
      ? [{ id: node.id, path, kind: node.kind }]
      : [];
  });
}

export const loadProject = query(readProject, "project");
export type MemberProject = Extract<
  Awaited<ReturnType<typeof readProject>>,
  { kind: "member" }
>["project"];
export type GuestProject = Extract<
  Awaited<ReturnType<typeof readProject>>,
  { kind: "guest" }
>["project"];

const projectActionSchema = v.variant("type", [
  v.object({ type: v.literal("rename"), ...renameProjectSchema.entries }),
  v.object({ type: v.literal("tag"), ...projectTagsSchema.entries }),
  v.object({ type: v.literal("trash"), ...projectIdSchema.entries }),
  v.object({ type: v.literal("restore"), ...projectIdSchema.entries }),
  v.object({ type: v.literal("duplicate"), ...projectIdSchema.entries }),
]);

export type ProjectAction = v.InferInput<typeof projectActionSchema>;

export async function changeProject(input: ProjectAction) {
  "use server";
  const action = v.parse(projectActionSchema, input);
  const { db, userId } = await requireSession("/projects");
  const args = { db, userId, projectId: action.projectId };
  switch (action.type) {
    case "rename":
      await renameProject({ db, ownerId: userId, data: action });
      return null;
    case "tag":
      await setProjectTags({ db, ownerId: userId, data: action });
      return null;
    case "trash":
      await trashProject({
        ...args,
        live: { collaboration: env.COLLABORATION, builds: env.BUILDS },
      });
      return null;
    case "restore":
      await restoreProject(args);
      return null;
    case "duplicate":
      return (
        await duplicateProject({ ...args, bucket: withBuckets(env).SOURCES })
      ).id;
  }
}
