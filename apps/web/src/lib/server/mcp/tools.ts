import { json } from "@sveltejs/kit";
import { compileEngines } from "@texfolia/latex";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import {
  notifyCollaborationExternalWrite,
  notifyProjectReviewsChanged,
} from "#lib/server/collaboration.ts";
import {
  compileProject,
  getCompileArtifact,
  getCompileJob,
  listCompileJobs,
} from "#lib/server/compile.ts";
import { user } from "#lib/server/db/schema.ts";
import { gitOperationFields, runGitOperation } from "#lib/server/git.ts";
import {
  listUserOrganizations,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";
import {
  acceptTypedSuggestion,
  canManage,
  canWrite,
  createProjectWithFiles,
  createReviewDiscussion,
  createTypedSuggestion,
  deleteProjectFileByPath,
  deleteReviewThread,
  listProjectNodes,
  listProjectReviews,
  listUserProjects,
  projectAgentFiles,
  readNodeBytes,
  readNodeText,
  replyToReviewThread,
  resolveProjectAccess,
  searchProjectFiles,
  updateReviewThreadStatus,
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
    description:
      "Read a project file and its revision. Binary content is returned in base64.",
    inputSchema: {
      type: "object",
      required: ["projectId", "path"],
      properties: { projectId: { type: "string" }, path: { type: "string" } },
    },
  },
  {
    name: "write_files",
    description:
      "Create or replace project files. Supply the revision returned by read_file for checked replacements.",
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
              encoding: { enum: ["utf8", "base64"] },
              expectedRevision: { type: ["string", "null"] },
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
    description: "Compile a saved project revision to PDF.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        engine: { type: "string" },
        mainFile: { type: "string" },
        expectedSourceRevision: {
          type: "string",
          description:
            "Require the saved revision returned by a previous build.",
        },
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
    name: "search_files",
    description:
      "Find literal text in saved project files and return paths and line numbers.",
    inputSchema: {
      type: "object",
      required: ["projectId", "query"],
      properties: {
        projectId: { type: "string" },
        query: { type: "string" },
        prefix: { type: "string" },
      },
    },
  },
  {
    name: "list_skills",
    description:
      "Find project instruction files and skills. Open them with read_file.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: { projectId: { type: "string" } },
    },
  },
  {
    name: "list_reviews",
    description: "List anchored comments, replies and suggestions.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: { projectId: { type: "string" } },
    },
  },
  {
    name: "update_review",
    description: "Create or update an anchored comment or suggestion.",
    inputSchema: {
      type: "object",
      required: ["projectId", "action"],
      properties: {
        projectId: { type: "string" },
        action: {
          enum: [
            "comment",
            "suggest",
            "reply",
            "resolve",
            "reopen",
            "accept",
            "reject",
            "delete",
          ],
        },
        nodeId: { type: "string" },
        threadId: { type: "string" },
        body: { type: "string" },
        quote: { type: "string" },
        suggestedText: { type: "string" },
        startLine: { type: "integer" },
        endLine: { type: "integer" },
      },
    },
  },
  {
    name: "git_status",
    description:
      "Read local Git branches, changes and history, or a working tree diff.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: {
        projectId: { type: "string" },
        diff: { type: "boolean" },
        path: { type: "string" },
      },
    },
  },
  {
    name: "git_action",
    description:
      "Manage the local Git working copy and its GitHub or GitLab remote. Commit and push are separate actions.",
    inputSchema: {
      type: "object",
      required: ["projectId", "action"],
      properties: {
        projectId: { type: "string" },
        action: {
          enum: [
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
          ],
        },
        branch: { type: "string" },
        path: { type: "string" },
        message: { type: "string" },
        remoteUrl: { type: "string" },
      },
    },
  },
  ...(
    [
      ["get_pdf", "Download the PDF from a specific successful compile."],
      [
        "get_synctex",
        "Download SyncTeX data from a specific successful compile.",
      ],
    ] as const
  ).map(([name, description]) => ({
    name,
    description,
    inputSchema: {
      type: "object",
      required: ["projectId", "jobId"],
      properties: { projectId: { type: "string" }, jobId: { type: "string" } },
    },
  })),
];

const WRITE_TOOLS = new Set([
  "create_project",
  "write_files",
  "delete_file",
  "compile",
  "update_review",
  "git_action",
]);

export function mcpToolRequiresWrite(name: string) {
  return WRITE_TOOLS.has(name);
}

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

const writeFileEntrySchema = v.object({
  ...fileEntrySchema.entries,
  encoding: v.optional(v.picklist(["utf8", "base64"]), "utf8"),
  expectedRevision: v.optional(v.nullable(v.string())),
});

const writeFilesArgsSchema = v.object({
  projectId: v.pipe(v.string(), v.trim(), v.minLength(1)),
  files: v.pipe(
    v.array(writeFileEntrySchema),
    v.minLength(1),
    v.maxLength(200),
  ),
});

const compileArgsSchema = v.object({
  projectId: v.pipe(v.string(), v.trim(), v.minLength(1)),
  engine: v.optional(v.picklist(compileEngines)),
  mainFile: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))),
  expectedSourceRevision: v.optional(
    v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
  ),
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

async function getToolActor(locals: App.Locals, userId: string) {
  const [actor] = await locals.db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId));
  if (!actor) throw new Error("User account no longer exists.");
  return actor;
}

export async function executeMcpToolCall({
  id,
  toolName,
  args,
  userId,
  canWriteScope,
  locals,
}: {
  id: string | number | null;
  toolName: string;
  args: Record<string, unknown>;
  userId: string;
  canWriteScope: boolean;
  locals: App.Locals;
}) {
  if (mcpToolRequiresWrite(toolName) && !canWriteScope) {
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

  const { bindings } = locals;
  const reqLimiter = bindings?.MCP_REQUESTS;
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
      const createLimiter = bindings?.MCP_PROJECT_CREATES;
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
        (n) => n.path === parsed.output.path && n.kind !== "folder",
      );
      if (!node) return toolError(id, `File not found: ${parsed.output.path}`);
      const isBinary = node.kind === "binary";
      const content = isBinary
        ? Buffer.from(
            await readNodeBytes(locals.sources, node.objectKey),
          ).toString("base64")
        : await readNodeText(locals.sources, node.objectKey);
      return toolResult(id, {
        path: node.path,
        content,
        encoding: isBinary ? "base64" : "utf8",
        revision: node.objectKey,
      });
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
      const files = parsed.output.files.map((file) => ({
        ...file,
        bytes:
          file.encoding === "base64"
            ? Buffer.from(file.content, "base64")
            : null,
      }));
      if (
        files.some(
          ({ bytes, content }) => bytes && bytes.toString("base64") !== content,
        )
      ) {
        return toolError(id, "Binary content must use standard padded base64.");
      }
      const written: string[] = [];
      for (const file of files) {
        const res = await writeProjectFileByPath(
          locals.db,
          locals.sources,
          projectId,
          file.path,
          file.bytes ?? file.content,
          { expectedObjectKey: file.expectedRevision },
        );
        if (!res.ok) {
          return toolError(
            id,
            written.length
              ? `${res.error}. Files already written: ${written.join(", ")}.`
              : res.error,
          );
        }
        if (!file.bytes) {
          await notifyCollaborationExternalWrite(
            bindings,
            projectId,
            res.nodeId,
            file.content,
          );
        }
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

    if (toolName === "search_files") {
      const parsed = v.safeParse(
        v.object({
          query: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(120)),
          prefix: v.optional(v.string(), ""),
        }),
        args,
      );
      if (!parsed.success) return toolError(id, "A search query is required.");
      return toolResult(
        id,
        await searchProjectFiles(
          locals.db,
          locals.sources,
          projectId,
          parsed.output,
        ),
      );
    }

    if (toolName === "list_skills") {
      return toolResult(
        id,
        projectAgentFiles(await listProjectNodes(locals.db, projectId)),
      );
    }

    if (toolName === "list_reviews") {
      return toolResult(id, await listProjectReviews(locals.db, projectId));
    }

    if (toolName === "update_review") {
      const action = args.action;
      const actor = await getToolActor(locals, userId);
      const threadId = typeof args.threadId === "string" ? args.threadId : "";
      let result;
      if (action === "comment")
        result = await createReviewDiscussion(locals.db, access, actor, args);
      else if (action === "suggest")
        result = await createTypedSuggestion(locals.db, access, actor, args);
      else if (action === "reply")
        result = await replyToReviewThread(locals.db, access, actor, args);
      else if (action === "accept") {
        const accepted = await acceptTypedSuggestion(
          locals.db,
          locals.sources,
          access,
          actor,
          threadId,
        );
        if (accepted.ok) {
          await notifyCollaborationExternalWrite(
            bindings,
            projectId,
            accepted.nodeId,
            accepted.updatedText,
          );
        }
        result = accepted;
      } else if (action === "delete")
        result = await deleteReviewThread(locals.db, access, actor, threadId);
      else if (
        action === "resolve" ||
        action === "reopen" ||
        action === "reject"
      ) {
        const status =
          action === "resolve"
            ? "resolved"
            : action === "reopen"
              ? "open"
              : "rejected";
        result = await updateReviewThreadStatus(
          locals.db,
          access,
          actor,
          threadId,
          status,
        );
      } else return toolError(id, "Invalid review action.");
      if (!result.ok) return toolError(id, result.error);
      await notifyProjectReviewsChanged(bindings, projectId);
      return toolResult(id, result);
    }

    if (toolName === "git_status") {
      return toolResult(
        id,
        await runGitOperation(locals.db, locals.sources, {
          projectId,
          action: args.diff === true ? "diff" : "status",
          path: typeof args.path === "string" ? args.path : undefined,
        }),
      );
    }

    if (toolName === "git_action") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const parsed = v.safeParse(v.object(gitOperationFields), args);
      if (!parsed.success) return toolError(id, "Invalid Git action.");
      const { action } = parsed.output;
      if (
        (action === "link" || action === "unlink") &&
        !canManage(access.role)
      ) {
        return toolError(id, "Manage access required.");
      }
      const author = await getToolActor(locals, userId);
      return toolResult(
        id,
        await runGitOperation(locals.db, locals.sources, {
          ...parsed.output,
          projectId,
          userId,
          bindings,
          authorName: author.name,
          authorEmail: author.email,
        }),
      );
    }

    if (toolName === "compile") {
      if (!canWrite(access.role))
        return toolError(id, "Write access required.");
      const compileLimiter = bindings?.MCP_COMPILES;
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
        expectedSourceRevision: parsed.output.expectedSourceRevision,
      });
      return toolResult(id, res);
    }

    if (toolName === "read_compile_logs") {
      const parsed = v.safeParse(logsArgsSchema, args);
      if (!parsed.success) return toolError(id, "Invalid arguments.");
      const job = parsed.output.jobId
        ? await getCompileJob(locals.db, projectId, parsed.output.jobId)
        : (await listCompileJobs(locals.db, projectId, 1))[0];
      if (!job) return toolError(id, "No compile job found.");
      return toolResult(id, job);
    }

    if (toolName === "get_pdf" || toolName === "get_synctex") {
      const parsed = v.safeParse(logsArgsSchema, args);
      if (!parsed.success || !parsed.output.jobId) {
        return toolError(id, "A build jobId is required.");
      }
      const { jobId } = parsed.output;
      const isPdf = toolName === "get_pdf";
      const kind = isPdf ? "pdf" : "synctex";
      const object = await getCompileArtifact(
        locals.db,
        locals.artifacts,
        projectId,
        jobId,
        kind,
      );
      if (!object) return toolError(id, "Build artifact not found.");

      return json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "resource",
              resource: {
                uri: `texfolia://projects/${projectId}/builds/${jobId}/output.${kind}`,
                mimeType: isPdf
                  ? "application/pdf"
                  : "application/octet-stream",
                blob: Buffer.from(await object.arrayBuffer()).toString(
                  "base64",
                ),
              },
            },
          ],
        },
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
