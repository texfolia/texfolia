import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";
import { projectOpenState } from "#/lib/builds/client";
import { duplicateProject } from "#/lib/projects/duplicate.server";
import { projectMainFile } from "#/lib/projects/main-file";
import { projectPaths } from "#/lib/projects/paths";
import {
  createProjectFromTemplate,
  importProjectFiles,
} from "#/lib/projects/project-import.server";
import {
  createProjectFromTemplateSchema,
  createProjectSchema,
  importProjectFilesSchema,
  projectIdSchema,
  projectTagsSchema,
  projectsPageSchema,
  renameProjectSchema,
} from "#/lib/projects/project.schema";
import {
  createProject,
  getProject,
  getProjects,
  renameProject,
  setProjectTags,
} from "#/lib/projects/projects.server";
import {
  getTrashedProjects,
  restoreProject,
  trashProject,
} from "#/lib/projects/trash.server";
import { CollaboratorLimitError } from "#/lib/sharing/collaborator-limits.server";
import {
  getSharedProject,
  redeemShareLink,
  resolveShareToken,
} from "#/lib/sharing/project-share-links.server";
import {
  clearShareCookie,
  readShareCookie,
} from "#/lib/sharing/share-cookie.server";

async function requireSession(redirectTo: string) {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(redirectTo);

  return { db: event.locals.web.db, userId: session.user.id };
}

export async function readProjects(redirectTo: string, cursor: string | null) {
  "use server";
  const { db, userId } = await requireSession(redirectTo);
  const url = new URL(redirectTo, requestEvent().request.url);
  if (url.searchParams.get("view") === "trash") {
    return {
      projects: (await getTrashedProjects({ db, userId })).map(
        ({ id, name }) => ({ id, name, canManage: true, tags: [] as string[] }),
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
    projects: projects.map(({ id, name, canManage, tags }) => ({
      id,
      name,
      canManage,
      tags,
    })),
    nextCursor,
  };
}

export const loadProjects = query(readProjects, "projects");

export async function importProject(
  input: v.InferInput<typeof importProjectFilesSchema>,
) {
  "use server";
  const { db, userId } = await requireSession("/projects");
  const data = v.parse(importProjectFilesSchema, input);
  const created = await importProjectFiles({
    db,
    bucket: env.SOURCES,
    ownerId: userId,
    data,
  });
  return created.id;
}

export async function addProject(
  name: string,
  id: string,
  templateId: string | null,
) {
  "use server";
  const { db, userId } = await requireSession("/projects");
  if (templateId) {
    const data = v.parse(createProjectFromTemplateSchema, { name, templateId });
    const created = await createProjectFromTemplate({
      db,
      bucket: env.SOURCES,
      ownerId: userId,
      data,
    });
    return created.id;
  }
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
      bucket: env.SOURCES,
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
      bucket: env.SOURCES,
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
      canWrite: project.canWrite,
      canComment: project.canComment,
      assistantAvailable: project.assistantAvailable,
      nodes: project.nodes,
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
export type WorkspaceProject = Extract<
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
      return (await duplicateProject({ ...args, bucket: env.SOURCES })).id;
  }
}
