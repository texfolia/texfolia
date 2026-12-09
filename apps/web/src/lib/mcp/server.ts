import type { CallToolResult } from "@modelcontextprotocol/server";
import { type AnyServerTool, toolDefinition } from "@tanstack/ai";
import { createMCPServer } from "@tanstack/ai-mcp/server";
import type { Db } from "@texfolia/db";
import { starters } from "@texfolia/templates";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

import { sharedProjectTools } from "#/lib/ai/tools.server";
import { maxCommentLength } from "#/lib/comments/project-comments.schema";
import {
  commentOnPassage,
  listCommentsWithPaths,
  replyToCommentThread,
} from "#/lib/comments/project-comments.server";
import { findSuccessfulCompile } from "#/lib/compile/jobs.server";
import { signPdfLink, signSynctexLink } from "#/lib/compile/pdf-link";
import type { EmailDelivery } from "#/lib/email/delivery";
import { listUserOrganizations } from "#/lib/organizations/organization.server";
import { requireProjectAccess } from "#/lib/projects/access";
import {
  createProjectFromFiles,
  starterFiles,
} from "#/lib/projects/project-import.server";
import { importProjectFilesSchema } from "#/lib/projects/project.schema";
import { getProjects } from "#/lib/projects/projects.server";
import type { ProjectAccessLevel } from "#/lib/projects/roles";
import {
  maxWriteFiles,
  type ProjectFileWrite,
  writeProjectFiles,
} from "#/lib/projects/write-files.server";
import { decodeSource, encodeSource, sourceFileKind } from "#/lib/storage";

import { writeScope } from "./oauth";

export type McpEnv = Pick<
  Env,
  "SOURCES" | "COLLABORATION" | "MCP_PROJECT_CREATES" | "MCP_COMPILES"
>;

/**
 * Room for one largest source file (10 MiB, about 13.4 MiB as base64) in a
 * write_files or create_project call. The SDK's default is 4 MiB.
 */
const maxMcpRequestBytes = 16 * 1024 * 1024;

/** Files one create_project call may start a project with. */
const maxStartingFiles = 400;

const projectId = v.pipe(
  v.string(),
  v.uuid("Use a project ID from list_projects."),
);
const path = v.pipe(v.string(), v.minLength(1), v.maxLength(1024));
const schema = <T extends v.ObjectEntries>(entries: T) =>
  toStandardJsonSchema(v.object(entries));
const fileInput = v.object({
  path,
  content: v.string(),
  encoding: v.optional(v.picklist(["utf8", "base64"])),
});
const base64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Text arrives as UTF-8 text; anything else as base64, kept as text when its
 * name says it is (a .tex file sent as base64 is still a text file).
 */
function fileBytes(file: v.InferOutput<typeof fileInput>): ProjectFileWrite {
  if (file.encoding !== "base64")
    return {
      path: file.path,
      kind: "text",
      bytes: new TextEncoder().encode(file.content),
    };
  if (file.content.length % 4 !== 0 || !base64.test(file.content))
    throw new ToolError(`${file.path}: content is not valid base64.`);
  return {
    path: file.path,
    kind: sourceFileKind({ name: file.path, type: "" }),
    bytes: decodeSource(file.content),
  };
}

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
  env,
  user,
  clientId,
  scopes,
  links,
  email,
  signal,
}: {
  db: Db;
  env: McpEnv;
  user: { id: string; name: string };
  /** The OAuth client the token was issued to. */
  clientId: string;
  scopes: ReadonlySet<string>;
  /** Where signed PDF links point, and the key that signs them. */
  links: { baseURL: string; secret: string };
  email?: EmailDelivery;
  signal: AbortSignal;
}) {
  const tools: AnyServerTool[] = [];
  const canWriteScope = scopes.has(writeScope);
  const userId = user.id;
  const agentName = `${user.name} (MCP)`;

  /** Per-token limits: one user's app, counted apart from their other apps. */
  async function limit(binding: RateLimit, what: string) {
    const { success } = await binding.limit({ key: `${userId}:${clientId}` });
    if (!success)
      throw new ToolError(
        `Too many ${what} from this app. Wait a minute, then try again.`,
      );
  }

  function pdfLink(projectId: string, jobId: string) {
    return signPdfLink({ ...links, projectId, jobId });
  }

  function synctexLink(projectId: string, jobId: string) {
    return signSynctexLink({ ...links, projectId, jobId });
  }

  function access(id: string, level: ProjectAccessLevel) {
    return requireProjectAccess({
      tx: db,
      projectId: id,
      userId,
      access: level,
    });
  }

  function projectContext(id: string) {
    return {
      db,
      env,
      projectId: id,
      userId,
      userName: user.name,
      agentName,
      signal,
    };
  }

  function registerProjectTool(
    tool: {
      name: string;
      description: string;
      access: ProjectAccessLevel;
      input: v.ObjectEntries;
      run: (
        context: ReturnType<typeof projectContext>,
        args: unknown,
      ) => Promise<unknown>;
    },
    title: string,
  ) {
    register(
      tool.name,
      {
        title,
        description: tool.description,
        input: { ...tool.input, projectId },
        readOnly: tool.access === "read",
      },
      async ({ projectId: id, ...args }) => {
        if (typeof id !== "string")
          throw new ToolError("Use a project ID from list_projects.");
        return tool.run(projectContext(id), args);
      },
    );
  }

  function register<T extends v.ObjectEntries>(
    name: string,
    options: {
      title: string;
      description: string;
      input: T;
      readOnly: boolean;
    },
    run: (
      input: v.InferOutput<v.ObjectSchema<T, undefined>>,
    ) => Promise<unknown>,
  ) {
    if (!options.readOnly && !canWriteScope) return;
    tools.push(
      toolDefinition({
        name,
        description: options.description,
        inputSchema: schema(options.input),
        metadata: {
          title: options.title,
          annotations: {
            readOnlyHint: options.readOnly,
            destructiveHint: name === "delete_file",
            openWorldHint: false,
          },
        },
      }).server(async (input) => {
        try {
          signal.throwIfAborted();
          const value = await run(input);
          return result(value);
        } catch (error) {
          return failure(error);
        }
      }),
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
    "list_organizations",
    {
      title: "List organizations",
      description:
        "List the organizations you belong to, with your role in each. Pass an organization's ID to create_project to create the project there.",
      input: {},
      readOnly: true,
    },
    async () => ({
      organizations: await listUserOrganizations(db, userId, "name"),
    }),
  );

  register(
    "create_project",
    {
      title: "Create project",
      description: `Create a new project you own, or one in an organization you belong to (organizationId from list_organizations). Start it from a built-in template (${starters.map((starter) => starter.id).join(", ")}), or from files, or leave both out for a blank main.tex. Text files are UTF-8 text; send other files with encoding "base64". A name you already use gets a number added. Plan storage limits apply. Then add files with write_files and build with compile.`,
      input: {
        name: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
        organizationId: v.optional(v.pipe(v.string(), v.minLength(1))),
        template: v.optional(v.picklist(starters.map((starter) => starter.id))),
        files: v.optional(
          v.pipe(v.array(fileInput), v.maxLength(maxStartingFiles)),
        ),
      },
      readOnly: false,
    },
    async ({ name, organizationId, template, files }) => {
      // JSON Schema can't express trimming, so it happens here.
      const trimmed = name.trim();
      if (!trimmed) throw new ToolError("Name the project.");
      if (template && files?.length)
        throw new ToolError("Pass either a template or files, not both.");
      await limit(env.MCP_PROJECT_CREATES, "new projects");
      const starting = template
        ? starterFiles(template)
        : files?.length
          ? files.map((file) => {
              const { path: filePath, kind, bytes } = fileBytes(file);
              return { path: filePath, kind, content: encodeSource(bytes) };
            })
          : [{ path: "main.tex", kind: "text" as const, content: "" }];
      const parsed = v.safeParse(importProjectFilesSchema, {
        name: trimmed,
        files: starting,
      });
      if (!parsed.success)
        throw new ToolError(
          parsed.issues
            .map((issue) => {
              const at = v.getDotPath(issue);
              return at ? `${at}: ${issue.message}` : issue.message;
            })
            .join("; "),
        );
      const created = await createProjectFromFiles({
        db,
        bucket: env.SOURCES,
        owner: organizationId
          ? { organizationId, memberId: userId }
          : { ownerId: userId },
        name: parsed.output.name,
        files: parsed.output.files,
        uniqueName: true,
      });
      return {
        projectId: created.id,
        name: created.name,
        organizationId: organizationId ?? null,
        files: parsed.output.files.map((file) => file.path),
      };
    },
  );

  registerProjectTool(sharedProjectTools.list_files, "List files");

  registerProjectTool(sharedProjectTools.read_file, "Read file");

  registerProjectTool(sharedProjectTools.search_project, "Search project");

  register(
    "edit_file",
    {
      title: "Edit file",
      description:
        "Apply replacements to a text file in one save. Each oldText must match exactly once in the file as last read. Requires the version from read_file. Collaborators see the edit immediately. Needs the editor role.",
      input: { projectId, ...sharedProjectTools.edit_file.input },
      readOnly: false,
    },
    async ({ projectId: id, ...input }) => {
      const edited = await sharedProjectTools.edit_file.run(
        projectContext(id),
        input,
      );
      // Only the in-app assistant's undo uses the edit context.
      const { context: _, ...rest } = edited;
      return rest;
    },
  );

  registerProjectTool(sharedProjectTools.create_file, "Create file");

  register(
    "write_files",
    {
      title: "Write files",
      description: `Create or replace up to ${maxWriteFiles} files in one call, creating missing folders. Text files are UTF-8 text; send other files (images, PDFs) with encoding "base64". Files whose content is unchanged are skipped. Replacing a text file overwrites it whole; use edit_file for small changes to a file collaborators may be editing. Every path is checked first; a later failure stops the batch and lists what was written. Needs the editor role.`,
      input: {
        projectId,
        files: v.pipe(
          v.array(fileInput),
          v.minLength(1),
          v.maxLength(maxWriteFiles),
        ),
      },
      readOnly: false,
    },
    async ({ projectId: id, files }) => {
      await access(id, "write");
      const written = await writeProjectFiles({
        db,
        env,
        projectId: id,
        userId,
        agentName,
        files: files.map(fileBytes),
        signal,
      });
      return { files: written };
    },
  );

  registerProjectTool(sharedProjectTools.rename_file, "Rename file");

  registerProjectTool(sharedProjectTools.delete_file, "Delete file");

  register(
    "compile",
    {
      title: "Compile",
      description:
        "Compile a project's saved sources. Counts toward your plan's compile limits like a compile in the app; repeat compiles reuse the project's warm compiler and cache. Returns a job ID; poll read_compile_logs until the status is succeeded or failed. Leave out mainFile to compile the main document. Needs the editor role.",
      input: { projectId, ...sharedProjectTools.compile.input },
      readOnly: false,
    },
    ({ projectId: id, ...input }) =>
      sharedProjectTools.compile.run(projectContext(id), input, () =>
        limit(env.MCP_COMPILES, "compiles"),
      ),
  );

  register(
    "read_compile_logs",
    {
      title: "Read compile logs",
      description:
        "Read a compile job's status and its LaTeX, BibTeX and Biber diagnostics: errors first, then warnings, with file, line and a hint for each. A succeeded job includes a link to its PDF that works for 15 minutes. Pass includeSynctex: true to also include a 15-minute link to its .synctex.gz file.",
      input: {
        projectId,
        ...sharedProjectTools.read_compile_logs.input,
        includeSynctex: v.optional(v.boolean()),
      },
      readOnly: true,
    },
    async ({ projectId: id, jobId, includeSynctex }) => {
      const logs = await sharedProjectTools.read_compile_logs.run(
        projectContext(id),
        { jobId },
      );
      if (logs.status !== "succeeded") return logs;
      const [pdf, synctex] = await Promise.all([
        pdfLink(id, jobId),
        includeSynctex ? synctexLink(id, jobId) : undefined,
      ]);
      return { ...logs, pdf, ...(synctex ? { synctex } : {}) };
    },
  );

  register(
    "get_pdf",
    {
      title: "Get PDF",
      description:
        "Get a link to the PDF of a project's latest successful compile, or of the given job. Anyone with the link can download that PDF for 15 minutes, without signing in; call get_pdf again for a fresh link. Pass includeSynctex: true to also include a 15-minute link to its .synctex.gz file.",
      input: {
        projectId,
        jobId: v.optional(v.pipe(v.string(), v.uuid())),
        includeSynctex: v.optional(v.boolean()),
      },
      readOnly: true,
    },
    async ({ projectId: id, jobId, includeSynctex }) => {
      await access(id, "read");
      const job = await findSuccessfulCompile(db, id, jobId);
      if (!job)
        throw new ToolError(
          jobId
            ? "That job has no PDF. Check its status with read_compile_logs."
            : "This project has no successful compile yet.",
        );
      const [link, synctex] = await Promise.all([
        pdfLink(id, job.id),
        includeSynctex ? synctexLink(id, job.id) : undefined,
      ]);
      return {
        jobId: job.id,
        finishedAt: job.finishedAt,
        bytes: Number(job.sizeBytes),
        url: link.url,
        expiresAt: link.expiresAt,
        ...(synctex ? { synctex } : {}),
      };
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
      const comments = await listCommentsWithPaths({
        db,
        userId,
        projectId: id,
        includeResolved,
      });
      return {
        canComment: comments.canComment,
        threads: comments.threads.map((thread) => ({
          id: thread.id,
          path: thread.path,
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
      if (threadId) {
        await access(id, "comment");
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
      return commentOnPassage({
        db,
        collaboration: env.COLLABORATION,
        userId,
        projectId: id,
        path: filePath,
        quote,
        body,
        email,
      });
    },
  );

  return createMCPServer({
    name: "texfolia",
    version: "1.0.0",
    tools,
    sessions: "stateless",
    maxRequestBodySize: maxMcpRequestBytes,
  });
}
