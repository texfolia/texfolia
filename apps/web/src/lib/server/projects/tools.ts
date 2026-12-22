import { toolDefinition } from "@tanstack/ai";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

import { getCompileJob, listCompileJobs } from "#lib/server/compile.ts";
import { runGitOperation } from "#lib/server/git.ts";
import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import { listProjectReviews } from "#lib/server/projects/reviews.ts";
import {
  listProjectNodes,
  projectAgentFiles,
  readNodeBytes,
  readNodeText,
  searchProjectFiles,
} from "#lib/server/projects/tree.ts";

export const projectIdField = v.pipe(v.string(), v.uuid());
export const toolPathField = v.pipe(v.string(), v.regex(/\S/));

export function projectInspectionTools(
  locals: App.Locals,
  userId: string,
  boundProjectId?: string,
) {
  const projectFields = boundProjectId
    ? v.object({})
    : v.object({ projectId: projectIdField });
  const searchFields = {
    query: v.pipe(v.string(), v.regex(/\S/), v.maxLength(120)),
    prefix: v.optional(v.string(), ""),
  };
  const resolve = async (input: object) => {
    const projectId =
      boundProjectId ??
      ("projectId" in input && typeof input.projectId === "string"
        ? input.projectId
        : undefined);
    if (
      !projectId ||
      !(await resolveProjectAccess(locals.db, projectId, userId))
    ) {
      throw new Error("Project not found.");
    }
    return projectId;
  };

  const listFields = { prefix: v.optional(v.string(), "") };
  const readFields = { path: toolPathField };
  const logFields = { jobId: v.optional(v.pipe(v.string(), v.uuid())) };
  return [
    toolDefinition({
      name: "list_files",
      description: "List files and folders in the project.",
      inputSchema: toStandardJsonSchema(
        boundProjectId
          ? v.object(listFields)
          : v.object({ projectId: projectIdField }),
      ),
    }).server(async (input) => {
      const projectId = await resolve(input);
      const files = await listProjectNodes(locals.db, projectId);
      const prefix =
        "prefix" in input && typeof input.prefix === "string"
          ? input.prefix
          : "";
      return {
        files: boundProjectId
          ? files
              .filter(({ path }) => path.startsWith(prefix))
              .slice(0, 100)
              .map(({ path, kind }) => ({ path, kind }))
          : files,
      };
    }),
    toolDefinition({
      name: "read_file",
      description: boundProjectId
        ? "Read a saved text file, including AGENTS.md instructions and project skill files."
        : "Read a project file and its revision. Binary files are returned in base64.",
      inputSchema: toStandardJsonSchema(
        boundProjectId
          ? v.object({
              ...readFields,
              offset: v.optional(
                v.pipe(v.number(), v.integer(), v.minValue(0)),
                0,
              ),
            })
          : v.object({ ...readFields, projectId: projectIdField }),
      ),
    }).server(async (input) => {
      const projectId = await resolve(input);
      const node = (await listProjectNodes(locals.db, projectId)).find(
        ({ path, kind }) =>
          path === input.path.trim() &&
          (boundProjectId ? kind === "text" : kind !== "folder"),
      );
      if (!node) throw new Error(`File not found: ${input.path}`);
      const binary = node.kind === "binary";
      const content = binary
        ? Buffer.from(
            await readNodeBytes(locals.sources, node.objectKey),
          ).toString("base64")
        : await readNodeText(locals.sources, node.objectKey);
      if (!boundProjectId)
        return {
          path: node.path,
          content,
          encoding: binary ? "base64" : "utf8",
          revision: node.objectKey,
        };
      const offset =
        "offset" in input && typeof input.offset === "number"
          ? input.offset
          : 0;
      const next = offset + 10_000;
      return {
        path: input.path,
        revision: node.objectKey,
        text: content.slice(offset, next),
        next: next < content.length ? next : null,
      };
    }),
    toolDefinition({
      name: boundProjectId ? "compile_logs" : "read_compile_logs",
      description:
        "Read logs from a saved build. Omit the job ID to read the most recent build.",
      inputSchema: toStandardJsonSchema(
        boundProjectId
          ? v.object(logFields)
          : v.object({ ...logFields, projectId: projectIdField }),
      ),
    }).server(async (input) => {
      const projectId = await resolve(input);
      const job = input.jobId
        ? await getCompileJob(locals.db, projectId, input.jobId)
        : (await listCompileJobs(locals.db, projectId, 1))[0];
      if (!boundProjectId && !job) throw new Error("No compile job found.");
      return boundProjectId && job
        ? { id: job.id, status: job.status, log: job.log.slice(-8000) }
        : (job ?? null);
    }),
    toolDefinition({
      name: "list_reviews",
      description: "Read anchored comments, replies and suggestions.",
      inputSchema: toStandardJsonSchema(projectFields),
    }).server(async (input) => {
      const projectId = await resolve(input);
      const reviews = await listProjectReviews(locals.db, projectId);
      return boundProjectId
        ? reviews.slice(0, 15).map((item) => ({
            ...item,
            comments: item.comments
              .slice(-3)
              .map((entry) => ({ ...entry, body: entry.body.slice(0, 600) })),
          }))
        : reviews;
    }),
    toolDefinition({
      name: "git_status",
      description:
        "Read local Git branches, changes and history, or a working tree diff.",
      inputSchema: toStandardJsonSchema(
        boundProjectId
          ? v.object({})
          : v.object({
              projectId: projectIdField,
              diff: v.optional(v.boolean()),
              path: v.optional(v.string()),
            }),
      ),
    }).server(async (input) =>
      runGitOperation(locals.db, locals.sources, {
        projectId: await resolve(input),
        action: "diff" in input && input.diff === true ? "diff" : "status",
        path:
          "path" in input && typeof input.path === "string"
            ? input.path
            : undefined,
      }),
    ),
    toolDefinition({
      name: "list_skills",
      description:
        "Find project AGENTS.md instructions and .agents/skills/<name>/SKILL.md entry points. Open them with read_file.",
      inputSchema: toStandardJsonSchema(projectFields),
    }).server(async (input) => {
      const projectId = await resolve(input);
      return projectAgentFiles(await listProjectNodes(locals.db, projectId));
    }),
    toolDefinition({
      name: "search_files",
      description:
        "Find literal text in saved project files and return paths and line numbers.",
      inputSchema: toStandardJsonSchema(
        boundProjectId
          ? v.object(searchFields)
          : v.object({ ...searchFields, projectId: projectIdField }),
      ),
    }).server(async ({ query, prefix = "", ...input }, ctx) => {
      const projectId = await resolve(input);
      return searchProjectFiles(locals.db, locals.sources, projectId, {
        query,
        prefix,
        signal: ctx?.abortSignal,
      });
    }),
  ];
}
