import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { Db } from "@texfolia/db";
import { projectJob } from "@texfolia/db/schema";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import { and, desc, eq } from "drizzle-orm";
import * as v from "valibot";

import { projectTools } from "#/lib/ai/tools.server";
import type { Auth } from "#/lib/auth";
import { buildsFor } from "#/lib/builds/client";
import {
  commentQuote,
  maxCommentLength,
} from "#/lib/comments/project-comments.schema";
import {
  createCommentThread,
  listComments,
  replyToCommentThread,
} from "#/lib/comments/project-comments.server";
import type { EmailDelivery } from "#/lib/email/delivery";
import { lockProject } from "#/lib/projects/access";
import { projectPaths } from "#/lib/projects/paths";
import { getProjects } from "#/lib/projects/projects.server";
import type { ProjectAccessLevel } from "#/lib/projects/roles";
import { encodeSource } from "#/lib/storage";

import { writeScope } from "./oauth";

export type McpEnv = Pick<Env, "SOURCES" | "COLLABORATION">;

/** Larger PDFs are left for the app to download. */
export const maxPdfBytes = 8 * 1024 * 1024;

const projectId = v.pipe(
  v.string(),
  v.uuid("Use a project ID from list_projects."),
);
const path = v.pipe(v.string(), v.minLength(1), v.maxLength(1024));
const schema = <T extends v.ObjectEntries>(entries: T) =>
  toStandardJsonSchema(v.object(entries));

const levelNames: Record<ProjectAccessLevel, string> = {
  read: "view",
  comment: "comment on",
  write: "edit",
};

class ToolError extends Error {}

function result(value: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

function failure(error: unknown): CallToolResult {
  // The same messages the in-app assistant's tools report to the model.
  const message =
    error instanceof Error ? error.message : "Something went wrong. Try again.";
  return { content: [{ type: "text", text: message }], isError: true };
}

/**
 * The MCP tools one access token may use. Every call checks the user's
 * current role on the project, as the app does, so a token never does more
 * than its user could. Without the write scope, tools that change anything
 * are not offered at all.
 */
export function createMcpServer({
  db,
  auth,
  env,
  user,
  scopes,
  email,
  signal,
}: {
  db: Db;
  auth: Auth;
  env: McpEnv;
  user: { id: string; name: string };
  scopes: ReadonlySet<string>;
  email?: EmailDelivery;
  signal: AbortSignal;
}) {
  const server = new McpServer({ name: "texfolia", version: "1.0.0" });
  const canWriteScope = scopes.has(writeScope);
  const userId = user.id;

  async function access(id: string, level: ProjectAccessLevel) {
    const found = await db
      .transaction((tx) =>
        lockProject({ tx, projectId: id, userId, access: "read" }),
      )
      .catch((error: unknown) => {
        if (error instanceof Error && error.message === "Project not found")
          throw new ToolError(
            "Project not found, or you don't have access to it.",
          );
        throw error;
      });
    if (
      (level === "write" && !found.canWrite) ||
      (level === "comment" && !found.canComment)
    )
      throw new ToolError(
        `You can't ${levelNames[level]} this project: your role is ${found.role}.`,
      );
    return found;
  }

  /** Runs one of the in-app assistant's tools for this user. */
  async function assistantTool(
    id: string,
    name: string,
    input: unknown,
    canWrite: boolean,
  ) {
    const tool = projectTools({
      db,
      auth,
      env,
      projectId: id,
      userId,
      canWrite,
      headers: new Headers(),
      signal,
      principal: { userId, name: user.name, share: false },
      agentName: `${user.name} (MCP)`,
    }).find((candidate) => candidate.name === name);
    if (!tool?.execute) throw new Error(`Missing tool ${name}`);
    return tool.execute(input as never);
  }

  function register<T extends v.ObjectEntries>(
    name: string,
    options: {
      title: string;
      description: string;
      input: T;
      readOnly: boolean;
    },
    // Anything but a tool result is sent as JSON text.
    run: (
      input: v.InferOutput<v.ObjectSchema<T, undefined>>,
    ) => Promise<unknown>,
  ) {
    if (!options.readOnly && !canWriteScope) return;
    server.registerTool(
      name,
      {
        title: options.title,
        description: options.description,
        inputSchema: schema(options.input),
        annotations: {
          readOnlyHint: options.readOnly,
          destructiveHint: name === "delete_file",
          openWorldHint: false,
        },
      },
      async (input) => {
        try {
          signal.throwIfAborted();
          const value = await run(input);
          return isToolResult(value) ? value : result(value);
        } catch (error) {
          return failure(error);
        }
      },
    );
  }

  register(
    "list_projects",
    {
      title: "List projects",
      description:
        "List the Texfolia projects you can open, most recently updated first, with your role on each (editor, commenter or viewer). Pass the returned cursor to get the next page.",
      input: { cursor: v.optional(projectId) },
      readOnly: true,
    },
    async ({ cursor }) => {
      const page = await getProjects({ db, userId, cursor, limit: 100 });
      return {
        projects: page.projects.map((row) => ({
          id: row.id,
          name: row.name,
          role: row.role,
          updatedAt: row.updatedAt,
          organizationId: row.organizationId,
        })),
        nextCursor: page.nextCursor,
      };
    },
  );

  register(
    "list_files",
    {
      title: "List files",
      description:
        "List a project's saved files and folders. The main document is marked.",
      input: { projectId },
      readOnly: true,
    },
    async (input) => {
      await access(input.projectId, "read");
      return assistantTool(input.projectId, "list_files", {}, false);
    },
  );

  register(
    "read_file",
    {
      title: "Read file",
      description:
        "Read a saved text file (up to 64 KiB). Returns a version to pass to edit_file.",
      input: { projectId, path },
      readOnly: true,
    },
    async ({ projectId: id, path: filePath }) => {
      await access(id, "read");
      return assistantTool(id, "read_file", { path: filePath }, false);
    },
  );

  register(
    "search_project",
    {
      title: "Search project",
      description:
        "Find literal text across a project's saved text files. Returns matching lines with paths and line numbers.",
      input: {
        projectId,
        query: v.pipe(v.string(), v.minLength(1), v.maxLength(1000)),
        matchCase: v.optional(v.boolean()),
      },
      readOnly: true,
    },
    async ({ projectId: id, ...input }) => {
      await access(id, "read");
      return assistantTool(id, "search_project", input, false);
    },
  );

  register(
    "edit_file",
    {
      title: "Edit file",
      description:
        "Apply replacements to a text file in one save. Each oldText must match exactly once in the file as last read. Requires the version from read_file. Collaborators see the edit immediately. Needs the editor role.",
      input: {
        projectId,
        path,
        version: v.nullable(v.string()),
        edits: v.pipe(
          v.array(
            v.object({
              oldText: v.pipe(v.string(), v.minLength(1)),
              newText: v.string(),
            }),
          ),
          v.minLength(1),
          v.maxLength(50),
        ),
      },
      readOnly: false,
    },
    async ({ projectId: id, ...input }) => {
      await access(id, "write");
      const edited = (await assistantTool(id, "edit_file", input, true)) as {
        context?: unknown;
      };
      // Only the in-app assistant's undo uses the edit context.
      const { context: _, ...rest } = edited;
      return rest;
    },
  );

  register(
    "create_file",
    {
      title: "Create file",
      description:
        "Create a text file, and any missing folders on its path. Fails if the path exists. Needs the editor role.",
      input: { projectId, path, content: v.optional(v.string()) },
      readOnly: false,
    },
    async ({ projectId: id, ...input }) => {
      await access(id, "write");
      return assistantTool(id, "create_file", input, true);
    },
  );

  register(
    "rename_file",
    {
      title: "Rename file",
      description:
        "Rename or move a file or folder, creating missing destination folders. Update LaTeX references to it separately. Needs the editor role.",
      input: { projectId, path, newPath: path },
      readOnly: false,
    },
    async ({ projectId: id, ...input }) => {
      await access(id, "write");
      return assistantTool(id, "rename_file", input, true);
    },
  );

  register(
    "delete_file",
    {
      title: "Delete file",
      description:
        "Delete a file, or a folder and everything in it. Only when the user asks. Needs the editor role.",
      input: { projectId, path },
      readOnly: false,
    },
    async ({ projectId: id, ...input }) => {
      await access(id, "write");
      return assistantTool(id, "delete_file", input, true);
    },
  );

  register(
    "compile",
    {
      title: "Compile",
      description:
        "Compile a project's saved sources. Counts toward your plan's compile limits like a compile in the app. Returns a job ID; poll read_compile_logs until the status is succeeded or failed. Leave out mainFile to compile the main document. Needs the editor role.",
      input: { projectId, mainFile: v.optional(path) },
      readOnly: false,
    },
    async ({ projectId: id, ...input }) => {
      await access(id, "write");
      return assistantTool(id, "compile", input, true);
    },
  );

  register(
    "read_compile_logs",
    {
      title: "Read compile logs",
      description:
        "Read a compile job's status and its LaTeX, BibTeX and Biber diagnostics: errors first, then warnings, with file, line and a hint for each.",
      input: { projectId, jobId: v.pipe(v.string(), v.uuid()) },
      readOnly: true,
    },
    async ({ projectId: id, jobId }) => {
      await access(id, "read");
      return assistantTool(id, "read_compile_logs", { jobId }, false);
    },
  );

  register(
    "get_pdf",
    {
      title: "Get PDF",
      description: `Get the PDF of a project's latest successful compile, or of the given job. PDFs over ${maxPdfBytes / 1024 / 1024} MiB can only be downloaded in the app.`,
      input: { projectId, jobId: v.optional(v.pipe(v.string(), v.uuid())) },
      readOnly: true,
    },
    async ({ projectId: id, jobId }) => {
      await access(id, "read");
      const [job] = await db
        .select({
          id: projectJob.id,
          sizeBytes: projectJob.sizeBytes,
          finishedAt: projectJob.finishedAt,
        })
        .from(projectJob)
        .where(
          and(
            eq(projectJob.projectId, id),
            eq(projectJob.status, "succeeded"),
            jobId ? eq(projectJob.id, jobId) : undefined,
          ),
        )
        .orderBy(desc(projectJob.createdAt))
        .limit(1);
      if (!job)
        throw new ToolError(
          jobId
            ? "That job has no PDF. Check its status with read_compile_logs."
            : "This project has no successful compile yet.",
        );
      if (job.sizeBytes > BigInt(maxPdfBytes))
        throw new ToolError(
          `The PDF is ${(Number(job.sizeBytes) / 1024 / 1024).toFixed(1)} MiB, over the ${maxPdfBytes / 1024 / 1024} MiB limit. Download it in the app.`,
        );
      const body = await (await buildsFor(id)).artifact(id, job.id);
      if (!body)
        throw new ToolError(
          "This build's PDF is no longer stored. Compile again.",
        );
      const bytes = new Uint8Array(await new Response(body).arrayBuffer());
      if (bytes.byteLength > maxPdfBytes)
        throw new ToolError("The PDF is too large. Download it in the app.");
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              jobId: job.id,
              finishedAt: job.finishedAt,
              bytes: bytes.byteLength,
            }),
          },
          {
            type: "resource",
            resource: {
              uri: `texfolia://projects/${id}/builds/${job.id}/output.pdf`,
              mimeType: "application/pdf",
              blob: encodeSource(bytes),
            },
          },
        ],
      } satisfies CallToolResult;
    },
  );

  register(
    "list_comments",
    {
      title: "List comments",
      description:
        "List a project's comment threads with the quoted text, file path, resolution and every comment. Resolved threads are left out unless includeResolved is true.",
      input: { projectId, includeResolved: v.optional(v.boolean()) },
      readOnly: true,
    },
    async ({ projectId: id, includeResolved }) => {
      await access(id, "read");
      const [comments, nodes] = await Promise.all([
        listComments({ db, userId, projectId: id }).catch((error: unknown) => {
          throw new ToolError(
            error instanceof Error ? error.message : "Comments unavailable.",
          );
        }),
        db.query.projectNode.findMany({
          where: { projectId: id, deletedAt: { isNull: true } },
        }),
      ]);
      const paths = projectPaths(nodes);
      return {
        canComment: comments.canComment,
        threads: comments.threads
          .filter((thread) => includeResolved || !thread.resolvedAt)
          .map((thread) => ({
            id: thread.id,
            path: paths.get(thread.nodeId) ?? null,
            quote: thread.quote,
            resolved: thread.resolvedAt !== null,
            comments: thread.comments.map((comment) => ({
              id: comment.id,
              author: comment.authorName,
              body: comment.body,
              createdAt: comment.createdAt,
              editedAt: comment.editedAt,
            })),
          })),
      };
    },
  );

  register(
    "add_comment",
    {
      title: "Add comment",
      description:
        "Reply to a comment thread (threadId), or start a thread on the one passage of a text file that matches quote exactly (path and quote). Needs the commenter or editor role.",
      input: {
        projectId,
        body: v.pipe(v.string(), v.minLength(1), v.maxLength(maxCommentLength)),
        threadId: v.optional(v.pipe(v.string(), v.uuid())),
        path: v.optional(path),
        quote: v.optional(
          v.pipe(v.string(), v.minLength(1), v.maxLength(10_000)),
        ),
      },
      readOnly: false,
    },
    async ({ projectId: id, threadId, path: filePath, quote, ...input }) => {
      // JSON Schema can't express trimming, so it happens here.
      const body = input.body.trim();
      if (!body) throw new ToolError("Write a comment first.");
      await access(id, "comment");
      if (threadId) {
        if (filePath || quote)
          throw new ToolError("Pass either threadId, or path and quote.");
        const { commentId } = await replyToCommentThread({
          db,
          userId,
          data: { projectId: id, threadId, body },
          email,
        });
        return { threadId, commentId };
      }
      if (!filePath || !quote)
        throw new ToolError(
          "Pass threadId to reply, or path and quote to start a thread.",
        );
      const nodes = await db.query.projectNode.findMany({
        where: { projectId: id, deletedAt: { isNull: true } },
      });
      const paths = projectPaths(nodes);
      const node = nodes.find(
        (candidate) =>
          candidate.kind === "text" && paths.get(candidate.id) === filePath,
      );
      if (!node) throw new ToolError("Text file not found.");
      const anchor = await env.COLLABORATION.getByName(id).commentAnchor({
        projectId: id,
        nodeId: node.id,
        userId,
        quote,
      });
      return createCommentThread({
        db,
        userId,
        data: {
          projectId: id,
          nodeId: node.id,
          ...anchor,
          quote: commentQuote(quote),
          body,
        },
        email,
      });
    },
  );

  return server;
}

function isToolResult(value: unknown): value is CallToolResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "content" in value &&
    Array.isArray(value.content)
  );
}
