import { toolDefinition } from "@tanstack/ai";
import { CONFIG_FILENAME } from "@texfolia/latex";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

import type { Db } from "~/db";
import {
  createCommentThread,
  listCommentThreads,
  replyToCommentThread,
  resolveCommentThread,
} from "~/lib/comments/comments.server";
import {
  commentKinds,
  commentStatuses,
  maxCommentBodyLength,
  maxQuoteLength,
} from "~/lib/comments/schema";
import { readCompileJob } from "~/lib/compile/jobs.server";
import { submitCompile } from "~/lib/compile/submit.server";
import { gitIdentity, runGitAction } from "~/lib/git/git-action.server";
import type { GitAction } from "~/lib/git/schema";
import { mapLimit } from "~/lib/map-limit";
import { requireProjectAccess } from "~/lib/projects/access";
import { projectMainFile } from "~/lib/projects/main-file";
import {
  createProjectNode,
  ensureProjectFileParent,
  indexProjectFileTree,
  renameProjectNode,
} from "~/lib/projects/nodes.server";
import { projectNodePaths, projectPaths } from "~/lib/projects/paths";
import { savedProjectSettings } from "~/lib/projects/project-config.server";
import { deleteProjectNode } from "~/lib/projects/project-source.server";
import type { ProjectAccessLevel } from "~/lib/projects/roles";
import { encodeSource } from "~/lib/storage";
import { maxSuggestedTextLength } from "~/lib/suggestions/schema";
import {
  acceptSuggestion,
  createSuggestion,
  rejectSuggestion,
} from "~/lib/suggestions/suggestions.server";

import { chooseDiagnostics } from "./compile-diagnostics";
import { resolveReference, searchScholarly } from "./research.server";
import { editContext } from "./revert";
import { isAgentsFile, skillFolderName } from "./skills";
import { parseSkill } from "./skills.server";
import { readConcurrency, searchSources } from "./source-search";
import type { ThreadMode } from "./threads";

export type AssistantEnv = Pick<Env, "SOURCES" | "COLLABORATION"> &
  Partial<Pick<Env, "REFERENCE_LOOKUPS">>;

const maxEditBytes = 64 * 1024;
const pathSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(1024));
const maxSkills = 100;
const maxAgentsFiles = 100;

/** Who runs a project tool, on which project. */
export type ProjectToolContext = {
  db: Db;
  env: AssistantEnv;
  projectId: string;
  userId: string;
  userName: string;
  signal: AbortSignal;
  /** The name collaborators see on edits the tool saves. */
  agentName: string;
  /** Replaces fetch for scholarly lookups in tests. */
  researchFetch?: typeof fetch;
};

function workspaceFiles({ db, env, projectId, signal }: ProjectToolContext) {
  async function files() {
    signal.throwIfAborted();
    const [project, nodes] = await Promise.all([
      db.query.project.findFirst({
        columns: { id: true },
        where: { id: projectId, deletedAt: { isNull: true } },
      }),
      db.query.projectNode.findMany({
        where: { projectId, deletedAt: { isNull: true } },
      }),
    ]);
    if (!project) throw new Error("Project not found");
    const paths = projectPaths(nodes);
    const configNode = nodes.find(
      (node) => node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
    );
    const settings = await savedProjectSettings(
      env.SOURCES,
      configNode?.objectKey,
    );
    return {
      main: projectMainFile(paths, settings.mainFile)?.path,
      nodes: nodes.flatMap((node) => {
        const path = paths.get(node.id);
        return path ? [{ ...node, path }] : [];
      }),
    };
  }
  function requireMain(main: string | undefined) {
    if (!main) throw new Error("This project has no .tex file to compile.");
    return main;
  }
  /** Every live node, folders included, with paths keyed by node ID. */
  async function tree() {
    signal.throwIfAborted();
    const nodes = await db.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    });
    return { nodes, paths: projectNodePaths(nodes) };
  }
  function findPath(
    { nodes, paths }: Awaited<ReturnType<typeof tree>>,
    path: string,
  ) {
    const node = nodes.find((n) => n.parentId && paths.get(n.id) === path);
    if (!node) throw new Error("File or folder not found");
    return node;
  }
  async function readFile(path: string) {
    signal.throwIfAborted();
    const nodes = await db.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    });
    const paths = projectPaths(nodes);
    const node = nodes.find(
      (n) => paths.get(n.id) === path && n.kind === "text",
    );
    if (!node) throw new Error("Text file not found");
    if (node.sizeBytes > BigInt(maxEditBytes))
      throw new Error("File exceeds the agent's 64 KiB read limit");
    const object = node.objectKey
      ? await env.SOURCES.get(node.objectKey)
      : null;
    if (node.objectKey && !object) throw new Error("Saved source is missing");
    return { node, content: object ? await object.text() : "" };
  }
  return { files, tree, findPath, readFile, requireMain };
}

/**
 * One project tool for every caller: the in-app assistant and MCP clients
 * run the same validation, access check and work. Every call checks the
 * user's current role on the project, so neither can do more than the user
 * could in the app.
 */
function defineProjectTool<
  const Name extends string,
  T extends v.ObjectEntries,
  Result,
>({
  name,
  title,
  description,
  access,
  readOnly = access === "read",
  assistantOnly = false,
  input,
  execute,
}: {
  name: Name;
  /** The name MCP clients show. */
  title: string;
  description: string;
  /** The project role a call needs. */
  access: ProjectAccessLevel;
  /** Changes nothing; MCP tokens without the write scope may use it. */
  readOnly?: boolean;
  /** Left out of MCP: the tool has nothing to do with a project. */
  assistantOnly?: boolean;
  input: T;
  execute: (
    context: ProjectToolContext,
    input: v.InferOutput<v.ObjectSchema<T, undefined>>,
  ) => Promise<Result>;
}) {
  async function run(
    context: ProjectToolContext,
    args: unknown,
    afterAuthorization?: () => Promise<void>,
  ) {
    context.signal.throwIfAborted();
    const parsed = v.parse(v.object(input), args);
    await requireProjectAccess({
      tx: context.db,
      projectId: context.projectId,
      userId: context.userId,
      access,
    });
    await afterAuthorization?.();
    return execute(context, parsed);
  }

  return {
    name,
    title,
    description,
    access,
    readOnly,
    assistantOnly,
    input,
    run,
    assistant(context: ProjectToolContext) {
      return toolDefinition({
        name,
        description,
        inputSchema: toStandardJsonSchema(v.object(input)),
      }).server((args) => run(context, args));
    },
  };
}

async function gitAction(
  { db, env, projectId, userId, signal }: ProjectToolContext,
  action: GitAction,
) {
  signal.throwIfAborted();
  const user = await gitIdentity(db, userId);
  if (!user) throw new Error("Sign in again.");
  return runGitAction({
    collaboration: env.COLLABORATION,
    projectId,
    user,
    action,
  });
}

async function limitReferenceLookups(
  { env, userId }: ProjectToolContext,
  what: string,
) {
  if (!env.REFERENCE_LOOKUPS) return;
  const { success } = await env.REFERENCE_LOOKUPS.limit({ key: userId });
  if (!success)
    throw new Error(`${what} rate limit reached. Wait a minute and try again.`);
}

/** Every project tool, in the order the assistant is offered them. */
export const projectToolDefinitions = [
  defineProjectTool({
    name: "git_status",
    title: "Git status",
    description:
      "Read the current git branch, changed files, branches, and recent commits.",
    access: "read",
    input: {},
    execute: (context) => gitAction(context, { kind: "status" }),
  }),
  defineProjectTool({
    name: "git_diff",
    title: "Git diff",
    description:
      "Read the saved working tree diff before suggesting or making a commit.",
    access: "read",
    input: {},
    execute: (context) => gitAction(context, { kind: "diff" }),
  }),
  defineProjectTool({
    name: "git_commit",
    title: "Git commit",
    description:
      "Commit all non-ignored working tree changes with a message. Only when the user explicitly asks to commit.",
    access: "write",
    input: { message: v.pipe(v.string(), v.minLength(1), v.maxLength(5000)) },
    execute: (context, { message }) =>
      gitAction(context, { kind: "commit", message }),
  }),
  defineProjectTool({
    name: "git_push",
    title: "Git push",
    description:
      "Push the current branch to the linked remote. Only when the user explicitly asks to push.",
    access: "write",
    input: {},
    execute: (context) => gitAction(context, { kind: "push" }),
  }),
  defineProjectTool({
    name: "git_pull",
    title: "Git pull",
    description:
      "Pull the current branch. Requires a clean working tree. Only when the user explicitly asks to pull.",
    access: "write",
    input: {},
    execute: (context) => gitAction(context, { kind: "pull" }),
  }),
  defineProjectTool({
    name: "git_create_branch",
    title: "Git create branch",
    description:
      "Create a branch from the current commit. Only when the user explicitly asks.",
    access: "write",
    input: { name: v.pipe(v.string(), v.minLength(1), v.maxLength(200)) },
    execute: (context, { name }) =>
      gitAction(context, { kind: "branch", name }),
  }),
  defineProjectTool({
    name: "git_checkout",
    title: "Git checkout",
    description:
      "Switch to a local or remote branch. Requires a clean working tree. Only when the user explicitly asks.",
    access: "write",
    input: { name: v.pipe(v.string(), v.minLength(1), v.maxLength(200)) },
    execute: (context, { name }) =>
      gitAction(context, { kind: "checkout", name }),
  }),
  defineProjectTool({
    name: "list_files",
    title: "List files",
    description:
      "List the project's saved source files. The main document is marked.",
    access: "read",
    input: {},
    async execute(context) {
      const { files } = workspaceFiles(context);
      const { nodes, main } = await files();
      return nodes.map((n) => ({
        path: n.path,
        kind: n.kind,
        bytes: Number(n.sizeBytes),
        ...(n.path === main ? { main: true } : {}),
      }));
    },
  }),
  defineProjectTool({
    name: "read_file",
    title: "Read file",
    description:
      "Read a saved text file before editing. Returns a version for conflict detection.",
    access: "read",
    input: { path: pathSchema },
    async execute(context, { path }) {
      const { readFile } = workspaceFiles(context);
      const { node, content } = await readFile(path);
      return { path, content, version: node.objectKey };
    },
  }),
  defineProjectTool({
    name: "list_skills",
    title: "List skills",
    description:
      "List the project's agent skills (.agents/skills/<name>/SKILL.md) by name and description, and the paths of any AGENTS.md files. Returns no file bodies; read a skill or AGENTS.md with read_file when it is relevant to the user's request.",
    access: "read",
    input: {},
    async execute(context) {
      const { env, signal } = context;
      const { nodes } = await workspaceFiles(context).files();
      const entries = nodes
        .filter((n) => n.kind === "text" && skillFolderName(n.path))
        .sort((a, b) => a.path.localeCompare(b.path));
      const skills = await mapLimit(
        entries.slice(0, maxSkills),
        readConcurrency,
        async (node) => {
          signal.throwIfAborted();
          if (node.sizeBytes > BigInt(maxEditBytes))
            return {
              ...parseSkill(node.path, ""),
              problems: ["SKILL.md exceeds the agent's 64 KiB read limit."],
            };
          const object = node.objectKey
            ? await env.SOURCES.get(node.objectKey)
            : null;
          return parseSkill(node.path, object ? await object.text() : "");
        },
      );
      const agentsFiles = nodes
        .filter((n) => n.kind === "text" && isAgentsFile(n.path))
        .map((n) => n.path)
        .sort(
          (a, b) =>
            a.split("/").length - b.split("/").length || a.localeCompare(b),
        );
      return {
        agentsFiles: agentsFiles.slice(0, maxAgentsFiles),
        skills,
        truncated:
          entries.length > maxSkills || agentsFiles.length > maxAgentsFiles,
      };
    },
  }),
  defineProjectTool({
    name: "search_project",
    title: "Search project",
    description:
      "Find literal text across the project's saved text files. Returns matching lines with their paths and line numbers; use it to locate passages instead of reading every file.",
    access: "read",
    input: {
      query: v.pipe(v.string(), v.minLength(1), v.maxLength(1000)),
      matchCase: v.optional(v.boolean()),
    },
    async execute(context, { query, matchCase }) {
      const { env, signal } = context;
      const { nodes } = await workspaceFiles(context).files();
      return searchSources({
        files: nodes.filter((node) => node.kind === "text"),
        async read({ objectKey }) {
          signal.throwIfAborted();
          const object = objectKey ? await env.SOURCES.get(objectKey) : null;
          return object ? object.text() : "";
        },
        query,
        matchCase,
      });
    },
  }),
  defineProjectTool({
    name: "edit_file",
    title: "Edit file",
    description:
      "Apply one or more replacements to a file in a single save. Each oldText must match exactly once in the file as last read, and replacements must not overlap. Requires the version from read_file. Edits are saved and shared with collaborators immediately.",
    access: "write",
    input: {
      path: pathSchema,
      version: v.nullable(v.string()),
      edits: v.pipe(
        v.array(
          v.object({
            oldText: v.pipe(
              v.string(),
              v.minLength(1),
              v.maxLength(maxEditBytes),
            ),
            newText: v.pipe(v.string(), v.maxLength(maxEditBytes)),
          }),
        ),
        v.minLength(1),
        v.maxLength(50),
      ),
    },
    async execute(context, { path, version: expected, edits }) {
      const { env, projectId, userId, signal, agentName } = context;
      const { readFile } = workspaceFiles(context);
      const { node, content } = await readFile(path);
      if (node.objectKey !== expected)
        throw new Error("File changed. Read it again before editing.");
      const ranges = edits
        .map(({ oldText, newText }, index) => {
          const from = content.indexOf(oldText);
          if (from === -1 || content.includes(oldText, from + oldText.length))
            throw new Error(
              `Edit ${index + 1}: oldText must match exactly once. Read the file and choose a unique passage.`,
            );
          return { from, to: from + oldText.length, newText, index };
        })
        .sort((a, b) => a.from - b.from);
      let updated = "";
      let cursor = 0;
      const saved: { from: number; to: number }[] = [];
      for (const range of ranges) {
        if (range.from < cursor)
          throw new Error(
            `Edit ${range.index + 1} overlaps another edit. Combine them into one.`,
          );
        updated += content.slice(cursor, range.from);
        saved[range.index] = {
          from: updated.length,
          to: updated.length + range.newText.length,
        };
        updated += range.newText;
        cursor = range.to;
      }
      updated += content.slice(cursor);
      if (new TextEncoder().encode(updated).byteLength > maxEditBytes)
        throw new Error("Edited file exceeds 64 KiB");
      signal.throwIfAborted();
      const version = await env.COLLABORATION.getByName(projectId).saveSource({
        userId,
        name: agentName,
        data: {
          projectId,
          nodeId: node.id,
          expectedObjectKey: expected,
          content: encodeSource(new TextEncoder().encode(updated)),
        },
      });
      return {
        path,
        nodeId: node.id,
        version: version.objectKey,
        saved: true,
        // Finds the edits again to undo them. The model is not sent this.
        context: editContext(updated, saved),
      };
    },
  }),
  defineProjectTool({
    name: "create_file",
    title: "Create file",
    description:
      "Create a text file, and any missing folders on its path. Fails if the path already exists. The file is saved and shared with collaborators immediately.",
    access: "write",
    input: {
      path: pathSchema,
      content: v.optional(v.pipe(v.string(), v.maxLength(maxEditBytes)), ""),
    },
    async execute(context, { path, content }) {
      const { db, env, projectId, userId, signal } = context;
      const project = await workspaceFiles(context).tree();
      if (
        [...project.paths.values()].some(
          (other) => other.toLowerCase() === path.toLowerCase(),
        )
      )
        throw new Error("A file or folder already exists at this path.");
      const bytes = new TextEncoder().encode(content);
      if (bytes.byteLength > maxEditBytes)
        throw new Error("File exceeds 64 KiB");
      const { parentId, name } = await ensureProjectFileParent({
        db,
        projectId,
        userId,
        path,
        tree: indexProjectFileTree(project.nodes),
        signal,
      });
      signal.throwIfAborted();
      const created = await createProjectNode({
        db,
        ownerId: userId,
        bucket: env.SOURCES,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId,
          name,
          kind: "text",
          content: encodeSource(bytes),
        },
      });
      return {
        path,
        nodeId: created.id,
        version: created.sourceVersion.objectKey,
        created: true,
      };
    },
  }),
  defineProjectTool({
    name: "rename_file",
    title: "Rename file",
    description:
      "Rename or move a file or folder to a new path, creating missing destination folders. Update LaTeX references to it separately.",
    access: "write",
    input: { path: pathSchema, newPath: pathSchema },
    async execute(context, { path, newPath }) {
      const { db, projectId, userId, signal } = context;
      const { tree, findPath } = workspaceFiles(context);
      const project = await tree();
      const node = findPath(project, path);
      const { parentId, name } = await ensureProjectFileParent({
        db,
        projectId,
        userId,
        path: newPath,
        tree: indexProjectFileTree(project.nodes),
        signal,
      });
      signal.throwIfAborted();
      await renameProjectNode({
        db,
        userId,
        data: { projectId, nodeId: node.id, parentId, name },
      });
      return { path, newPath, nodeId: node.id, renamed: true };
    },
  }),
  defineProjectTool({
    name: "delete_file",
    title: "Delete file",
    description:
      "Delete a file, or a folder and everything in it. Only when the user explicitly asks to delete it.",
    access: "write",
    input: { path: pathSchema },
    async execute(context, { path }) {
      const { db, env, projectId, userId, signal } = context;
      const { tree, findPath } = workspaceFiles(context);
      const node = findPath(await tree(), path);
      signal.throwIfAborted();
      await deleteProjectNode({
        db,
        userId,
        projectId,
        nodeId: node.id,
        collaboration: env.COLLABORATION,
      });
      return { path, deleted: true };
    },
  }),
  defineProjectTool({
    name: "compile",
    title: "Compile",
    description:
      "Compile saved project sources. Returns a job ID; use read_compile_logs to read its status and diagnostics. Leave out mainFile to compile the project's main document.",
    access: "write",
    input: {
      mainFile: v.optional(
        v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
      ),
    },
    async execute(context, { mainFile }) {
      const { db, projectId, userId, userName } = context;
      const { files, requireMain } = workspaceFiles(context);
      const main = mainFile ?? requireMain((await files()).main);
      return submitCompile({
        db,
        projectId,
        principal: { userId, name: userName, share: false },
        mainFile: main,
      });
    },
  }),
  defineProjectTool({
    name: "read_compile_logs",
    title: "Read compile logs",
    description:
      "Read a project's compilation status and its LaTeX, BibTeX and Biber diagnostics, read by the compiler from the build's whole log: errors first, then warnings, then info, with the file, line, source context and a hint for each, and counts of those left out, by kind. Does not return the raw log.",
    access: "read",
    input: { jobId: v.pipe(v.string(), v.uuid()) },
    async execute({ db, projectId }, { jobId }) {
      const result = await readCompileJob(db, projectId, jobId);
      if (!result) throw new Error("Compile job not found");
      const terminal =
        result.status === "succeeded" || result.status === "failed";
      return {
        jobId,
        status: result.status,
        error: "error" in result ? result.error : undefined,
        ...("diagnostics" in result && result.diagnostics
          ? chooseDiagnostics(result.diagnostics, result.omittedDiagnostics)
          : terminal
            ? {
                diagnostics: [],
                note: "This build has no diagnostics: it ran before they were kept, or it stopped before TeX ran. Compile again to get them.",
              }
            : {}),
      };
    },
  }),
  defineProjectTool({
    name: "list_comments",
    title: "List comments and suggestions",
    description:
      "List review comment threads and text suggestions in the project, optionally filtered by file path, kind, or status.",
    access: "read",
    input: {
      path: v.optional(pathSchema),
      kind: v.optional(v.picklist(commentKinds)),
      status: v.optional(v.picklist(commentStatuses)),
    },
    async execute(context, { path, kind, status }) {
      let nodeId: string | undefined;
      if (path) {
        const { node } = await workspaceFiles(context).readFile(path);
        nodeId = node.id;
      }
      const threads = await listCommentThreads({
        db: context.db,
        projectId: context.projectId,
        userId: context.userId,
        nodeId,
        kind,
        status,
      });
      return {
        threads: threads.map((t) => ({
          id: t.id,
          path: t.path,
          kind: t.kind,
          status: t.status,
          startLine: t.startLine,
          endLine: t.endLine,
          quote: t.quote,
          suggestedText: t.suggestedText,
          authorName: t.authorName,
          createdByAgent: t.createdByAgent,
          resolvedByName: t.resolvedByName,
          comments: t.comments.map((c) => ({
            id: c.id,
            authorName: c.authorName,
            createdByAgent: c.createdByAgent,
            body: c.body,
          })),
        })),
      };
    },
  }),
  defineProjectTool({
    name: "create_comment",
    title: "Create review comment",
    description:
      "Leave a review comment on a text file. Provide an exact quote from the file (and optional 1-based startLine hint if the quote appears multiple times) to anchor the comment inline, or omit quote for a file-level comment.",
    access: "review",
    input: {
      path: pathSchema,
      body: v.pipe(
        v.string(),
        v.minLength(1),
        v.maxLength(maxCommentBodyLength),
      ),
      quote: v.optional(
        v.pipe(v.string(), v.minLength(1), v.maxLength(maxQuoteLength)),
      ),
      startLine: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
    },
    async execute(context, { path, body, quote, startLine }) {
      const { node } = await workspaceFiles(context).readFile(path);
      const thread = await createCommentThread({
        db: context.db,
        projectId: context.projectId,
        userId: context.userId,
        authorName: context.agentName,
        createdByAgent: true,
        nodeId: node.id,
        body,
        quote: quote ?? null,
        startLine: startLine ?? null,
        bucket: context.env.SOURCES,
        collaboration: context.env.COLLABORATION,
      });
      return {
        threadId: thread.id,
        path: thread.path,
        status: thread.status,
        startLine: thread.startLine,
        endLine: thread.endLine,
      };
    },
  }),
  defineProjectTool({
    name: "create_suggestion",
    title: "Propose text suggestion",
    description:
      "Propose a concrete text replacement suggestion on a text file for an editor to accept or reject. quote must match an exact passage in the file; provide startLine if the passage appears more than once.",
    access: "review",
    input: {
      path: pathSchema,
      quote: v.pipe(v.string(), v.minLength(1), v.maxLength(maxQuoteLength)),
      suggestedText: v.pipe(v.string(), v.maxLength(maxSuggestedTextLength)),
      body: v.optional(v.pipe(v.string(), v.maxLength(maxCommentBodyLength))),
      startLine: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
    },
    async execute(context, { path, quote, suggestedText, body, startLine }) {
      const { node } = await workspaceFiles(context).readFile(path);
      const thread = await createSuggestion({
        db: context.db,
        projectId: context.projectId,
        userId: context.userId,
        authorName: context.agentName,
        createdByAgent: true,
        nodeId: node.id,
        body,
        quote,
        suggestedText,
        startLine: startLine ?? null,
        bucket: context.env.SOURCES,
        collaboration: context.env.COLLABORATION,
      });
      return {
        threadId: thread.id,
        path: thread.path,
        status: thread.status,
        startLine: thread.startLine,
        endLine: thread.endLine,
      };
    },
  }),
  defineProjectTool({
    name: "reply_to_comment",
    title: "Reply to comment thread",
    description:
      "Post a reply to an existing review comment or suggestion thread.",
    access: "review",
    input: {
      threadId: v.pipe(v.string(), v.uuid()),
      body: v.pipe(
        v.string(),
        v.minLength(1),
        v.maxLength(maxCommentBodyLength),
      ),
    },
    async execute(context, { threadId, body }) {
      const thread = await replyToCommentThread({
        db: context.db,
        projectId: context.projectId,
        userId: context.userId,
        authorName: context.agentName,
        createdByAgent: true,
        threadId,
        body,
        collaboration: context.env.COLLABORATION,
      });
      return {
        threadId: thread.id,
        path: thread.path,
        status: thread.status,
        commentCount: thread.comments.length,
      };
    },
  }),
  defineProjectTool({
    name: "resolve_comment",
    title: "Resolve or reopen comment thread",
    description: "Mark a review comment thread as resolved or reopen it.",
    access: "review",
    input: {
      threadId: v.pipe(v.string(), v.uuid()),
      resolved: v.boolean(),
    },
    async execute(context, { threadId, resolved }) {
      const thread = await resolveCommentThread({
        db: context.db,
        projectId: context.projectId,
        userId: context.userId,
        actorName: context.agentName,
        threadId,
        resolved,
        collaboration: context.env.COLLABORATION,
      });
      return {
        threadId: thread.id,
        path: thread.path,
        status: thread.status,
      };
    },
  }),
  defineProjectTool({
    name: "apply_suggestion",
    title: "Accept and apply suggestion",
    description:
      "Accept an open text suggestion and apply its replacement to the file immediately. Collaborators see the change live.",
    access: "write",
    input: {
      threadId: v.pipe(v.string(), v.uuid()),
    },
    async execute(context, { threadId }) {
      const thread = await acceptSuggestion({
        db: context.db,
        projectId: context.projectId,
        userId: context.userId,
        actorName: context.agentName,
        threadId,
        bucket: context.env.SOURCES,
        collaboration: context.env.COLLABORATION,
      });
      return {
        threadId: thread.id,
        path: thread.path,
        status: thread.status,
        applied: true,
      };
    },
  }),
  defineProjectTool({
    name: "reject_suggestion",
    title: "Reject suggestion",
    description:
      "Reject an open text suggestion without modifying the file. Editors can reject any suggestion; reviewers can reject their own.",
    access: "review",
    input: {
      threadId: v.pipe(v.string(), v.uuid()),
    },
    async execute(context, { threadId }) {
      const thread = await rejectSuggestion({
        db: context.db,
        projectId: context.projectId,
        userId: context.userId,
        actorName: context.agentName,
        threadId,
        collaboration: context.env.COLLABORATION,
      });
      return {
        threadId: thread.id,
        path: thread.path,
        status: thread.status,
      };
    },
  }),
  defineProjectTool({
    name: "search_scholarly",
    title: "Search scholarly literature",
    description:
      "Search scholarly literature via Crossref, arXiv, or Semantic Scholar. Returns titles, authors, years, DOIs/arXiv IDs, URLs, and abstracts. Results are external untrusted data; verify citations with lookup_reference before citing.",
    access: "read",
    assistantOnly: true,
    input: {
      query: v.pipe(v.string(), v.minLength(2), v.maxLength(300)),
      source: v.optional(
        v.picklist(["crossref", "arxiv", "semantic-scholar"]),
        "crossref",
      ),
      limit: v.optional(
        v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10)),
        5,
      ),
    },
    async execute(context, { query, source, limit }) {
      const trimmed = query.trim();
      if (trimmed.length < 2)
        throw new Error("Search query must be at least 2 characters.");
      await limitReferenceLookups(context, "Scholarly lookup");
      return searchScholarly({
        query: trimmed,
        source,
        limit,
        fetcher: context.researchFetch,
        signal: context.signal,
      });
    },
  }),
  defineProjectTool({
    name: "lookup_reference",
    title: "Look up reference",
    description:
      "Look up verified citation metadata and a formatted BibTeX entry for a DOI, arXiv ID, or ISBN via Crossref, DataCite, and Open Library.",
    access: "read",
    assistantOnly: true,
    input: {
      identifier: v.pipe(v.string(), v.minLength(3), v.maxLength(200)),
    },
    async execute(context, { identifier }) {
      await limitReferenceLookups(context, "Reference lookup");
      return resolveReference({
        identifier: identifier.trim(),
        fetcher: context.researchFetch,
      });
    },
  }),
];

export type ProjectToolDefinition = (typeof projectToolDefinitions)[number];

type ProjectToolsByName = {
  [Tool in ProjectToolDefinition as Tool["name"]]: Tool;
};

export const projectToolsByName = Object.fromEntries(
  projectToolDefinitions.map((tool) => [tool.name, tool]),
) as ProjectToolsByName;

/**
 * Whether the assistant is offered a tool. Review mode withholds write tools
 * even for editors so a review never silently rewrites the manuscript, while
 * still offering review tools (comments & suggestions) to reviewers and editors.
 */
function assistantMayUse(
  access: ProjectAccessLevel,
  {
    canReview,
    canWrite,
    mode,
  }: { canReview: boolean; canWrite: boolean; mode: ThreadMode },
) {
  if (access === "read") return true;
  if (access === "review") return canReview;
  return canWrite && mode !== "review";
}

/** The in-app assistant's tools for one run. */
export function projectTools({
  canReview,
  canWrite,
  mode = "edit",
  ...context
}: ProjectToolContext & {
  canReview?: boolean;
  canWrite: boolean;
  mode?: ThreadMode;
}) {
  const effectiveCanReview = canReview ?? canWrite;
  return projectToolDefinitions
    .filter((tool) =>
      assistantMayUse(tool.access, {
        canReview: effectiveCanReview,
        canWrite,
        mode,
      }),
    )
    .map((tool) => tool.assistant(context));
}
