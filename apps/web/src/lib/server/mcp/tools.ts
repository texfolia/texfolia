import { toolDefinition } from "@tanstack/ai";
import { compileEngines } from "@texfolia/latex";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import {
  notifyCollaborationExternalWrite,
  notifyProjectChanged,
} from "#lib/server/collaboration.ts";
import { compileProject, getCompileArtifact } from "#lib/server/compile.ts";
import { user } from "#lib/server/db/schema.ts";
import { gitOperationSchema, runGitOperation } from "#lib/server/git.ts";
import {
  listUserOrganizations,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";
import {
  canManage,
  canWrite,
  listUserProjects,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";
import { createProjectWithFiles } from "#lib/server/projects/lifecycle.ts";
import {
  applyReviewOperation,
  reviewOperationSchema,
} from "#lib/server/projects/reviews.ts";
import {
  projectIdField,
  projectInspectionTools,
} from "#lib/server/projects/tools.ts";
import {
  deleteProjectFileByPath,
  writeProjectFileByPath,
} from "#lib/server/projects/tree.ts";

const fileEntrySchema = v.object({
  path: v.pipe(v.string(), v.regex(/\S/)),
  content: v.string(),
});

const createProjectArgsSchema = v.object({
  name: v.pipe(v.string(), v.regex(/\S/), v.maxLength(160)),
  organizationId: v.optional(v.pipe(v.string(), v.regex(/\S/))),
  files: v.optional(v.array(fileEntrySchema)),
});

const projectIdArgsSchema = v.object({
  projectId: projectIdField,
});

const readFileArgsSchema = v.object({
  ...projectIdArgsSchema.entries,
  path: v.pipe(v.string(), v.regex(/\S/)),
});

const writeFileEntrySchema = v.object({
  ...fileEntrySchema.entries,
  encoding: v.optional(v.picklist(["utf8", "base64"]), "utf8"),
  expectedRevision: v.optional(v.nullable(v.string())),
});

const writeFilesArgsSchema = v.object({
  projectId: projectIdField,
  files: v.pipe(
    v.array(writeFileEntrySchema),
    v.minLength(1),
    v.maxLength(200),
  ),
});

const compileArgsSchema = v.object({
  projectId: projectIdField,
  engine: v.optional(v.picklist(compileEngines)),
  mainFile: v.optional(v.pipe(v.string(), v.regex(/\S/))),
  expectedSourceRevision: v.optional(
    v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
  ),
});

function failTool(message: string): never {
  throw new Error(message);
}

async function getToolActor(locals: App.Locals, userId: string) {
  const [actor] = await locals.db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId));
  if (!actor) throw new Error("User account no longer exists.");
  return actor;
}

export function remoteProjectTools(
  locals: App.Locals,
  userId: string,
  canWriteScope: boolean,
) {
  const { bindings } = locals;
  const requireWriteScope = () => {
    if (!canWriteScope)
      failTool("Insufficient scope: mcp:write is required for this tool.");
  };
  const projectAccess = async (projectId: string) => {
    const access = await resolveProjectAccess(locals.db, projectId, userId);
    if (!access) failTool("Project not found.");
    return access;
  };

  return [
    ...projectInspectionTools(locals, userId),
    toolDefinition({
      name: "list_projects",
      description:
        "List the Texfolia projects you can open, most recently updated first.",
      inputSchema: toStandardJsonSchema(v.object({})),
    }).server(async () => {
      return {
        projects: await listUserProjects(locals.db, userId),
      };
    }),
    toolDefinition({
      name: "list_organizations",
      description: "List the organizations you belong to.",
      inputSchema: toStandardJsonSchema(v.object({})),
    }).server(async () => {
      return {
        organizations: await listUserOrganizations(locals.db, userId),
      };
    }),
    toolDefinition({
      name: "create_project",
      description: "Create a new LaTeX project from files.",
      inputSchema: toStandardJsonSchema(createProjectArgsSchema),
    }).server(async (input) => {
      requireWriteScope();
      const createLimiter = bindings?.MCP_PROJECT_CREATES;
      if (createLimiter) {
        const allowed = await createLimiter.limit({ key: userId });
        if (!allowed.success) {
          return failTool("Project creation rate limit exceeded.");
        }
      }
      const org = await resolveUserOrganization(
        locals.db,
        userId,
        input.organizationId,
      );
      if (!org) {
        return failTool("You do not belong to the requested organization.");
      }
      const files =
        input.files && input.files.length > 0
          ? input.files
          : [{ path: "main.tex", content: "" }];
      const created = await createProjectWithFiles(locals.db, locals.s3, {
        organizationId: org.id,
        name: input.name,
        files,
      });
      return {
        projectId: created.id,
        organizationId: created.organizationId,
        name: created.name,
        files: files.map((f) => f.path),
      };
    }),
    toolDefinition({
      name: "write_files",
      description:
        "Create or replace project files. Supply the revision returned by read_file for checked replacements.",
      inputSchema: toStandardJsonSchema(writeFilesArgsSchema),
    }).server(async ({ projectId, files: inputFiles }) => {
      requireWriteScope();
      const access = await projectAccess(projectId);
      if (!canWrite(access.role)) return failTool("Write access required.");
      const files = inputFiles.map((file) => ({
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
        return failTool("Binary content must use standard padded base64.");
      }
      const written: string[] = [];
      for (const file of files) {
        const res = await writeProjectFileByPath(
          locals.db,
          locals.s3,
          projectId,
          file.path,
          file.bytes ?? file.content,
          { expectedObjectKey: file.expectedRevision },
        );
        if (!res.ok) {
          return failTool(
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
      await notifyProjectChanged(bindings, projectId);
      return { files: written };
    }),
    toolDefinition({
      name: "delete_file",
      description: "Delete a file from a project.",
      inputSchema: toStandardJsonSchema(readFileArgsSchema),
    }).server(async ({ projectId, path }) => {
      requireWriteScope();
      const access = await projectAccess(projectId);
      if (!canWrite(access.role)) return failTool("Write access required.");
      const res = await deleteProjectFileByPath(locals.db, projectId, path);
      if (!res.ok) return failTool(res.error);
      await notifyProjectChanged(bindings, projectId);
      return { deleted: path };
    }),
    toolDefinition({
      name: "compile",
      description: "Compile a saved project revision to PDF.",
      inputSchema: toStandardJsonSchema(compileArgsSchema),
    }).server(async ({ projectId, ...options }, ctx) => {
      requireWriteScope();
      const access = await projectAccess(projectId);
      if (!canWrite(access.role)) return failTool("Write access required.");
      const compileLimiter = bindings?.MCP_COMPILES;
      if (compileLimiter) {
        const allowed = await compileLimiter.limit({ key: userId });
        if (!allowed.success) {
          return failTool("Compile rate limit exceeded.");
        }
      }
      const res = await compileProject({
        db: locals.db,
        sources: locals.s3,
        bindings,
        projectId,
        userId,
        engine: options.engine,
        mainFile: options.mainFile?.trim(),
        expectedSourceRevision: options.expectedSourceRevision,
        signal: ctx?.abortSignal,
      });
      return res;
    }),
    toolDefinition({
      name: "update_review",
      description: "Create or update an anchored comment or suggestion.",
      inputSchema: toStandardJsonSchema(reviewOperationSchema),
    }).server(async (operation) => {
      requireWriteScope();
      const access = await projectAccess(operation.projectId);
      const actor = await getToolActor(locals, userId);
      const result = await applyReviewOperation(
        locals,
        access,
        actor,
        operation,
      );
      if (!result.ok) return failTool(result.error);
      return result;
    }),
    toolDefinition({
      name: "git_action",
      description:
        "Manage the local Git working copy and its GitHub or GitLab remote. Commit and push are separate actions.",
      inputSchema: toStandardJsonSchema(
        v.object({
          ...projectIdArgsSchema.entries,
          ...gitOperationSchema.entries,
        }),
      ),
    }).server(async ({ projectId, ...options }) => {
      requireWriteScope();
      const access = await projectAccess(projectId);
      if (!canWrite(access.role)) return failTool("Write access required.");
      const { action } = options;
      if (
        (action === "link" || action === "unlink") &&
        !canManage(access.role)
      ) {
        return failTool("Manage access required.");
      }
      const author = await getToolActor(locals, userId);
      return await runGitOperation(locals, {
        ...options,
        projectId,
        userId,
        authorName: author.name,
        authorEmail: author.email,
      });
    }),
    toolDefinition({
      name: "get_pdf",
      description: "Download PDF from a specific successful compile.",
      inputSchema: toStandardJsonSchema(
        v.object({
          ...projectIdArgsSchema.entries,
          jobId: v.pipe(v.string(), v.regex(/\S/)),
        }),
      ),
    }).server(async ({ projectId, jobId }) => {
      await projectAccess(projectId);
      const object = await getCompileArtifact(
        locals.db,
        locals.s3,
        projectId,
        jobId,
        "pdf",
      );
      if (!object) failTool("Build artifact not found.");
      return {
        content: [
          {
            type: "resource" as const,
            resource: {
              uri: `texfolia://projects/${projectId}/builds/${jobId}/output.pdf`,
              mimeType: "application/pdf",
              blob: await object.transformToString("base64"),
            },
          },
        ],
      };
    }),
    toolDefinition({
      name: "get_synctex",
      description: "Download SyncTeX data from a specific successful compile.",
      inputSchema: toStandardJsonSchema(
        v.object({
          ...projectIdArgsSchema.entries,
          jobId: v.pipe(v.string(), v.regex(/\S/)),
        }),
      ),
    }).server(async ({ projectId, jobId }) => {
      await projectAccess(projectId);
      const object = await getCompileArtifact(
        locals.db,
        locals.s3,
        projectId,
        jobId,
        "synctex",
      );
      if (!object) failTool("Build artifact not found.");
      return {
        content: [
          {
            type: "resource" as const,
            resource: {
              uri: `texfolia://projects/${projectId}/builds/${jobId}/output.synctex`,
              mimeType: "application/octet-stream",
              blob: await object.transformToString("base64"),
            },
          },
        ],
      };
    }),
  ];
}
