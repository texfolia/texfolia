import type { CallToolResult } from "@modelcontextprotocol/server";
import { type AnyServerTool, toolDefinition } from "@tanstack/ai";
import { createMCPServer } from "@tanstack/ai-mcp/server";
import type { Db } from "@texfolia/db";
import { starters } from "@texfolia/templates";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

import {
  type ProjectToolContext,
  type ProjectToolDefinition,
  projectToolDefinitions,
  projectToolsByName,
} from "#/lib/ai/tools.server";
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

const roleNotes: Record<ProjectAccessLevel, string> = {
  read: "",
  comment: " Needs the commenter or editor role.",
  write: " Needs the editor role.",
};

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
 * The MCP tools one access token may use: the in-app assistant's project
 * tools, plus project creation, batch writes and PDF links. Every call checks
 * the user's current role on the project, as the app does, so a token never
 * does more than its user could. Without the write scope, tools that change
 * anything are not offered at all.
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

  function pdfLinks(id: string, jobId: string, includeSynctex?: boolean) {
    return Promise.all([
      signPdfLink({ ...links, projectId: id, jobId }),
      includeSynctex
        ? signSynctexLink({ ...links, projectId: id, jobId })
        : undefined,
    ]);
  }

  function projectContext(id: string): ProjectToolContext {
    return {
      db,
      env,
      projectId: id,
      userId,
      userName: user.name,
      agentName,
      email,
      signal,
    };
  }

  type ToolOptions<T extends v.ObjectEntries> = {
    title: string;
    description: string;
    input: T;
    readOnly: boolean;
  };

  function add(
    name: string,
    options: ToolOptions<v.ObjectEntries>,
    run: (input: Record<string, unknown>) => Promise<unknown>,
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
          return result(await run(input));
        } catch (error) {
          return failure(error);
        }
      }),
    );
  }

  function register<T extends v.ObjectEntries>(
    name: string,
    options: ToolOptions<T>,
    run: (
      input: v.InferOutput<v.ObjectSchema<T, undefined>>,
    ) => Promise<unknown>,
  ) {
    // The schema has already checked the input.
    add(name, options, (input) =>
      run(input as v.InferOutput<v.ObjectSchema<T, undefined>>),
    );
  }

  /**
   * A shared project tool, taking the project as its first argument. An
   * adapter adds what only MCP clients get, such as signed PDF links.
   */
  function registerProjectTool(
    tool: ProjectToolDefinition,
    adapt?: {
      description?: string;
      input?: v.ObjectEntries;
      run: (
        id: string,
        args: Record<string, unknown>,
        extra: Record<string, unknown>,
      ) => Promise<unknown>;
    },
  ) {
    const extraInput = adapt?.input ?? {};
    add(
      tool.name,
      {
        title: tool.title,
        description:
          (adapt?.description ?? tool.description) + roleNotes[tool.access],
        input: { projectId, ...tool.input, ...extraInput },
        readOnly: tool.readOnly,
      },
      async ({ projectId: id, ...args }) => {
        if (typeof id !== "string")
          throw new ToolError("Use a project ID from list_projects.");
        const extra: Record<string, unknown> = {};
        for (const key of Object.keys(extraInput)) {
          extra[key] = args[key];
          delete args[key];
        }
        return adapt
          ? adapt.run(id, args, extra)
          : tool.run(projectContext(id), args);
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

  for (const tool of projectToolDefinitions)
    if (!tool.assistantOnly && !(tool.name in adapted))
      registerProjectTool(tool);

  registerProjectTool(projectToolsByName.edit_file, {
    description:
      "Apply replacements to a text file in one save. Each oldText must match exactly once in the file as last read, and replacements must not overlap. Requires the version from read_file. Collaborators see the edit immediately.",
    async run(id, args) {
      const edited = await projectToolsByName.edit_file.run(
        projectContext(id),
        args,
      );
      // Only the in-app assistant's undo uses the edit context.
      const { context: _, ...rest } = edited;
      return rest;
    },
  });

  register(
    "write_files",
    {
      title: "Write files",
      description: `Create or replace up to ${maxWriteFiles} files in one call, creating missing folders. Text files are UTF-8 text; send other files (images, PDFs) with encoding "base64". Files whose content is unchanged are skipped. Replacing a text file overwrites it whole; use edit_file for small changes to a file collaborators may be editing. Every path is checked first; a later failure stops the batch and lists what was written.${roleNotes.write}`,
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
      await requireProjectAccess({
        tx: db,
        projectId: id,
        userId,
        access: "write",
      });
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

  registerProjectTool(projectToolsByName.compile, {
    description:
      "Compile a project's saved sources. Counts toward your plan's compile limits like a compile in the app; repeat compiles reuse the project's warm compiler and cache. Returns a job ID; poll read_compile_logs until the status is succeeded or failed. Leave out mainFile to compile the main document.",
    run: (id, args) =>
      // Access first, so a token can't spend its limit on other projects.
      projectToolsByName.compile.run(projectContext(id), args, () =>
        limit(env.MCP_COMPILES, "compiles"),
      ),
  });

  const includeSynctex = { includeSynctex: v.optional(v.boolean()) };

  registerProjectTool(projectToolsByName.read_compile_logs, {
    description:
      "Read a compile job's status and its LaTeX, BibTeX and Biber diagnostics: errors first, then warnings, with file, line and a hint for each. A succeeded job includes a link to its PDF that works for 15 minutes. Pass includeSynctex: true to also include a 15-minute link to its .synctex.gz file.",
    input: includeSynctex,
    async run(id, args, extra) {
      const logs = await projectToolsByName.read_compile_logs.run(
        projectContext(id),
        args,
      );
      if (logs.status !== "succeeded") return logs;
      const [pdf, synctex] = await pdfLinks(
        id,
        logs.jobId,
        extra.includeSynctex === true,
      );
      return { ...logs, pdf, ...(synctex ? { synctex } : {}) };
    },
  });

  register(
    "get_pdf",
    {
      title: "Get PDF",
      description:
        "Get a link to the PDF of a project's latest successful compile, or of the given job. Anyone with the link can download that PDF for 15 minutes, without signing in; call get_pdf again for a fresh link. Pass includeSynctex: true to also include a 15-minute link to its .synctex.gz file.",
      input: {
        projectId,
        jobId: v.optional(v.pipe(v.string(), v.uuid())),
        ...includeSynctex,
      },
      readOnly: true,
    },
    async ({ projectId: id, jobId, includeSynctex }) => {
      await requireProjectAccess({
        tx: db,
        projectId: id,
        userId,
        access: "read",
      });
      const job = await findSuccessfulCompile(db, id, jobId);
      if (!job)
        throw new ToolError(
          jobId
            ? "That job has no PDF. Check its status with read_compile_logs."
            : "This project has no successful compile yet.",
        );
      const [link, synctex] = await pdfLinks(id, job.id, includeSynctex);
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

  return createMCPServer({
    name: "texfolia",
    version: "1.0.0",
    tools,
    sessions: "stateless",
    maxRequestBodySize: maxMcpRequestBytes,
  });
}

/** Shared tools whose MCP version adds to what the assistant's does. */
const adapted = {
  edit_file: true,
  compile: true,
  read_compile_logs: true,
} satisfies Partial<Record<ProjectToolDefinition["name"], true>>;
