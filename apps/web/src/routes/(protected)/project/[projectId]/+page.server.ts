import { error, fail, redirect } from "@sveltejs/kit";
import { and, desc, eq } from "drizzle-orm";
import * as v from "valibot";

import { notifyCollaborationExternalWrite } from "#lib/server/collaboration.ts";
import { listCompileJobs } from "#lib/server/compile.ts";
import {
  projectCollaborator,
  projectComment,
  projectCommentThread,
  projectShareLink,
  user,
} from "#lib/server/db/schema.ts";
import {
  acceptTypedSuggestion,
  canComment,
  canManage,
  canWrite,
  createReviewDiscussion,
  createTypedSuggestion,
  deleteReviewThread,
  listProjectNodes,
  listRecentProjects,
  loadProjectConfig,
  pickMainFile,
  readNodeText,
  replyToReviewThread,
  resolveProjectAccess,
  sha256Hex,
  updateProjectConfig,
  updateReviewThreadStatus,
} from "#lib/server/projects.ts";

import type { Actions, PageServerLoad } from "./$types";

const shareRoleSchema = v.picklist(["editor", "reviewer", "viewer"]);

function optionalInt(raw: FormDataEntryValue | null): number | null {
  if (raw === null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export const load: PageServerLoad = async ({
  params,
  locals,
  cookies,
  url,
  platform,
}) => {
  const shareCookie = cookies.get("texfolia_share");
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    shareCookie,
  );

  if (!access) {
    if (!locals.user) {
      throw redirect(
        302,
        `/login?redirectTo=${encodeURIComponent(url.pathname)}`,
      );
    }
    throw error(404, "Project not found");
  }

  const [nodes, jobs, collaborators, shareLinks, threads, comments] =
    await Promise.all([
      listProjectNodes(locals.db, params.projectId),
      listCompileJobs(locals.db, params.projectId, 10),
      locals.db
        .select({
          userId: projectCollaborator.userId,
          role: projectCollaborator.role,
          name: user.name,
          email: user.email,
        })
        .from(projectCollaborator)
        .innerJoin(user, eq(user.id, projectCollaborator.userId))
        .where(eq(projectCollaborator.projectId, params.projectId)),
      canManage(access.role)
        ? locals.db
            .select()
            .from(projectShareLink)
            .where(eq(projectShareLink.projectId, params.projectId))
        : Promise.resolve([]),
      locals.db
        .select()
        .from(projectCommentThread)
        .where(eq(projectCommentThread.projectId, params.projectId))
        .orderBy(desc(projectCommentThread.updatedAt)),
      locals.db
        .select()
        .from(projectComment)
        .where(eq(projectComment.projectId, params.projectId)),
    ]);

  const resolvedConfig = await loadProjectConfig(
    locals.db,
    locals.sources,
    params.projectId,
    nodes,
  );
  const mainNode = pickMainFile(nodes, resolvedConfig.mainFile);
  const initialContent = mainNode
    ? await readNodeText(locals.sources, mainNode.objectKey)
    : "";

  const commentsByThread = new Map<
    string,
    { id: string; authorName: string; body: string; createdAt: string }[]
  >();
  for (const c of comments) {
    const list = commentsByThread.get(c.threadId) ?? [];
    list.push({
      id: c.id,
      authorName: c.authorName,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
    });
    commentsByThread.set(c.threadId, list);
  }

  const recentProjects = locals.user
    ? (await listRecentProjects(locals.db, locals.user.id, 10)).map((p) => ({
        id: p.id,
        title: p.name,
      }))
    : [];

  return {
    userId: locals.user?.id ?? "guest",
    userName: locals.user?.name ?? "Guest",
    isGuest: !locals.user,
    recentProjects,
    project: {
      id: access.project.id,
      name: access.project.name,
      configEngine: resolvedConfig.engine,
      configMainFile: resolvedConfig.mainFile,
      gitUrl: access.project.gitUrl,
      gitBranch: access.project.gitBranch,
    },
    role: access.role,
    canEdit: canWrite(access.role),
    canComment: canComment(access.role),
    canManage: canManage(access.role),
    collabEnabled: Boolean(platform?.env?.COLLABORATION),
    nodes,
    initialNodeId: mainNode?.id ?? null,
    initialContent,
    jobs,
    collaborators,
    shareLinks: shareLinks.map((l) => ({
      id: l.id,
      role: l.role,
      createdAt: l.createdAt.toISOString(),
    })),
    threads: threads.map((t) => ({
      id: t.id,
      nodeId: t.nodeId,
      kind: t.kind,
      status: t.status,
      quote: t.quote,
      suggestedText: t.suggestedText,
      contextBefore: t.contextBefore,
      contextAfter: t.contextAfter,
      fromOffset: t.fromOffset,
      toOffset: t.toOffset,
      startLine: t.startLine,
      endLine: t.endLine,
      authorName: t.authorName,
      createdAt: t.createdAt.toISOString(),
      comments: commentsByThread.get(t.id) ?? [],
    })),
  };
};

export const actions: Actions = {
  updateConfig: async ({ params, request, locals, platform, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canWrite(access.role)) {
      return fail(403, { error: "Forbidden" });
    }

    const form = await request.formData();
    const rawName = form.get("name");
    const rawEngine = form.get("engine");
    const rawMain = form.get("mainFile");

    const patch: Record<string, unknown> = {};
    if (typeof rawName === "string" && rawName.trim().length > 0) {
      patch.name = rawName.trim();
    }
    if (typeof rawEngine === "string" && rawEngine.trim().length > 0) {
      patch.engine = rawEngine.trim();
    }
    if (typeof rawMain === "string" && rawMain.trim().length > 0) {
      patch.mainFile = rawMain.trim();
    }

    const res = await updateProjectConfig(
      locals.db,
      locals.sources,
      params.projectId,
      patch,
      {
        canRename: canManage(access.role),
        onExternalWrite: (nodeId, text) => {
          void notifyCollaborationExternalWrite(
            platform?.env,
            params.projectId,
            nodeId,
            text,
          );
        },
      },
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    return {
      ok: true,
      engine: res.config.engine,
      mainFile: res.config.mainFile,
    };
  },

  createShareLink: async ({ params, request, locals, url }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user.id,
    );
    if (!access || !canManage(access.role)) {
      return fail(403, { error: "Forbidden" });
    }

    const form = await request.formData();
    const parsedRole = v.safeParse(
      shareRoleSchema,
      String(form.get("role") || "viewer"),
    );
    if (!parsedRole.success) return fail(400, { error: "Invalid share role" });

    const rawBytes = crypto.getRandomValues(new Uint8Array(24));
    const token = Array.from(rawBytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const tokenHash = await sha256Hex(token);

    await locals.db.insert(projectShareLink).values({
      projectId: params.projectId,
      role: parsedRole.output,
      tokenHash,
      createdBy: locals.user.id,
    });

    return { shareUrl: `${url.origin}/share/${token}` };
  },

  revokeShareLink: async ({ params, request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user.id,
    );
    if (!access || !canManage(access.role)) {
      return fail(403, { error: "Forbidden" });
    }

    const form = await request.formData();
    const linkId = String(form.get("linkId") || "");
    if (!linkId) return fail(400, { error: "Missing linkId" });

    await locals.db
      .delete(projectShareLink)
      .where(
        and(
          eq(projectShareLink.id, linkId),
          eq(projectShareLink.projectId, params.projectId),
        ),
      );
    return { ok: true };
  },

  addCollaborator: async ({ params, request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user.id,
    );
    if (!access || !canManage(access.role)) {
      return fail(403, { error: "Forbidden" });
    }

    const form = await request.formData();
    const email = String(form.get("email") || "")
      .trim()
      .toLowerCase();
    const parsedRole = v.safeParse(
      shareRoleSchema,
      String(form.get("role") || "editor"),
    );
    if (!parsedRole.success) {
      return fail(400, { error: "Invalid collaborator role" });
    }

    const [target] = await locals.db
      .select()
      .from(user)
      .where(eq(user.email, email))
      .limit(1);
    if (!target) return fail(404, { error: "No user found with that email." });

    await locals.db
      .insert(projectCollaborator)
      .values({
        projectId: params.projectId,
        userId: target.id,
        role: parsedRole.output,
      })
      .onConflictDoNothing();
    return { ok: true };
  },

  removeCollaborator: async ({ params, request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user.id,
    );
    if (!access || !canManage(access.role)) {
      return fail(403, { error: "Forbidden" });
    }

    const form = await request.formData();
    const userId = String(form.get("userId") || "");
    await locals.db
      .delete(projectCollaborator)
      .where(
        and(
          eq(projectCollaborator.projectId, params.projectId),
          eq(projectCollaborator.userId, userId),
        ),
      );
    return { ok: true };
  },

  addComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });

    const form = await request.formData();
    const actor = {
      id: locals.user?.id ?? null,
      name: locals.user?.name ?? "Guest",
    };
    const res = await createReviewDiscussion(locals.db, access, actor, {
      nodeId: String(form.get("nodeId") || ""),
      body: String(form.get("body") || ""),
      quote: String(form.get("quote") || "").trim() || null,
      contextBefore: (form.get("contextBefore") as string | null) ?? null,
      contextAfter: (form.get("contextAfter") as string | null) ?? null,
      fromOffset: optionalInt(form.get("fromOffset")),
      toOffset: optionalInt(form.get("toOffset")),
      startLine: optionalInt(form.get("startLine") ?? form.get("line")),
      endLine: optionalInt(
        form.get("endLine") ?? form.get("startLine") ?? form.get("line"),
      ),
    });
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true, threadId: res.threadId };
  },

  addSuggestion: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });

    const form = await request.formData();
    const actor = {
      id: locals.user?.id ?? null,
      name: locals.user?.name ?? "Guest",
    };
    const res = await createTypedSuggestion(locals.db, access, actor, {
      nodeId: String(form.get("nodeId") || ""),
      quote: String(form.get("quote") || ""),
      suggestedText: String(form.get("suggestedText") ?? ""),
      body: String(form.get("body") || ""),
      contextBefore: (form.get("contextBefore") as string | null) ?? null,
      contextAfter: (form.get("contextAfter") as string | null) ?? null,
      fromOffset: optionalInt(form.get("fromOffset")),
      toOffset: optionalInt(form.get("toOffset")),
      startLine: optionalInt(form.get("startLine") ?? form.get("line")),
      endLine: optionalInt(
        form.get("endLine") ?? form.get("startLine") ?? form.get("line"),
      ),
    });
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true, threadId: res.threadId };
  },

  acceptSuggestion: async ({ params, request, locals, platform, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });

    const form = await request.formData();
    const threadId = String(form.get("threadId") || "");
    const actor = {
      id: locals.user?.id ?? null,
      name: locals.user?.name ?? "Guest",
    };

    const res = await acceptTypedSuggestion(
      locals.db,
      locals.sources,
      access,
      actor,
      threadId,
      {
        onExternalWrite: (nodeId, text) => {
          void notifyCollaborationExternalWrite(
            platform?.env,
            params.projectId,
            nodeId,
            text,
          );
        },
      },
    );
    if (!res.ok)
      return fail(res.status, { error: res.error, reason: res.reason });
    return {
      ok: true,
      nodeId: res.nodeId,
      updatedText: res.updatedText,
      objectKey: res.objectKey,
    };
  },

  resolveComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });
    const form = await request.formData();
    const res = await updateReviewThreadStatus(
      locals.db,
      access,
      { id: locals.user?.id ?? null, name: locals.user?.name ?? "Guest" },
      String(form.get("threadId") || ""),
      "resolved",
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  rejectComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });
    const form = await request.formData();
    const res = await updateReviewThreadStatus(
      locals.db,
      access,
      { id: locals.user?.id ?? null, name: locals.user?.name ?? "Guest" },
      String(form.get("threadId") || ""),
      "rejected",
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  deleteComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });
    const form = await request.formData();
    const res = await deleteReviewThread(
      locals.db,
      access,
      { id: locals.user?.id ?? null, name: locals.user?.name ?? "Guest" },
      String(form.get("threadId") || ""),
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  reopenComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });
    const form = await request.formData();
    const res = await updateReviewThreadStatus(
      locals.db,
      access,
      { id: locals.user?.id ?? null, name: locals.user?.name ?? "Guest" },
      String(form.get("threadId") || ""),
      "open",
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },

  replyComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) return fail(404, { error: "Project not found" });
    const form = await request.formData();
    const res = await replyToReviewThread(
      locals.db,
      access,
      { id: locals.user?.id ?? null, name: locals.user?.name ?? "Guest" },
      {
        threadId: String(form.get("threadId") || ""),
        body: String(form.get("body") || ""),
      },
    );
    if (!res.ok) return fail(res.status, { error: res.error });
    return { ok: true };
  },
};
