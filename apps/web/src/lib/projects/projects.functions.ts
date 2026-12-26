import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import { project } from "#lib/server/db/schema.ts";
import {
  cloneRemoteIntoProject,
  gitBundleObjectKey,
  parseGitRemote,
} from "#lib/server/git.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";
import {
  listRecentProjects,
  listUserProjects,
} from "#lib/server/projects/access.ts";
import { isArchive, readArchive } from "#lib/server/projects/archive.ts";
import { discardProject } from "#lib/server/projects/garbage.ts";
import {
  createProjectWithFiles,
  duplicateProject,
  permanentlyDeleteProject,
  renameProject,
  restoreProject,
  setProjectTags,
  STARTER_TEMPLATES,
  trashProject,
} from "#lib/server/projects/lifecycle.ts";
import { requireUser } from "#lib/server/projects/request.ts";
import { readUpload } from "#lib/server/projects/uploads.ts";
import type { RequestContext } from "#lib/server/services.ts";
import { loadUserUsageMeters } from "#lib/server/usage.ts";

const id = v.pipe(v.string(), v.uuid());
const name = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(160));
const viewSchema = v.picklist(["all", "trash"]);

/** Everything that lists projects, so a change can refresh all of it at once. */
export const projectsKey = ["projects"] as const;

const loadProjects = createServerFn()
  .validator(viewSchema)
  .handler(({ context, data: view }) =>
    listUserProjects(context.db, requireUser(context).id, view),
  );

export const projectsQuery = (view: v.InferOutput<typeof viewSchema>) =>
  queryOptions({
    queryKey: [...projectsKey, view],
    queryFn: ({ signal }) => loadProjects({ data: view, signal }),
  });

const loadNavigation = createServerFn().handler(async ({ context }) => {
  const { id } = requireUser(context);
  const [recentProjects, usageMeters] = await Promise.all([
    listRecentProjects(context.db, id, 8),
    loadUserUsageMeters(context.db, id),
  ]);
  return { recentProjects, usageMeters };
});

export const navigationQuery = queryOptions({
  queryKey: [...projectsKey, "navigation"],
  queryFn: ({ signal }) => loadNavigation({ signal }),
});

const listTemplates = createServerFn().handler(() =>
  Object.entries(STARTER_TEMPLATES).map(([id, { label, description }]) => ({
    value: id,
    label: `${label} — ${description}`,
  })),
);

export const templatesQuery = queryOptions({
  queryKey: ["project-templates"],
  queryFn: () => listTemplates(),
  staleTime: Infinity,
});

async function requireOrganization(context: RequestContext) {
  const organization = await resolveUserOrganization(
    context.db,
    requireUser(context).id,
  );
  if (!organization)
    throw new RequestError(403, "Organization access required");
  return organization;
}

/** Starts a project from a template. Returns its id, like the imports below. */
export const createProject = createServerFn({ method: "POST" })
  .validator(v.object({ name, template: v.string() }))
  .handler(async ({ context, data: { name, template } }) => {
    const starter = STARTER_TEMPLATES[template];
    if (!starter) throw new RequestError(400, "Choose a template");
    const created = await createProjectWithFiles(context.db, context.s3, {
      organizationId: (await requireOrganization(context)).id,
      name,
      files: starter.files,
    });
    return created.id;
  });

const importSchema = v.object({
  name,
  files: v.pipe(v.array(v.file()), v.minLength(1)),
});

/** Takes a form with a `name` and `files`, or one ZIP archive of them. */
export const importFiles = createServerFn({ method: "POST" })
  .validator((form: FormData) =>
    v.parse(importSchema, {
      name: form.get("name"),
      files: form.getAll("files"),
    }),
  )
  .handler(async ({ context, data: { name, files } }) => {
    const organization = await requireOrganization(context);
    const [archive] = files;
    const created = await createProjectWithFiles(context.db, context.s3, {
      organizationId: organization.id,
      name,
      files:
        files.length === 1 && isArchive(archive!.name)
          ? readArchive(
              archive!.name,
              new Uint8Array(await archive!.arrayBuffer()),
            )
          : await Promise.all(
              files.map(async (file) => ({
                path: file.name,
                ...(await readUpload(file)),
              })),
            ),
    });
    return created.id;
  });

const messageOf = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

export const importGit = createServerFn({ method: "POST" })
  .validator(v.object({ name, url: v.pipe(v.string(), v.trim()) }))
  .handler(async ({ context, data }) => {
    const { db } = context;
    const { id: userId } = requireUser(context);
    let remoteUrl: string;
    try {
      remoteUrl = parseGitRemote(data.url).url;
    } catch (cause) {
      throw new RequestError(400, messageOf(cause, "Invalid Git remote."));
    }
    const { id: organizationId } = await requireOrganization(context);

    const projectId = crypto.randomUUID();
    await db.insert(project).values({
      id: projectId,
      organizationId,
      name: data.name,
      gitUrl: remoteUrl,
      gitObjectKey: gitBundleObjectKey(projectId),
      gitBranch: "main",
    });
    try {
      await cloneRemoteIntoProject(context, { projectId, remoteUrl, userId });
    } catch (cause) {
      await db.transaction(async (tx) => {
        await discardProject(tx, { organizationId, projectId });
        await tx.delete(project).where(eq(project.id, projectId));
      });
      throw new RequestError(
        400,
        `Could not clone repository: ${messageOf(cause, "unknown error")}`,
      );
    }
    return projectId;
  });

export const copyProject = createServerFn({ method: "POST" })
  .validator(id)
  .handler(async ({ context, data: projectId }) => {
    const organization = await requireOrganization(context);
    const result = await duplicateProject(
      context.db,
      context.s3,
      projectId,
      requireUser(context).id,
      organization.id,
    );
    if (!result.ok) throw new RequestError(result.status, result.error);
    return result.project.id;
  });

export const changeProject = createServerFn({ method: "POST" })
  .validator(
    v.variant("action", [
      v.object({ action: v.literal("rename"), projectId: id, name }),
      v.object({
        action: v.literal("tag"),
        projectId: id,
        tags: v.array(v.pipe(v.string(), v.trim(), v.toLowerCase())),
      }),
      v.object({
        action: v.picklist(["trash", "restore", "delete"]),
        projectId: id,
      }),
    ]),
  )
  .handler(async ({ context, data: change }) => {
    const { db } = context;
    const { projectId } = change;
    const { id: userId } = requireUser(context);
    const result = await (() => {
      switch (change.action) {
        case "rename":
          return renameProject(db, projectId, userId, change.name);
        case "tag":
          return setProjectTags(db, projectId, userId, change.tags);
        case "trash":
          return trashProject(db, projectId, userId);
        case "restore":
          return restoreProject(db, projectId, userId);
        case "delete":
          return permanentlyDeleteProject(db, projectId, userId);
      }
    })();
    if (!result.ok) throw new RequestError(result.status, result.error);
  });

export type ProjectChange = Parameters<typeof changeProject>[0]["data"];
