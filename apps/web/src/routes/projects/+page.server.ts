import { fail, redirect } from "@sveltejs/kit";
import { and, eq, inArray, isNull } from "drizzle-orm";

import {
  project,
  projectNode,
  projectTag,
  tag,
} from "#lib/server/db/schema.ts";
import { cloneRemoteIntoProject } from "#lib/server/git.ts";
import {
  buildNodePaths,
  createProjectWithFiles,
  listUserProjects,
  readNodeText,
  resolveProjectAccess,
  STARTER_TEMPLATES,
} from "#lib/server/projects.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.user) {
    throw redirect(
      302,
      `/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`,
    );
  }
  const view = url.searchParams.get("view") === "trash" ? "trash" : "all";
  const projects = await listUserProjects(locals.db, locals.user.id, view);

  return {
    userId: locals.user.id,
    userName: locals.user.name,
    userEmail: locals.user.email,
    view,
    projects,
    templates: Object.entries(STARTER_TEMPLATES).map(([id, t]) => ({
      id,
      label: t.label,
      description: t.description,
    })),
  };
};

export const actions: Actions = {
  create: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const name = String(form.get("name") || "Untitled Project").trim();
    const templateId = String(form.get("template") || "blank");
    const template = STARTER_TEMPLATES[templateId] ?? STARTER_TEMPLATES.blank!;

    const created = await createProjectWithFiles(locals.db, locals.sources, {
      ownerId: locals.user.id,
      name,
      files: template.files,
    });
    throw redirect(303, `/project/${created.id}`);
  },

  rename: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const name = String(form.get("name") || "").trim();
    if (!projectId || !name) return fail(400, { error: "Name required" });

    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user.id,
    );
    if (!access || access.role !== "owner")
      return fail(403, { error: "Forbidden" });

    await locals.db
      .update(project)
      .set({ name })
      .where(eq(project.id, projectId));
    return { ok: true };
  },

  duplicate: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user.id,
    );
    if (!access) return fail(404, { error: "Not found" });

    const nodes = await locals.db
      .select()
      .from(projectNode)
      .where(
        and(
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
        ),
      );
    const withPaths = buildNodePaths(nodes).filter((n) => n.kind === "text");
    const files = await Promise.all(
      withPaths.map(async (n) => ({
        path: n.path,
        content: await readNodeText(locals.sources, n.objectKey),
      })),
    );

    const copy = await createProjectWithFiles(locals.db, locals.sources, {
      ownerId: locals.user.id,
      name: `${access.project.name} (Copy)`,
      files: files.length ? files : STARTER_TEMPLATES.blank!.files,
    });
    throw redirect(303, `/project/${copy.id}`);
  },

  trash: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user.id,
    );
    if (!access || access.role !== "owner")
      return fail(403, { error: "Forbidden" });

    await locals.db
      .update(project)
      .set({ deletedAt: new Date() })
      .where(eq(project.id, projectId));
    return { ok: true };
  },

  restore: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    await locals.db
      .update(project)
      .set({ deletedAt: null })
      .where(
        and(eq(project.id, projectId), eq(project.ownerId, locals.user.id)),
      );
    return { ok: true };
  },

  setTags: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const raw = String(form.get("tags") || "");
    if (!projectId) return fail(400, { error: "Project required" });

    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user.id,
    );
    if (!access) return fail(404, { error: "Project not found" });

    const names = [
      ...new Set(
        raw
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];

    const userTags = await locals.db
      .select({ id: tag.id })
      .from(tag)
      .where(eq(tag.userId, locals.user.id));
    if (userTags.length > 0) {
      await locals.db.delete(projectTag).where(
        and(
          eq(projectTag.projectId, projectId),
          inArray(
            projectTag.tagId,
            userTags.map((t) => t.id),
          ),
        ),
      );
    }

    for (const name of names) {
      let [existing] = await locals.db
        .select()
        .from(tag)
        .where(and(eq(tag.userId, locals.user.id), eq(tag.name, name)))
        .limit(1);
      if (!existing) {
        [existing] = await locals.db
          .insert(tag)
          .values({ userId: locals.user.id, name, color: "#2563eb" })
          .returning();
      }
      await locals.db
        .insert(projectTag)
        .values({ projectId, tagId: existing.id })
        .onConflictDoNothing();
    }
    return { ok: true };
  },

  addTag: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const name = String(form.get("tag") || "").trim();
    if (!projectId || !name) return fail(400, { error: "Tag name required" });

    let [existing] = await locals.db
      .select()
      .from(tag)
      .where(and(eq(tag.userId, locals.user.id), eq(tag.name, name)))
      .limit(1);
    if (!existing) {
      [existing] = await locals.db
        .insert(tag)
        .values({ userId: locals.user.id, name, color: "#2563eb" })
        .returning();
    }
    await locals.db
      .insert(projectTag)
      .values({ projectId, tagId: existing.id })
      .onConflictDoNothing();
    return { ok: true };
  },

  delete: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user.id,
    );
    if (!access || access.role !== "owner")
      return fail(403, { error: "Forbidden" });

    await locals.db.delete(project).where(eq(project.id, projectId));
    return { ok: true };
  },

  importFiles: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const name = String(form.get("name") || "Imported Project").trim();
    const uploaded = form
      .getAll("files")
      .filter((f): f is File => f instanceof File && f.size > 0);
    if (uploaded.length === 0) {
      return fail(400, { error: "Select at least one file to import." });
    }
    const files = await Promise.all(
      uploaded.map(async (f) => ({ path: f.name, content: await f.text() })),
    );
    const created = await createProjectWithFiles(locals.db, locals.sources, {
      ownerId: locals.user.id,
      name,
      files,
    });
    throw redirect(303, `/project/${created.id}`);
  },

  importGit: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const remoteUrl = String(form.get("gitUrl") || "").trim();
    const branch = String(form.get("gitBranch") || "").trim() || undefined;
    const name =
      String(form.get("name") || "").trim() ||
      remoteUrl
        .split("/")
        .pop()
        ?.replace(/\.git$/, "") ||
      "Imported Git Project";
    if (!remoteUrl) {
      return fail(400, { error: "Enter a Git repository URL." });
    }
    const [created] = await locals.db
      .insert(project)
      .values({
        ownerId: locals.user.id,
        name,
        gitUrl: remoteUrl,
        gitBranch: branch ?? "main",
      })
      .returning();
    try {
      await cloneRemoteIntoProject(locals.db, locals.sources, {
        projectId: created.id,
        remoteUrl,
        branch,
      });
    } catch (err) {
      await locals.db
        .update(project)
        .set({ deletedAt: new Date() })
        .where(eq(project.id, created.id));
      return fail(400, {
        error:
          err instanceof Error
            ? `Could not clone repository: ${err.message}`
            : "Could not clone repository.",
      });
    }
    throw redirect(303, `/project/${created.id}`);
  },
};
