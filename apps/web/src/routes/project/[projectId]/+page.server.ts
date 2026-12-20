import { error, fail, redirect } from "@sveltejs/kit";
import { and, desc, eq, isNull } from "drizzle-orm";

import { listCompileJobs } from "#lib/server/compile.ts";
import {
  project,
  projectCollaborator,
  projectComment,
  projectCommentThread,
  projectNode,
  projectShareLink,
  user,
} from "#lib/server/db/schema.ts";
import {
  buildNodePaths,
  canComment,
  canManage,
  canWrite,
  pickMainFile,
  readNodeText,
  resolveProjectAccess,
  sha256Hex,
} from "#lib/server/projects.ts";

import type { Actions, PageServerLoad } from "./$types";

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

  const [rawNodes, jobs, collaborators, shareLinks, threads, comments] =
    await Promise.all([
      locals.db
        .select()
        .from(projectNode)
        .where(
          and(
            eq(projectNode.projectId, params.projectId),
            isNull(projectNode.deletedAt),
          ),
        ),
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

  const nodes = buildNodePaths(rawNodes);
  const mainNode = pickMainFile(nodes, access.project.configMainFile);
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
    ? await locals.db
        .select({ id: project.id, title: project.name })
        .from(project)
        .where(
          and(eq(project.ownerId, locals.user.id), isNull(project.deletedAt)),
        )
        .orderBy(desc(project.updatedAt))
        .limit(10)
    : [];

  return {
    userId: locals.user?.id ?? "guest",
    userName: locals.user?.name ?? "Guest",
    isGuest: !locals.user,
    recentProjects,
    project: {
      id: access.project.id,
      name: access.project.name,
      configEngine: access.project.configEngine ?? "pdflatex",
      configMainFile:
        access.project.configMainFile ?? mainNode?.path ?? "main.tex",
      gitUrl: access.project.gitUrl,
      gitBranch: access.project.gitBranch,
    },
    role: access.role,
    canEdit: canWrite(access.role),
    canComment: canComment(access.role),
    canManage: canManage(access.role),
    collabTransport: (platform?.env?.COLLABORATION ? "websocket" : "sse") as
      "websocket" | "sse",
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
      startLine: t.startLine,
      authorName: t.authorName,
      createdAt: t.createdAt.toISOString(),
      comments: commentsByThread.get(t.id) ?? [],
    })),
  };
};

export const actions: Actions = {
  updateConfig: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canWrite(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const rawEngine = String(form.get("engine") || "pdflatex");
    const engine =
      rawEngine === "xelatex" || rawEngine === "lualatex"
        ? rawEngine
        : "pdflatex";
    const mainFile = String(form.get("mainFile") || "main.tex").trim();
    const rawName = form.get("name");
    const name =
      typeof rawName === "string" && rawName.trim().length > 0
        ? rawName.trim()
        : undefined;
    await locals.db
      .update(project)
      .set({
        configEngine: engine,
        configMainFile: mainFile || "main.tex",
        ...(name ? { name } : {}),
        updatedAt: new Date(),
      })
      .where(eq(project.id, params.projectId));
    return { ok: true };
  },

  createShareLink: async ({ params, request, locals, url }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user.id,
    );
    if (!access || !canManage(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const role = String(form.get("role") || "viewer") as
      "editor" | "reviewer" | "viewer";
    const rawBytes = crypto.getRandomValues(new Uint8Array(24));
    const token = Array.from(rawBytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const tokenHash = await sha256Hex(token);

    await locals.db.insert(projectShareLink).values({
      projectId: params.projectId,
      role,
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
    if (!access || !canManage(access.role))
      return fail(403, { error: "Forbidden" });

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
    if (!access || !canManage(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const email = String(form.get("email") || "")
      .trim()
      .toLowerCase();
    const role = String(form.get("role") || "editor") as
      "editor" | "reviewer" | "viewer";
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
        role,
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
    if (!access || !canManage(access.role))
      return fail(403, { error: "Forbidden" });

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
    if (!access || !canComment(access.role))
      return fail(403, { error: "Comment access required" });

    const form = await request.formData();
    const nodeId = String(form.get("nodeId") || "");
    const body = String(form.get("body") || "").trim();
    const kind =
      String(form.get("kind") || "comment") === "suggestion"
        ? "suggestion"
        : "comment";
    const quote = String(form.get("quote") || "").trim() || null;
    const lineRaw = Number(form.get("startLine") || form.get("line") || 0);
    if (!nodeId || !body) return fail(400, { error: "Comment body required" });

    const authorName = locals.user?.name ?? "Guest";
    const [thread] = await locals.db
      .insert(projectCommentThread)
      .values({
        projectId: params.projectId,
        nodeId,
        kind,
        status: "open",
        quote,
        startLine: lineRaw > 0 ? lineRaw : null,
        endLine: lineRaw > 0 ? lineRaw : null,
        authorId: locals.user?.id ?? null,
        authorName,
      })
      .returning();

    await locals.db.insert(projectComment).values({
      threadId: thread.id,
      projectId: params.projectId,
      authorId: locals.user?.id ?? null,
      authorName,
      body,
    });
    return { ok: true };
  },

  resolveComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canComment(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const threadId = String(form.get("threadId") || "");
    await locals.db
      .update(projectCommentThread)
      .set({
        status: "resolved",
        resolvedById: locals.user?.id ?? null,
        resolvedByName: locals.user?.name ?? "Guest",
        resolvedAt: new Date(),
      })
      .where(
        and(
          eq(projectCommentThread.id, threadId),
          eq(projectCommentThread.projectId, params.projectId),
        ),
      );
    return { ok: true };
  },

  rejectComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canComment(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const threadId = String(form.get("threadId") || "");
    await locals.db
      .update(projectCommentThread)
      .set({
        status: "rejected",
        resolvedById: locals.user?.id ?? null,
        resolvedByName: locals.user?.name ?? "Guest",
        resolvedAt: new Date(),
      })
      .where(
        and(
          eq(projectCommentThread.id, threadId),
          eq(projectCommentThread.projectId, params.projectId),
        ),
      );
    return { ok: true };
  },

  deleteComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canComment(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const threadId = String(form.get("threadId") || "");
    await locals.db
      .delete(projectCommentThread)
      .where(
        and(
          eq(projectCommentThread.id, threadId),
          eq(projectCommentThread.projectId, params.projectId),
        ),
      );
    return { ok: true };
  },

  reopenComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canComment(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const threadId = String(form.get("threadId") || "");
    await locals.db
      .update(projectCommentThread)
      .set({
        status: "open",
        resolvedById: null,
        resolvedByName: null,
        resolvedAt: null,
      })
      .where(
        and(
          eq(projectCommentThread.id, threadId),
          eq(projectCommentThread.projectId, params.projectId),
        ),
      );
    return { ok: true };
  },

  replyComment: async ({ params, request, locals, cookies }) => {
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access || !canComment(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const threadId = String(form.get("threadId") || "");
    const body = String(form.get("body") || "").trim();
    if (!threadId || !body) return fail(400, { error: "Reply required" });

    await locals.db.insert(projectComment).values({
      threadId,
      projectId: params.projectId,
      authorId: locals.user?.id ?? null,
      authorName: locals.user?.name ?? "Guest",
      body,
    });
    return { ok: true };
  },

  updateGit: async ({ params, request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const access = await resolveProjectAccess(
      locals.db,
      params.projectId,
      locals.user.id,
    );
    if (!access || !canManage(access.role))
      return fail(403, { error: "Forbidden" });

    const form = await request.formData();
    const gitUrl = String(form.get("gitUrl") || "").trim();
    const gitBranch = String(form.get("gitBranch") || "main").trim();

    if (!gitUrl) {
      await locals.db
        .update(project)
        .set({ gitUrl: null, gitObjectKey: null, gitBranch: null })
        .where(eq(project.id, params.projectId));
      return { ok: true };
    }

    await locals.db
      .update(project)
      .set({
        gitUrl,
        gitObjectKey: `projects/${params.projectId}/git/state.json`,
        gitBranch: gitBranch || "main",
      })
      .where(eq(project.id, params.projectId));
    return { ok: true };
  },
};
