import { json } from "@sveltejs/kit";
import { compileEngines } from "@texfolia/latex";
import { and, desc, eq } from "drizzle-orm";
import * as v from "valibot";

import { notifyCollaborationExternalWrite } from "#lib/server/collaboration.ts";
import { compileProject, listCompileJobs } from "#lib/server/compile.ts";
import { projectJob } from "#lib/server/db/schema.ts";
import {
  listUserOrganizations,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";
import {
  canWrite,
  createProjectWithFiles,
  deleteProjectFileByPath,
  listProjectNodes,
  listUserProjects,
  readNodeText,
  resolveProjectAccess,
  writeProjectFileByPath,
} from "#lib/server/projects.ts";

export const MCP_TOOLS = [
  {
    name: "list_projects",
    description:
      "List the Texfolia projects you can open, most recently updated first.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_organizations",
    description: "List the organizations you belong to.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_project",
    description: "Create a new LaTeX project from files.",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        organizationId: { type: "string" },
        files: {
          type: "array",
          items: {
            type: "object",
            required: ["path", "content"],
            properties: {
              path: { type: "string" },
              content: { type: "string" },
            },
          },
        },
      },
    },
  },
  {
    name: "list_files",
    description: "List files and folders in a project.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: { projectId: { type: "string" } },
    },
  },
  {
    name: "read_file",
    description: "Read a text file in a project.",
    inputSchema: {
      type: "object",
      required: ["projectId", "path"],
      properties: { projectId: { type: "string" }, path: { type: "string" } },
    },
  },
  {
    name: "write_files",
    description: "Create or replace text files in a project.",
    inputSchema: {
      type: "object",
      required: ["projectId", "files"],
      properties: {
        projectId: { type: "string" },
        files: {
          type: "array",
          items: {
            type: "object",
            required: ["path", "content"],
            properties: {
              path: { type: "string" },
              content: { type: "string" },
            },
          },
        },
      },
    },
  },
  {
    name: "delete_file",
    description: "Delete a file from a project.",
    inputSchema: {
      type: "object",
      required: ["projectId", "path"],
      properties: { projectId: { type: "string" }, path: { type: "string" } },
    },
  },
  {
    name: "compile",
    description: "Compile a project’s LaTeX sources to PDF.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        engine: { type: "string" },
        mainFile: { type: "string" },
      },
    },
  },
  {
    name: "read_compile_logs",
    description: "Read a compile job’s status, diagnostics, and logs.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: { projectId: { type: "string" }, jobId: { type: "string" } },
    },
  },
  {
    name: "get_pdf",
    description: "Get the PDF URL of the latest successful compile.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: { projectId: { type: "string" }, jobId: { type: "string" } },
    },
  },
];

const WRITE_TOOLS = new Set([
  "create_project",
  "write_files",
  "delete_file",
  "compile",
]);

const fileEntrySchema = v.object({
  path: v.pipe(v.string(), v.trim(), v.minLength(1)),
  content: v.string(),
});

const createProjectArgsSchema = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(160)),
  organizationId: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))),
  files: v.optional(v.array(fileEntrySchema)),
});

const projectIdArgsSchema = v.object({
  projectId: v.pipe(v.string(), v.trim(), v.minLength(1)),
});

const readFileArgsSchema = v.object({
  projectId: v.pipe(v.string(), v.trim(), v.minLength(1)),
  path: v.pipe(v.string(), v.trim(), v.minLength(1)),
});

const writeFilesArgsSchema = v.object({
  projectId: v.pipe(v.string(), v.trim(), v.minLength(1)),
  files: v.pipe(v.array(fileEntrySchema), v.minLength(1), v.maxLength(200)),
});

const compileArgsSchema = v.object({
  projectId: v.pipe(v.string(), v.trim(), v.minLength(1)),
  engine: v.optional(v.picklist(compileEngines)),
  mainFile: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))),
});

const logsArgsSchema = v.object({
  projectId: v.pipe(v.string(), v.trim(), v.minLength(1)),
  jobId: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))),
});

function toolResult(id: string | number | null, value: unknown) {
  return json({
    jsonrpc: "2.0",
    id,
    result: {
      content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    },
  });
}

function toolError(id: string | number | null, message: string) {
  return json({
    jsonrpc: "2.0",
    id,
    result: { content: [{ type: "text", text: message }], isError: true },
  });
}

export async function executeMcpToolCall({
  id,
  toolName,
  args,
  userId,
  canWriteScope,
  locals,
  platform,
  url,
}: {
  id: string | number | null;
  toolName: string;
  args: Record<string, unknown>;
  userId: string;
  canWriteScope: boolean;
  locals: App.Locals;
  platform?: App.Platform;
  url: URL;
}) {
  if (WRITE_TOOLS.has(toolName) && !canWriteScope) {
    return json(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32003,
          message: "Insufficient scope: mcp:write is required for this tool.",
        },
      },
      {
        status: 403,
        headers: {
          "WWW-Authenticate": `Bearer error="insufficient_scope", scope="mcp:write"`,
        },
      },
    );
  }

  const reqLimiter = platform?.env?.MCP_REQUESTS;
  if (reqLimiter) {
    const allowed = await reqLimiter.limit({ key: userId });
    if (!allowed.success)
      return toolError(id, "MCP request rate limit exceeded.");
  }

  try {
    if (toolName === "list_projects") {
      return toolResult(id, {
        projects: await listUserProjects(locals.db, userId),
      });
    }

    if (toolName === "list_organizations") {
      return toolResult(id, {
        organizations: await listUserOrganizations(locals.db, userId),
      });
    }

    if (toolName === "create_project") {
      const createLimiter = platform?.env?.MCP_PROJECT_CREATES;
      if (createLimiter) {
        const allowed = await createLimiter.limit({ key: userId });
        if (!allowed.success) {
          return toolError(id, "Project creation rate limit exceeded.");
        }
      }
      const parsed = v.safeParse(createProjectArgsSchema, args);
      if (!parsed.success) {
        return toolError(
          id,
          parsed.issues[0]?.message ?? "Invalid create_project arguments.",
        );
      }
      const org = await resolveUserOrganization(
        locals.db,
        userId,
        parsed.output.organizationId,
      );
      if (!org) {
        return toolError(
          id,
          "You do not belong to the requested organization.",
        );
      }
      const files =
        parsed.output.files && parsed.output.files.length > 0
          ? parsed.output.files
          : [{ path: "main.tex", content: "" }];
      const created = await createProjectWithFiles(locals.db, locals.sources, {
        organizationId: org.id,
        name: parsed.output.name,
        files,
      });
      return toolResult(id, {
        projectId: created.id,
        organizationId: created.organizationId,
        name: created.name,
        files: files.map((f) => f.path),
      });
    }

    const parsedProject = v.safeParse(projectIdArgsSchema, args);
    if (!parsedProject.success) {
      return toolError(id, "Missing or invalid projectId.");
    }
    const { projectId } = parsedProject.output;
    const access = await resolveProjectAccess(locals.db, projectId, userId);
    if (!access) return toolError(id, "Project not found.");

    if (toolName === "list_files") {
      return toolResult(id, {
        files: await listProjectNodes(locals.db, projectId),
      });
    }

    if (toolName === "read_file") {
      const parsed = v.safeParse(readFileArgsSchema, args);
      if (!parsed.success) return toolError(id, "Missing path.");
      const nodes = await listProjectNodes(locals.db, projectId);
      const node = nodes.find(
        (n) => n.path === parsed.output.path && n.kind === "text",
      );
      if (!node) return toolError(id, `File not found: ${parsed.output.path}`);
      const content = await readNodeText(locals.sources, node.objectKey);
      return toolResult(id, { path: node.path, content });
    }

    if (toolName === "write_files") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const parsed = v.safeParse(writeFilesArgsSchema, args);
      if (!parsed.success) {
        return toolError(
          id,
          parsed.issues[0]?.message ?? "Invalid write_files arguments.",
        );
      }
      const written: string[] = [];
      for (const file of parsed.output.files) {
        const res = await writeProjectFileByPath(
          locals.db,
          locals.sources,
          projectId,
          file.path,
          file.content,
        );
        if (!res.ok) return toolError(id, res.error);
        await notifyCollaborationExternalWrite(
          platform?.env,
          projectId,
          res.nodeId,
          file.content,
        );
        written.push(res.path);
      }
      return toolResult(id, { files: written });
    }

    if (toolName === "delete_file") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const parsed = v.safeParse(readFileArgsSchema, args);
      if (!parsed.success) return toolError(id, "Missing path.");
      const res = await deleteProjectFileByPath(
        locals.db,
        projectId,
        parsed.output.path,
      );
      if (!res.ok) return toolError(id, res.error);
      return toolResult(id, { deleted: parsed.output.path });
    }

    if (toolName === "compile") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const compileLimiter = platform?.env?.MCP_COMPILES;
      if (compileLimiter) {
        const allowed = await compileLimiter.limit({ key: userId });
        if (!allowed.success) {
          return toolError(id, "Compile rate limit exceeded.");
        }
      }
      const parsed = v.safeParse(compileArgsSchema, args);
      if (!parsed.success) {
        return toolError(
          id,
          parsed.issues[0]?.message ?? "Invalid compile arguments.",
        );
      }
      const res = await compileProject({
        db: locals.db,
        sources: locals.sources,
        artifacts: locals.artifacts,
        projectId,
        userId,
        engine: parsed.output.engine,
        mainFile: parsed.output.mainFile,
      });
      return toolResult(id, res);
    }

    if (toolName === "read_compile_logs") {
      const parsed = v.safeParse(logsArgsSchema, args);
      if (!parsed.success) return toolError(id, "Invalid arguments.");
      const jobs = await listCompileJobs(locals.db, projectId, 10);
      const job = parsed.output.jobId
        ? jobs.find((j) => j.id === parsed.output.jobId)
        : jobs[0];
      if (!job) return toolError(id, "No compile job found.");
      return toolResult(id, job);
    }

    if (toolName === "get_pdf") {
      const [job] = await locals.db
        .select()
        .from(projectJob)
        .where(
          and(
            eq(projectJob.projectId, projectId),
            eq(projectJob.status, "succeeded"),
          ),
        )
        .orderBy(desc(projectJob.createdAt))
        .limit(1);
      if (!job?.objectKey) {
        return toolError(id, "This project has no successful compile yet.");
      }
      return toolResult(id, {
        jobId: job.id,
        bytes: Number(job.sizeBytes),
        url: `${url.origin}/api/pdf/${projectId}/${job.id}`,
      });
    }

    return toolError(id, `Unknown tool: ${toolName}`);
  } catch (err) {
    return toolError(
      id,
      err instanceof Error ? err.message : "Tool execution failed.",
    );
  }
}
