import { toolDefinition } from "@tanstack/ai";
import { compileEngines } from "@texfolia/latex";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

import type {
  AgentAction,
  AgentDecision,
} from "#lib/projects/agent-settings.ts";
import {
  announce,
  editDocument,
  readDocument,
  storedRevision,
  writeFile,
} from "#lib/server/collaboration.ts";
import type { TextEdit } from "#lib/server/collaboration/doc.ts";
import {
  compileProject,
  getCompileJob,
  listCompileJobs,
} from "#lib/server/compile.ts";
import { gitOperationSchema, runGitOperation } from "#lib/server/git.ts";
import {
  canComment,
  canManage,
  canWrite,
  type ProjectAccess,
  type ProjectRole,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";
import { collectGarbage } from "#lib/server/projects/garbage.ts";
import {
  applyReviewOperation,
  listProjectReviews,
} from "#lib/server/projects/reviews.ts";
import {
  deleteProjectNode,
  ensureFolderPath,
  listProjectNodes,
  normalizeRelativePath,
  projectAgentFiles,
  type ProjectNodeWithPath,
  readNodeBytes,
  renameOrMoveProjectNode,
} from "#lib/server/projects/tree.ts";
import type { Services } from "#lib/server/services.ts";

const uuid = v.pipe(v.string(), v.uuid());
const path = v.pipe(v.string(), v.regex(/\S/), v.maxLength(1024));
const line = v.pipe(v.number(), v.integer(), v.minValue(1));
const body = v.pipe(v.string(), v.regex(/\S/), v.maxLength(10_000));
const encoding = v.optional(v.picklist(["utf8", "base64"]), "utf8");
const { message, remoteUrl, branch, force } = gitOperationSchema.entries;

const maxMatches = 200;

export type ToolActor = {
  id: string;
  name: string;
  email: string;
  agent: boolean;
};

/** Where a file or folder is. */
type Place = { name: string; parentId: string | null };

/** A change that can be taken back without keeping the files it was made to. */
export type ProjectChange = { nodeId: string; path: string } & (
  | { kind: "edit"; undo: TextEdit[] }
  | { kind: "create"; revision: string }
  | { kind: "move"; from: Place; to: Place }
);

type Call = {
  projectId: string;
  access: ProjectAccess;
  signal?: AbortSignal;
};

/** Turns a refusal into the error a model or MCP client is told about. */
function expectOk<Result extends { ok: boolean }>(
  result: Result,
): Extract<Result, { ok: true }> {
  if (!result.ok)
    throw new Error(
      "error" in result && typeof result.error === "string"
        ? result.error
        : "The change was refused.",
    );
  return result as Extract<Result, { ok: true }>;
}

function decodeBase64(content: string) {
  const bytes = Buffer.from(content, "base64");
  if (bytes.toString("base64") !== content)
    throw new Error("Binary content must use standard padded base64.");
  return bytes;
}

/**
 * What an agent or MCP client can do to a project. Every call checks the
 * person's current role, and reads and changes the text collaborators see.
 */
export function projectTools(opts: {
  services: Services;
  actor: ToolActor;
  /** Without it, each call names the project it is for. */
  projectId?: string;
  /** Whether a call may run, needs approval first, or is not offered. */
  decide: (action: AgentAction) => AgentDecision;
  /** The most text one result may take of the model's context. */
  pageCharacters?: number;
  beforeBuild?: () => Promise<void>;
  /** Keeps how to take a change back, and returns a name for it. */
  recordChange?: (change: ProjectChange) => Promise<string | undefined>;
}) {
  const { services, actor, decide } = opts;
  const { db, s3 } = services;
  const page = opts.pageCharacters ?? Infinity;

  /** Defines a tool, or nothing when this caller may not use it. */
  const tool = <Fields extends v.ObjectEntries>(spec: {
    name: string;
    description: string;
    fields: Fields;
    action?: AgentAction;
    permits?: (role: ProjectRole) => boolean;
    run: (
      input: v.InferOutput<v.ObjectSchema<Fields, undefined>>,
      call: Call,
    ) => Promise<unknown>;
  }) => {
    const decision = spec.action ? decide(spec.action) : "allow";
    if (decision === "deny") return [];
    const input = v.object(spec.fields);
    const schema: v.GenericSchema<Record<string, unknown>> = opts.projectId
      ? input
      : v.object({ projectId: uuid, ...spec.fields });
    return [
      toolDefinition({
        name: spec.name,
        description: spec.description,
        inputSchema: toStandardJsonSchema(schema),
        needsApproval: decision === "ask",
      }).server(async (raw, ctx) => {
        ctx?.abortSignal?.throwIfAborted();
        const projectId =
          opts.projectId ??
          v.parse(v.object({ projectId: uuid }), raw).projectId;
        const access = await resolveProjectAccess(db, projectId, actor.id);
        if (!access) throw new Error("Project not found.");
        if (spec.permits && !spec.permits(access.role))
          throw new Error("You do not have permission to do that.");
        return spec.run(v.parse(input, raw), {
          projectId,
          access,
          signal: ctx?.abortSignal,
        });
      }),
    ];
  };

  const findFile = async <Kind extends ProjectNodeWithPath["kind"]>(
    projectId: string,
    wanted: string,
    ...kinds: Kind[]
  ) => {
    const target = normalizeRelativePath(wanted);
    const node = (await listProjectNodes(db, projectId)).find(
      (item) => item.path === target && (kinds as string[]).includes(item.kind),
    );
    if (!node) throw new Error(`File not found: ${wanted}`);
    return node;
  };

  const review = async (
    operation: Parameters<typeof applyReviewOperation>[3],
    { access }: Call,
  ) => expectOk(await applyReviewOperation(services, access, actor, operation));

  const recorded = async <Result extends object>(
    result: Result,
    change: ProjectChange,
  ) => {
    const changeId = await opts.recordChange?.(change);
    return changeId ? { ...result, changeId } : result;
  };

  const git = (
    operation: Omit<Parameters<typeof runGitOperation>[1], "projectId">,
    { projectId }: Call,
  ) =>
    runGitOperation(services, {
      ...operation,
      projectId,
      userId: actor.id,
      authorName: actor.agent ? `${actor.name} (Texfolia Agent)` : actor.name,
      authorEmail: actor.email,
    });

  return [
    ...tool({
      name: "list_files",
      description: "List the files and folders in the project.",
      fields: { prefix: v.optional(v.string(), "") },
      run: async ({ prefix }, { projectId }) => ({
        files: (await listProjectNodes(db, projectId))
          .filter((node) => node.path.startsWith(prefix))
          .map((node) => ({ path: node.path, kind: node.kind })),
      }),
    }),
    ...tool({
      name: "read_file",
      description:
        "Read a file as collaborators see it now, with the revision that replace_file needs. Long files come in parts: continue from nextLine.",
      fields: { path, startLine: v.optional(line), endLine: v.optional(line) },
      run: async (input, { projectId }) => {
        const node = await findFile(projectId, input.path, "text", "binary");
        if (node.kind === "binary") {
          if (page !== Infinity)
            throw new Error(`${node.path} is a binary file.`);
          const bytes = await readNodeBytes(s3, node.objectKey);
          return {
            path: node.path,
            encoding: "base64",
            content: Buffer.from(bytes).toString("base64"),
            revision: storedRevision(node),
          };
        }
        const { text, revision } = await readDocument(db, s3, projectId, node);
        const lines = text.split(/(?<=\n)/);
        const start = (input.startLine ?? 1) - 1;
        const wanted = lines.slice(start, input.endLine);
        let content = "";
        let taken = 0;
        for (const next of wanted) {
          if (taken && content.length + next.length > page) break;
          content += next;
          taken++;
        }
        return {
          path: node.path,
          encoding: "utf8",
          content,
          revision,
          startLine: start + 1,
          totalLines: lines.length,
          ...(taken < wanted.length && { nextLine: start + taken + 1 }),
        };
      },
    }),
    ...tool({
      name: "search_files",
      description:
        "Find literal text in the project's current files. Returns paths and line numbers.",
      fields: {
        query: v.pipe(v.string(), v.minLength(1)),
        prefix: v.optional(v.string(), ""),
      },
      run: async ({ query, prefix }, { projectId, signal }) => {
        const needle = query.toLowerCase();
        const matches: { path: string; line: number; text: string }[] = [];
        for (const node of await listProjectNodes(db, projectId)) {
          if (node.kind !== "text" || !node.path.startsWith(prefix)) continue;
          signal?.throwIfAborted();
          const { text } = await readDocument(db, s3, projectId, node);
          for (const [index, content] of text.split("\n").entries()) {
            const at = content.toLowerCase().indexOf(needle);
            if (at === -1) continue;
            if (matches.length === maxMatches)
              return { matches, truncated: true };
            matches.push({
              path: node.path,
              line: index + 1,
              text: content.slice(
                Math.max(0, at - 80),
                at + needle.length + 80,
              ),
            });
          }
        }
        return { matches, truncated: false };
      },
    }),
    ...tool({
      name: "list_skills",
      description:
        "Find the project's AGENTS.md instructions and .agents/skills/<name>/SKILL.md entry points. Open them with read_file.",
      fields: {},
      run: async (_input, { projectId }) =>
        projectAgentFiles(await listProjectNodes(db, projectId)),
    }),
    ...tool({
      name: "edit_file",
      description:
        "Change passages of a text file. Each oldText must appear exactly once in the current file. Either all edits apply or none do.",
      action: "edit",
      permits: canWrite,
      fields: {
        path,
        edits: v.pipe(
          v.array(
            v.object({
              oldText: v.pipe(v.string(), v.minLength(1)),
              newText: v.string(),
            }),
          ),
          v.minLength(1),
        ),
      },
      run: async (input, { projectId }) => {
        const node = await findFile(projectId, input.path, "text");
        const { revision, undo } = expectOk(
          await editDocument(projectId, node.id, { edits: input.edits }),
        );
        return recorded(
          { path: node.path, revision },
          { kind: "edit", nodeId: node.id, path: node.path, undo },
        );
      },
    }),
    ...tool({
      name: "replace_file",
      description:
        "Replace the whole content of a file, given the revision read_file returned. Prefer edit_file for text.",
      action: "edit",
      permits: canWrite,
      fields: {
        path,
        content: v.string(),
        encoding,
        revision: v.pipe(v.string(), v.minLength(1)),
      },
      run: async (input, { projectId }) => {
        const written = expectOk(
          await writeFile(db, s3, projectId, {
            path: input.path,
            content:
              input.encoding === "base64"
                ? decodeBase64(input.content)
                : input.content,
            revision: input.revision,
          }),
        );
        await collectGarbage(db, s3, projectId);
        await announce(projectId, "project-changed");
        const { nodeId, path, revision, undo } = written;
        const result = { path, revision };
        return undo
          ? recorded(result, { kind: "edit", nodeId, path, undo })
          : result;
      },
    }),
    ...tool({
      name: "create_file",
      description: "Create a file, and the folders in its path.",
      action: "files",
      permits: canWrite,
      fields: { path, content: v.string(), encoding },
      run: async (input, { projectId }) => {
        const written = expectOk(
          await writeFile(db, s3, projectId, {
            path: input.path,
            content:
              input.encoding === "base64"
                ? decodeBase64(input.content)
                : input.content,
            revision: null,
          }),
        );
        await announce(projectId, "project-changed");
        const { nodeId, path, revision } = written;
        return recorded(
          { path, revision },
          { kind: "create", nodeId, path, revision },
        );
      },
    }),
    ...tool({
      name: "move_file",
      description: "Move or rename a file or folder.",
      action: "files",
      permits: canWrite,
      fields: { path, newPath: path },
      run: async (input, { projectId }) => {
        const node = await findFile(
          projectId,
          input.path,
          "text",
          "binary",
          "folder",
        );
        const target = normalizeRelativePath(input.newPath);
        if (!target) throw new Error("Invalid file path");
        const nodes = await listProjectNodes(db, projectId);
        if (nodes.some((item) => item.id !== node.id && item.path === target))
          throw new Error(`${target} already exists.`);
        const folders = target.split("/");
        const to = {
          name: folders.pop()!,
          parentId: await ensureFolderPath(db, projectId, folders.join("/")),
        };
        expectOk(
          await renameOrMoveProjectNode(db, projectId, {
            nodeId: node.id,
            ...to,
          }),
        );
        await announce(projectId, "project-changed");
        return recorded(
          { path: target },
          {
            kind: "move",
            nodeId: node.id,
            path: target,
            from: { name: node.name, parentId: node.parentId },
            to,
          },
        );
      },
    }),
    ...tool({
      name: "delete_file",
      description: "Delete a file, or a folder and everything in it.",
      action: "files",
      permits: canWrite,
      fields: { path },
      run: async (input, { projectId }) => {
        const node = await findFile(
          projectId,
          input.path,
          "text",
          "binary",
          "folder",
        );
        expectOk(await deleteProjectNode(db, projectId, node.id));
        await collectGarbage(db, s3, projectId);
        await announce(projectId, "project-changed");
        return { deleted: node.path };
      },
    }),
    ...tool({
      name: "compile",
      description:
        "Build the current project to PDF. The engine and main file default to the project's settings.",
      action: "build",
      permits: canWrite,
      fields: {
        engine: v.optional(v.picklist(compileEngines)),
        mainFile: v.optional(path),
        expectedSourceRevision: v.optional(
          v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
        ),
      },
      run: async (input, { projectId, signal }) => {
        await opts.beforeBuild?.();
        const result = await compileProject({
          ...input,
          db,
          sources: s3,
          projectId,
          userId: actor.id,
          signal,
        });
        return { ...result, log: tail(result.log, page) };
      },
    }),
    ...tool({
      name: "read_compile_logs",
      description:
        "Read the log of a build. Omit the job ID for the most recent build.",
      fields: { jobId: v.optional(uuid) },
      run: async ({ jobId }, { projectId }) => {
        const job = jobId
          ? await getCompileJob(db, projectId, jobId)
          : (await listCompileJobs(db, projectId, 1))[0];
        if (!job) throw new Error("No build found.");
        return { ...job, log: tail(job.log, page) };
      },
    }),
    ...tool({
      name: "list_reviews",
      description: "Read the comments, replies and suggestions on the project.",
      fields: {},
      run: async (_input, { projectId }) => listProjectReviews(db, projectId),
    }),
    ...tool({
      name: "add_comment",
      description:
        "Comment on a passage of a file. Quote the passage exactly as it is in the file.",
      action: "review",
      permits: canComment,
      fields: {
        path,
        quote: v.pipe(v.string(), v.minLength(1)),
        startLine: v.optional(line),
        body,
      },
      run: async ({ path, ...comment }, call) =>
        review(
          {
            action: "comment",
            projectId: call.projectId,
            nodeId: (await findFile(call.projectId, path, "text")).id,
            ...comment,
          },
          call,
        ),
    }),
    ...tool({
      name: "suggest_change",
      description:
        "Suggest replacement text for a passage, for someone to accept or reject later.",
      action: "review",
      permits: canComment,
      fields: {
        path,
        quote: v.pipe(v.string(), v.minLength(1)),
        startLine: v.optional(line),
        suggestedText: v.string(),
        body: v.optional(body),
      },
      run: async ({ path, ...suggestion }, call) =>
        review(
          {
            action: "suggest",
            projectId: call.projectId,
            nodeId: (await findFile(call.projectId, path, "text")).id,
            ...suggestion,
          },
          call,
        ),
    }),
    ...tool({
      name: "reply_to_review",
      description: "Reply to a comment or suggestion.",
      action: "review",
      permits: canComment,
      fields: { threadId: uuid, body },
      run: (input, call) =>
        review({ action: "reply", projectId: call.projectId, ...input }, call),
    }),
    ...tool({
      name: "update_review",
      description: "Resolve, reject, reopen or delete a comment or suggestion.",
      action: "review",
      permits: canComment,
      fields: {
        threadId: uuid,
        action: v.picklist(["resolve", "reject", "reopen", "delete"]),
      },
      run: (input, call) =>
        review({ projectId: call.projectId, ...input }, call),
    }),
    ...tool({
      name: "accept_suggestion",
      description: "Apply a suggested change to its file.",
      action: "edit",
      permits: canWrite,
      fields: { threadId: uuid },
      run: async (input, call) => {
        const accepted = await review(
          { action: "accept", projectId: call.projectId, ...input },
          call,
        );
        if (!("undo" in accepted)) return accepted;
        const { undo, nodeId, ...result } = accepted;
        const { path } = (await listProjectNodes(db, call.projectId)).find(
          ({ id }) => id === nodeId,
        )!;
        return recorded(
          { ...result, path },
          { kind: "edit", nodeId, path, undo },
        );
      },
    }),
    ...tool({
      name: "git_status",
      description: "Read the Git branches, changed files and recent commits.",
      fields: {},
      run: (_input, call) => git({ action: "status" }, call),
    }),
    ...tool({
      name: "git_diff",
      description:
        "Read the Git diff of the working tree, or of what is staged for the next commit.",
      fields: {
        path: v.optional(path),
        staged: v.optional(v.boolean(), false),
      },
      run: async (input, call) => {
        const result = await git({ action: "diff", ...input }, call);
        return "diff" in result && typeof result.diff === "string"
          ? {
              ...result,
              diff: result.diff.slice(0, page),
              truncated: result.diff.length > page,
            }
          : result;
      },
    }),
    ...tool({
      name: "git_action",
      description:
        "Stage or unstage a path, commit what is staged, create, switch or delete branches, or abort a merge that has conflicts. Aborting returns the files the merge changed to how they were before it. Deleting a branch that has commits of its own needs force. This changes only the project's own working copy.",
      action: "git",
      permits: canWrite,
      fields: {
        action: v.picklist([
          "stage",
          "unstage",
          "commit",
          "createBranch",
          "switchBranch",
          "deleteBranch",
          "abortMerge",
        ]),
        path: v.optional(path),
        message,
        branch,
        force,
      },
      run: git,
    }),
    ...tool({
      name: "git_sync",
      description:
        "Fetch, pull or push with the linked GitHub or GitLab remote.",
      action: "remote",
      permits: canWrite,
      fields: { action: v.picklist(["fetch", "pull", "push"]), branch },
      run: git,
    }),
    ...tool({
      name: "git_remote",
      description:
        "Link the project to a GitHub or GitLab repository, or unlink it.",
      action: "remote",
      permits: canManage,
      fields: { action: v.picklist(["link", "unlink"]), remoteUrl, branch },
      run: git,
    }),
  ];
}

function tail(text: string | null, length: number) {
  return text && text.length > length ? text.slice(-length) : text;
}
