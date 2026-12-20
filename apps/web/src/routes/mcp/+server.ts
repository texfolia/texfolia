import { json } from "@sveltejs/kit";
import { and, desc, eq, isNull } from "drizzle-orm";

import {
  type CompileEngine,
  compileProject,
  listCompileJobs,
} from "#lib/server/compile.ts";
import {
  member,
  oauthAccessToken,
  organization,
  projectJob,
  projectNode,
} from "#lib/server/db/schema.ts";
import {
  buildNodePaths,
  canWrite,
  createProjectWithFiles,
  listUserProjects,
  readNodeText,
  resolveProjectAccess,
  saveNodeContent,
  sha256Hex,
} from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

const TOOLS = [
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

const methodNotAllowed: RequestHandler = () =>
  new Response(null, { status: 405, headers: { Allow: "POST" } });

export const GET: RequestHandler = methodNotAllowed;
export const DELETE: RequestHandler = methodNotAllowed;

const WRITE_TOOLS = new Set([
  "create_project",
  "write_files",
  "delete_file",
  "compile",
]);

async function resolveMcpAuth(
  request: Request,
  locals: App.Locals,
): Promise<{ userId: string; canWriteScope: boolean } | null> {
  const header = request.headers.get("authorization");
  if (header?.startsWith("Bearer ")) {
    const token = header.slice(7).trim();
    if (token) {
      const [row] = await locals.db
        .select({
          userId: oauthAccessToken.userId,
          scopes: oauthAccessToken.scopes,
          expiresAt: oauthAccessToken.expiresAt,
        })
        .from(oauthAccessToken)
        .where(eq(oauthAccessToken.token, token))
        .limit(1);
      if (row?.userId && row.expiresAt && row.expiresAt > new Date()) {
        const scopes = Array.isArray(row.scopes)
          ? row.scopes
          : String(row.scopes ?? "").split(/\s+/);
        const hasWrite =
          scopes.includes("mcp:write") ||
          scopes.includes("write") ||
          scopes.includes("projects:write");
        return { userId: row.userId, canWriteScope: hasWrite };
      }
      return null;
    }
  }
  if (locals.user) {
    return { userId: locals.user.id, canWriteScope: true };
  }
  return null;
}

export const POST: RequestHandler = async ({ request, locals, url }) => {
  const payload = (await request.json().catch(() => null)) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: { name?: string; arguments?: Record<string, unknown> };
  } | null;

  const id = payload?.id ?? null;

  if (payload?.method === "initialize") {
    return json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        serverInfo: { name: "texfolia", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
  }

  if (payload?.method === "tools/list") {
    return json({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  }

  if (payload?.method !== "tools/call") {
    return json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: "Method not found" },
      },
      { status: 400 },
    );
  }

  const mcpAuth = await resolveMcpAuth(request, locals);
  if (!mcpAuth) {
    return json(
      { jsonrpc: "2.0", id, error: { code: -32001, message: "Unauthorized" } },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource"`,
        },
      },
    );
  }

  const toolName = payload.params?.name ?? "";
  if (WRITE_TOOLS.has(toolName) && !mcpAuth.canWriteScope) {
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

  const args = payload.params?.arguments ?? {};
  const userId = mcpAuth.userId;

  try {
    if (toolName === "list_projects") {
      return toolResult(id, {
        projects: await listUserProjects(locals.db, userId),
      });
    }

    if (toolName === "list_organizations") {
      const orgs = await locals.db
        .select({
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          role: member.role,
        })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(eq(member.userId, userId));
      return toolResult(id, { organizations: orgs });
    }

    if (toolName === "create_project") {
      const name = String(args.name || "").trim();
      if (!name) return toolError(id, "Name the project.");
      const files =
        Array.isArray(args.files) && args.files.length > 0
          ? (args.files as { path: string; content: string }[])
          : [{ path: "main.tex", content: "" }];
      const created = await createProjectWithFiles(locals.db, locals.sources, {
        ownerId: args.organizationId ? undefined : userId,
        organizationId: args.organizationId
          ? String(args.organizationId)
          : undefined,
        name,
        files,
      });
      return toolResult(id, {
        projectId: created.id,
        name: created.name,
        files: files.map((f) => f.path),
      });
    }

    const projectId = String(args.projectId || "");
    const access = await resolveProjectAccess(locals.db, projectId, userId);
    if (!access) return toolError(id, "Project not found.");

    if (toolName === "list_files") {
      const raw = await locals.db
        .select()
        .from(projectNode)
        .where(
          and(
            eq(projectNode.projectId, projectId),
            isNull(projectNode.deletedAt),
          ),
        );
      return toolResult(id, { files: buildNodePaths(raw) });
    }

    if (toolName === "read_file") {
      const targetPath = String(args.path || "");
      const raw = await locals.db
        .select()
        .from(projectNode)
        .where(
          and(
            eq(projectNode.projectId, projectId),
            isNull(projectNode.deletedAt),
          ),
        );
      const node = buildNodePaths(raw).find(
        (n) => n.path === targetPath && n.kind === "text",
      );
      if (!node) return toolError(id, `File not found: ${targetPath}`);
      const content = await readNodeText(locals.sources, node.objectKey);
      return toolResult(id, { path: node.path, content });
    }

    if (toolName === "write_files") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const files = (args.files as { path: string; content: string }[]) ?? [];
      const raw = await locals.db
        .select()
        .from(projectNode)
        .where(
          and(
            eq(projectNode.projectId, projectId),
            isNull(projectNode.deletedAt),
          ),
        );
      const existingByPath = new Map(
        buildNodePaths(raw).map((n) => [n.path, n]),
      );
      const written: string[] = [];

      for (const file of files) {
        const existing = existingByPath.get(file.path);
        if (existing) {
          await saveNodeContent(
            locals.db,
            locals.sources,
            projectId,
            existing.id,
            file.content,
          );
        } else {
          const bytes = new TextEncoder().encode(file.content);
          const hash = await sha256Hex(bytes);
          const objectKey = `projects/${projectId}/sources/${hash}`;
          await locals.sources.put(objectKey, bytes, {
            contentType: "text/plain; charset=utf-8",
          });
          await locals.db.insert(projectNode).values({
            projectId,
            parentId: null,
            name: file.path.split("/").pop()!,
            kind: "text",
            objectKey,
            sizeBytes: BigInt(bytes.byteLength),
          });
        }
        written.push(file.path);
      }
      return toolResult(id, { files: written });
    }

    if (toolName === "delete_file") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const targetPath = String(args.path || "");
      const raw = await locals.db
        .select()
        .from(projectNode)
        .where(
          and(
            eq(projectNode.projectId, projectId),
            isNull(projectNode.deletedAt),
          ),
        );
      const node = buildNodePaths(raw).find((n) => n.path === targetPath);
      if (!node) return toolError(id, `File not found: ${targetPath}`);
      await locals.db
        .update(projectNode)
        .set({ deletedAt: new Date() })
        .where(eq(projectNode.id, node.id));
      return toolResult(id, { deleted: targetPath });
    }

    if (toolName === "compile") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const res = await compileProject({
        db: locals.db,
        artifacts: locals.artifacts,
        projectId,
        engine:
          (args.engine as CompileEngine | undefined) ??
          (access.project.configEngine as CompileEngine | undefined),
        mainFile: args.mainFile
          ? String(args.mainFile)
          : (access.project.configMainFile ?? undefined),
      });
      return toolResult(id, res);
    }

    if (toolName === "read_compile_logs") {
      const jobs = await listCompileJobs(locals.db, projectId, 10);
      const job = args.jobId ? jobs.find((j) => j.id === args.jobId) : jobs[0];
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
      if (!job?.objectKey)
        return toolError(id, "This project has no successful compile yet.");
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
};
