import { toolDefinition } from "@tanstack/ai";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

import {
  notifyCollaborationExternalWrite,
  notifyProjectReviewsChanged,
} from "#lib/server/collaboration.ts";
import {
  compileProject,
  getCompileJob,
  listCompileJobs,
} from "#lib/server/compile.ts";
import { runGitOperation } from "#lib/server/git.ts";
import {
  canComment,
  canManage,
  canWrite,
  createReviewDiscussion,
  listProjectNodes,
  listProjectReviews,
  projectAgentFiles,
  readNodeText,
  resolveProjectAccess,
  searchProjectFiles,
  writeProjectFileByPath,
} from "#lib/server/projects.ts";

const pathSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(1024));

export interface AgentProposal {
  id: string;
  path: string;
  summary: string;
  content: string;
  revision: string;
  status: "pending" | "accepted" | "rejected";
}

export function projectAgentTools(opts: {
  locals: App.Locals;
  projectId: string;
  userId: string;
  editPolicy: "deny" | "ask" | "allow";
  research: boolean;
  allowBuild: boolean;
  allowReview: boolean;
  allowGit: boolean;
  addProposal: (proposal: AgentProposal) => Promise<void>;
}) {
  const { locals, projectId, userId } = opts;
  const nodes = async () => {
    if (!(await resolveProjectAccess(locals.db, projectId, userId))) {
      throw new Error("Project access revoked.");
    }
    return listProjectNodes(locals.db, projectId);
  };
  const read = toolDefinition({
    name: "read_file",
    description:
      "Read a saved text file, including AGENTS.md instructions and project skill files.",
    inputSchema: toStandardJsonSchema(
      v.object({
        path: pathSchema,
        offset: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0)), 0),
      }),
    ),
  }).server(async ({ path, offset = 0 }) => {
    const file = (await nodes()).find(
      (node) => node.path === path.trim() && node.kind === "text",
    );
    if (!file) return { error: "File not found." };
    const content = await readNodeText(locals.sources, file.objectKey);
    const next = offset + 10_000;
    return {
      path,
      revision: file.objectKey,
      text: content.slice(offset, next),
      next: next < content.length ? next : null,
    };
  });
  const list = toolDefinition({
    name: "list_files",
    description:
      "List paths in the current project, optionally narrowed by a path prefix.",
    inputSchema: toStandardJsonSchema(
      v.object({ prefix: v.optional(v.string(), "") }),
    ),
  }).server(async ({ prefix = "" }) => ({
    files: (await nodes())
      .filter((file) => file.path.startsWith(prefix))
      .slice(0, 100)
      .map(({ path, kind }) => ({ path, kind })),
  }));
  const skills = toolDefinition({
    name: "list_skills",
    description:
      "Find project AGENTS.md instructions and .agents/skills/<name>/SKILL.md entry points. Use read_file to open relevant files.",
    inputSchema: toStandardJsonSchema(v.object({})),
  }).server(async () => projectAgentFiles(await nodes()));
  const search = toolDefinition({
    name: "search_files",
    description: "Find literal text in saved project files.",
    inputSchema: toStandardJsonSchema(
      v.object({
        query: v.pipe(v.string(), v.minLength(1), v.maxLength(120)),
        prefix: v.optional(v.string(), ""),
      }),
    ),
  }).server(async ({ query, prefix = "" }, ctx) => {
    if (!(await resolveProjectAccess(locals.db, projectId, userId))) {
      throw new Error("Project access revoked.");
    }
    return searchProjectFiles(locals.db, locals.sources, projectId, {
      query: query.trim(),
      prefix,
      signal: ctx?.abortSignal,
    });
  });
  const git = toolDefinition({
    name: "git_status",
    description: "Read local Git status and recent commit history.",
    inputSchema: toStandardJsonSchema(v.object({})),
  }).server(async () => {
    await nodes();
    return runGitOperation(locals.db, locals.sources, {
      projectId,
      action: "status",
    });
  });
  const gitDiff = toolDefinition({
    name: "git_diff",
    description: "Read the staged Git diff for a commit message or review.",
    inputSchema: toStandardJsonSchema(v.object({})),
  }).server(async () => {
    await nodes();
    const result = await runGitOperation(locals.db, locals.sources, {
      projectId,
      action: "diff",
      staged: true,
    });
    return typeof result.diff === "string" ? result.diff.slice(0, 12_000) : "";
  });
  const logs = toolDefinition({
    name: "compile_logs",
    description:
      "Read logs for a saved project build. Omit the job ID to read the most recent build.",
    inputSchema: toStandardJsonSchema(
      v.object({ jobId: v.optional(v.pipe(v.string(), v.uuid())) }),
    ),
  }).server(async ({ jobId }) => {
    await nodes();
    const job = jobId
      ? await getCompileJob(locals.db, projectId, jobId)
      : (await listCompileJobs(locals.db, projectId, 1))[0];
    return job
      ? { id: job.id, status: job.status, log: job.log.slice(-8000) }
      : null;
  });
  const review = toolDefinition({
    name: "list_reviews",
    description: "Read existing anchored discussions and suggestions.",
    inputSchema: toStandardJsonSchema(v.object({})),
  }).server(async () => {
    await nodes();
    return (await listProjectReviews(locals.db, projectId))
      .slice(0, 15)
      .map((item) => ({
        ...item,
        comments: item.comments
          .slice(-3)
          .map((entry) => ({ ...entry, body: entry.body.slice(0, 600) })),
      }));
  });
  const edit = toolDefinition({
    name: "replace_file",
    description:
      "Replace a saved text file using the exact revision from read_file. Approval may be required.",
    inputSchema: toStandardJsonSchema(
      v.object({
        path: pathSchema,
        revision: v.pipe(v.string(), v.minLength(1)),
        content: v.pipe(v.string(), v.maxLength(20_000)),
        summary: v.pipe(v.string(), v.minLength(1), v.maxLength(240)),
      }),
    ),
  }).server(async ({ path, revision, content, summary }, ctx) => {
    ctx?.abortSignal?.throwIfAborted();
    const access = await resolveProjectAccess(locals.db, projectId, userId);
    if (!access || !canWrite(access.role) || opts.editPolicy === "deny") {
      return { error: "File edits are disabled for this run." };
    }
    const file = (await listProjectNodes(locals.db, projectId)).find(
      (node) => node.path === path.trim() && node.kind === "text",
    );
    if (!file || file.objectKey !== revision)
      return { error: "File changed. Read the current revision." };
    if (opts.editPolicy === "ask") {
      const proposal = {
        id: crypto.randomUUID(),
        path,
        revision,
        content,
        summary,
        status: "pending",
      } as const;
      await opts.addProposal(proposal);
      return { status: "awaiting human approval", proposalId: proposal.id };
    }
    const saved = await writeProjectFileByPath(
      locals.db,
      locals.sources,
      projectId,
      path,
      content,
      { expectedObjectKey: revision },
    );
    if (!saved.ok) return { error: saved.error };
    await notifyCollaborationExternalWrite(
      locals.bindings,
      projectId,
      saved.nodeId,
      content,
    );
    return { status: "saved", path, revision: saved.objectKey };
  });
  const scholarly = toolDefinition({
    name: "scholarly_lookup",
    description:
      "Find scholarly citations by title or DOI. Send a bibliographic query, never unpublished manuscript text.",
    inputSchema: toStandardJsonSchema(
      v.object({
        query: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
      }),
    ),
  }).server(async ({ query }, ctx) => {
    const doi = query.trim().replace(/^https:\/\/doi\.org\//i, "");
    const byDoi = /^10\.\d{4,9}\/[!-~]+$/.test(doi);
    const url = new URL(
      byDoi
        ? `https://api.crossref.org/works/${encodeURIComponent(doi)}`
        : "https://api.crossref.org/works",
    );
    if (!byDoi) {
      url.searchParams.set("query.bibliographic", query);
      url.searchParams.set("rows", "5");
    }
    const timeout = AbortSignal.timeout(8000);
    const signal = ctx?.abortSignal
      ? AbortSignal.any([timeout, ctx.abortSignal])
      : timeout;
    const res = await fetch(url, { signal });
    if (!res.ok)
      return { error: `Crossref lookup returned HTTP ${res.status}` };
    type Citation = {
      title?: string[];
      DOI?: string;
      author?: { family?: string }[];
      published?: { "date-parts"?: number[][] };
    };
    const { message } = (await res.json()) as {
      message: Citation & { items?: Citation[] };
    };
    return (byDoi ? [message] : (message.items ?? [])).map((item) => ({
      title: item.title?.[0],
      source: item.DOI
        ? `https://doi.org/${encodeURIComponent(item.DOI).replace("%2F", "/")}`
        : undefined,
      year: item.published?.["date-parts"]?.[0]?.[0],
      authors: item.author?.slice(0, 8).map((person) => person.family),
    }));
  });
  const build = toolDefinition({
    name: "compile_project",
    description:
      "Compile the saved project using its configured engine and main file.",
    inputSchema: toStandardJsonSchema(v.object({})),
  }).server(async (_input, ctx) => {
    const access = await resolveProjectAccess(locals.db, projectId, userId);
    if (!opts.allowBuild || !access || !canWrite(access.role))
      return { error: "Compile permission required." };
    const result = await compileProject({
      db: locals.db,
      sources: locals.sources,
      artifacts: locals.artifacts,
      projectId,
      userId,
      signal: ctx?.abortSignal,
    });
    return { ...result, log: result.log.slice(-6000) };
  });
  const postFinding = toolDefinition({
    name: "post_review_finding",
    description: "Post an anchored review finding for human collaborators.",
    inputSchema: toStandardJsonSchema(
      v.object({
        path: pathSchema,
        quote: v.pipe(v.string(), v.minLength(1), v.maxLength(1200)),
        startLine: v.pipe(v.number(), v.integer(), v.minValue(1)),
        body: v.pipe(v.string(), v.minLength(1), v.maxLength(2000)),
      }),
    ),
  }).server(async ({ path, quote, startLine, body }, ctx) => {
    ctx?.abortSignal?.throwIfAborted();
    const access = await resolveProjectAccess(locals.db, projectId, userId);
    if (!opts.allowReview || !access || !canComment(access.role))
      return { error: "Review permission required." };
    const node = (await listProjectNodes(locals.db, projectId)).find(
      (node) => node.path === path.trim() && node.kind === "text",
    );
    if (!node) return { error: "File not found." };
    const content = await readNodeText(locals.sources, node.objectKey);
    const lines = quote.split("\n");
    const current = content
      .split(/\r?\n/)
      .slice(startLine - 1, startLine - 1 + lines.length)
      .join("\n");
    if (!current.includes(quote))
      return { error: "That quote no longer matches the selected lines." };
    const result = await createReviewDiscussion(
      locals.db,
      access,
      {
        id: userId,
        name: `Texfolia Agent · ${locals.user?.name ?? "Collaborator"}`,
        agent: true,
      },
      {
        nodeId: node.id,
        quote,
        body,
        startLine,
        endLine: startLine + lines.length - 1,
      },
    );
    if (result.ok)
      await notifyProjectReviewsChanged(locals.bindings, projectId);
    return result;
  });
  const gitAction = toolDefinition({
    name: "git_action",
    description:
      "Use Git on the current project. Stage files before committing. Push and pull contact the linked repository.",
    inputSchema: toStandardJsonSchema(
      v.object({
        action: v.picklist([
          "stage",
          "unstage",
          "commit",
          "createBranch",
          "switchBranch",
          "fetch",
          "pull",
          "push",
          "link",
          "unlink",
        ]),
        path: v.optional(pathSchema),
        branch: v.optional(v.pipe(v.string(), v.maxLength(255))),
        remoteUrl: v.optional(v.pipe(v.string(), v.maxLength(2048))),
        message: v.optional(v.pipe(v.string(), v.maxLength(2000))),
      }),
    ),
  }).server(async ({ action, ...args }, ctx) => {
    ctx?.abortSignal?.throwIfAborted();
    const access = await resolveProjectAccess(locals.db, projectId, userId);
    if (!opts.allowGit || !access || !canWrite(access.role))
      return { error: "Git write access required." };
    if ((action === "link" || action === "unlink") && !canManage(access.role)) {
      return { error: "Project manage access required." };
    }
    return runGitOperation(locals.db, locals.sources, {
      ...args,
      action,
      projectId,
      userId,
      bindings: locals.bindings,
      authorName: `${locals.user?.name ?? "Collaborator"} (Texfolia Agent)`,
      authorEmail: locals.user?.email,
    });
  });
  return [
    read,
    list,
    skills,
    search,
    git,
    gitDiff,
    logs,
    review,
    ...(opts.editPolicy !== "deny" ? [edit] : []),
    ...(opts.research ? [scholarly] : []),
    ...(opts.allowBuild ? [build] : []),
    ...(opts.allowReview ? [postFinding] : []),
    ...(opts.allowGit ? [gitAction] : []),
  ];
}
