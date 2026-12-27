import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import { announce, readDocument } from "#lib/server/collaboration.ts";
import {
  compileProject,
  CompileRefused,
  getCompileJob,
  latestBuilds,
} from "#lib/server/compile.ts";
import {
  canComment,
  canManage,
  canWrite,
} from "#lib/server/projects/access.ts";
import {
  loadProjectConfig,
  projectConfigPatchSchema,
  updateProjectConfig,
} from "#lib/server/projects/config.ts";
import { renameProject } from "#lib/server/projects/lifecycle.ts";
import { requireProject, requireUser } from "#lib/server/projects/request.ts";
import { listProjectNodes, pickMainFile } from "#lib/server/projects/tree.ts";
import type { RequestContext } from "#lib/server/services.ts";

const id = v.pipe(v.string(), v.uuid());

async function loadWorkspace(context: RequestContext, projectId: string) {
  const { db, s3 } = context;
  const access = await requireProject(context, projectId);
  const nodes = await listProjectNodes(db, projectId);
  const builds = await latestBuilds(db, projectId);
  const config = await loadProjectConfig(db, s3, projectId, nodes);
  return {
    projectName: access.project.name,
    engine: config.engine,
    mainFile: config.mainFile,
    gitBranch: access.project.gitBranch,
    canWrite: canWrite(access.role),
    canReview: canComment(access.role),
    canManage: canManage(access.role),
    nodes,
    builds,
  };
}

const getProjectWorkspace = createServerFn()
  .validator(id)
  .handler(({ context, data: projectId }) => loadWorkspace(context, projectId));

/** Loads a project with the text of its main file, to show both at once. */
export const openProject = createServerFn()
  .validator(id)
  .handler(async ({ context, data: projectId }) => {
    const workspace = await loadWorkspace(context, projectId);
    const main = pickMainFile(workspace.nodes, workspace.mainFile);
    return {
      workspace,
      mainSource: main && {
        nodeId: main.id,
        text: (await readDocument(context.db, context.s3, projectId, main))
          .text,
      },
    };
  });

export type ProjectWorkspace = Awaited<ReturnType<typeof getProjectWorkspace>>;

export const projectWorkspaceQuery = (projectId: string) =>
  queryOptions({
    queryKey: ["project", projectId, "workspace"],
    queryFn: ({ signal }) => getProjectWorkspace({ data: projectId, signal }),
    // The project's room reports every change.
    staleTime: Infinity,
  });

const readBuildLog = createServerFn()
  .validator(v.object({ projectId: id, jobId: id }))
  .handler(async ({ context, data: { projectId, jobId } }) => {
    await requireProject(context, projectId);
    const job = await getCompileJob(context.db, projectId, jobId);
    if (!job) throw new RequestError(404, "Build not found");
    // A build that never reached the compiler has only its error.
    return job.log || (job.error ?? "");
  });

export const buildLogQuery = (projectId: string, jobId: string) =>
  queryOptions({
    queryKey: ["project", projectId, "build-log", jobId],
    queryFn: ({ signal }) =>
      readBuildLog({ data: { projectId, jobId }, signal }),
    // A finished build never changes.
    staleTime: Infinity,
  });

export const compileSources = createServerFn({ method: "POST" })
  .validator(
    v.object({
      projectId: id,
      fast: v.boolean(),
      expectedSourceRevision: v.optional(
        v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/)),
      ),
    }),
  )
  .handler(async ({ context, data }) => {
    const { projectId, fast, expectedSourceRevision } = data;
    await requireProject(context, projectId, canWrite);
    const result = await compileProject({
      db: context.db,
      sources: context.s3,
      projectId,
      userId: context.user?.id,
      fast,
      expectedSourceRevision,
    }).catch((cause: unknown) => {
      if (cause instanceof CompileRefused)
        throw new RequestError(409, cause.message);
      throw cause;
    });
    return {
      status: result.status,
      error: result.error,
      stale: result.stale ?? false,
      needsConvergence: result.needsConvergence ?? false,
      sourceRevision: result.sourceRevision,
    };
  });

export const changeProjectConfig = createServerFn({ method: "POST" })
  .validator(
    v.object({
      projectId: id,
      patch: v.object({
        ...projectConfigPatchSchema.entries,
        name: v.optional(
          v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(160)),
        ),
      }),
    }),
  )
  .handler(async ({ context, data: { projectId, patch } }) => {
    const { db, s3 } = context;
    const { name, ...config } = patch;
    await requireProject(context, projectId, canWrite);
    if (name !== undefined)
      await renameProject(db, projectId, requireUser(context).id, name);
    if (Object.values(config).some((value) => value !== undefined)) {
      await updateProjectConfig(db, s3, projectId, config);
      await announce(projectId, "project-changed");
    }
  });
