import { fail, redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";

import { project } from "#lib/server/db/schema.ts";
import {
  cloneRemoteIntoProject,
  gitBundleObjectKey,
  parseGitRemote,
} from "#lib/server/git.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";
import { listUserProjects } from "#lib/server/projects/access.ts";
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

import type { Actions, PageServerLoad } from "./$types";

const textExt = /\.(tex|bib|sty|cls|bst|txt|md|json|toml|yaml|yml|csv)$/i;

export const load: PageServerLoad = async ({ locals, url, parent }) => {
  await parent();
  const currentUser = locals.user!;
  const view = url.searchParams.get("view") === "trash" ? "trash" : "all";
  const projects = await listUserProjects(locals.db, currentUser.id, view);

  return {
    userId: currentUser.id,
    userName: currentUser.name,
    userEmail: currentUser.email,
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
    const requestedOrgId =
      String(form.get("organizationId") || "").trim() || null;
    const org = await resolveUserOrganization(
      locals.db,
      locals.user.id,
      requestedOrgId,
    );
    if (!org) return fail(403, { error: "Organization access required" });

    const template = STARTER_TEMPLATES[templateId] ?? STARTER_TEMPLATES.blank!;
    const created = await createProjectWithFiles(locals.db, locals.s3, {
      organizationId: org.id,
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
    const res = await renameProject(locals.db, projectId, locals.user.id, name);
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  duplicate: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const org = await resolveUserOrganization(locals.db, locals.user.id);
    if (!org) return fail(403, { error: "Organization access required" });

    const res = await duplicateProject(
      locals.db,
      locals.s3,
      projectId,
      locals.user.id,
      org.id,
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    throw redirect(303, `/project/${res.project.id}`);
  },

  trash: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const res = await trashProject(locals.db, projectId, locals.user.id);
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  restore: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const res = await restoreProject(locals.db, projectId, locals.user.id);
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  setTags: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const raw = String(form.get("tags") || "");
    const names = raw
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const res = await setProjectTags(
      locals.db,
      projectId,
      locals.user.id,
      names,
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  delete: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const projectId = String(form.get("projectId") || "");
    const res = await permanentlyDeleteProject(
      locals.db,
      projectId,
      locals.user.id,
    );
    if (!res.ok) return fail(res.status, { error: res.error });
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
    const org = await resolveUserOrganization(locals.db, locals.user.id);
    if (!org) return fail(403, { error: "Organization access required" });

    const files = await Promise.all(
      uploaded.map(async (f) => {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const isText = textExt.test(f.name) || f.type.startsWith("text/");
        return {
          path: f.name,
          kind: (isText ? "text" : "binary") as "text" | "binary",
          content: isText ? new TextDecoder().decode(bytes) : bytes,
          contentType:
            f.type ||
            (isText ? "text/plain; charset=utf-8" : "application/octet-stream"),
        };
      }),
    );

    const created = await createProjectWithFiles(locals.db, locals.s3, {
      organizationId: org.id,
      name,
      files,
    });
    throw redirect(303, `/project/${created.id}`);
  },

  importGit: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    let remoteUrl: string;
    try {
      remoteUrl = parseGitRemote(String(form.get("gitUrl") || "").trim()).url;
    } catch (err) {
      return fail(400, {
        error: err instanceof Error ? err.message : "Invalid Git remote.",
      });
    }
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

    const org = await resolveUserOrganization(locals.db, locals.user.id);
    if (!org) return fail(403, { error: "Organization access required" });

    const projectId = crypto.randomUUID();
    const [created] = await locals.db
      .insert(project)
      .values({
        id: projectId,
        organizationId: org.id,
        name,
        gitUrl: remoteUrl,
        gitObjectKey: gitBundleObjectKey(projectId),
        gitBranch: branch ?? "main",
      })
      .returning();

    try {
      await cloneRemoteIntoProject(locals, {
        projectId: created.id,
        remoteUrl,
        branch,
        userId: locals.user.id,
      });
    } catch (err) {
      await locals.db.transaction(async (tx) => {
        await discardProject(tx, {
          organizationId: org.id,
          projectId: created.id,
        });
        await tx.delete(project).where(eq(project.id, created.id));
      });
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
