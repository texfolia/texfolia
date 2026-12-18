import { and, desc, eq, gte, isNull } from "drizzle-orm";

import { reconcileProjectJob } from "~/data/builds/job-persistence.server";
import type { Db } from "~/db";
import { project, projectJob } from "~/db/schema";
import { buildsFor } from "~/lib/builds/client";

type StoredJob = Pick<
  typeof projectJob.$inferSelect,
  | "id"
  | "status"
  | "log"
  | "diagnostics"
  | "omittedDiagnostics"
  | "error"
  | "sizeBytes"
  | "createdAt"
>;

/** How long a job the compiler hasn't reported yet counts as queued. */
const unreportedJobMs = 30_000;

function compileArtifactUrl(projectId: string, id: string) {
  return `/api/compile/${projectId}?job=${id}&artifact=pdf`;
}

// What the compiler read in the build's whole log. A build that stopped before
// TeX ran has none, which is not the same as no diagnostics.
function storedDiagnostics(
  job: Pick<StoredJob, "diagnostics" | "omittedDiagnostics">,
) {
  return job.diagnostics == null
    ? {}
    : {
        diagnostics: job.diagnostics,
        ...(job.omittedDiagnostics == null
          ? {}
          : { omittedDiagnostics: job.omittedDiagnostics }),
      };
}

/**
 * A compile job's status, log and diagnostics: from Postgres once it has
 * finished, else from the project's build coordinator, whose answer is written
 * back to Postgres. Null when the project has no such job. The caller checks
 * read access to the project first.
 */
export async function readCompileJob(db: Db, projectId: string, id: string) {
  const job = await db.query.projectJob.findFirst({
    columns: {
      id: true,
      status: true,
      createdAt: true,
      log: true,
      diagnostics: true,
      omittedDiagnostics: true,
      error: true,
      sizeBytes: true,
    },
    where: { id, projectId },
  });
  return job ? compileJobStatus(db, projectId, job) : null;
}

async function compileJobStatus(db: Db, projectId: string, job: StoredJob) {
  const { id } = job;
  if (job.status === "succeeded")
    return {
      id,
      status: "succeeded" as const,
      log: job.log ?? "",
      ...storedDiagnostics(job),
      sizeBytes: Number(job.sizeBytes),
      artifactUrl: compileArtifactUrl(projectId, id),
    };
  if (job.status === "failed")
    return {
      id,
      status: "failed" as const,
      error: job.error ?? "Compilation failed",
      log: job.log ?? "",
      ...storedDiagnostics(job),
    };

  const result = await (await buildsFor(projectId)).get(projectId, id);
  if (!result) {
    if (Date.now() - job.createdAt.getTime() < unreportedJobMs)
      return { id, status: "queued" as const };
    const error = "The compiler did not receive this job. Try again.";
    await reconcileProjectJob(db, projectId, { id, status: "failed", error });
    return { id, status: "failed" as const, error, log: "" };
  }
  if (result.status === "queued" || result.status === "running") {
    if (result.status === "running" && job.status === "queued")
      await reconcileProjectJob(db, projectId, result);
    return result;
  }
  await reconcileProjectJob(db, projectId, result);
  return result.status === "succeeded"
    ? { ...result, artifactUrl: compileArtifactUrl(projectId, id) }
    : result;
}

export async function findSuccessfulCompile(
  db: Db,
  projectId: string,
  jobId?: string,
) {
  const jobs = db
    .select({
      id: projectJob.id,
      objectKey: projectJob.objectKey,
      finishedAt: projectJob.finishedAt,
      sizeBytes: projectJob.sizeBytes,
    })
    .from(projectJob)
    .innerJoin(project, eq(project.id, projectJob.projectId))
    .where(
      and(
        eq(projectJob.projectId, projectId),
        eq(projectJob.status, "succeeded"),
        isNull(project.deletedAt),
        jobId ? eq(projectJob.id, jobId) : undefined,
      ),
    );
  const [job] = await (jobId
    ? jobs
    : jobs.orderBy(desc(projectJob.createdAt)).limit(1));
  return job;
}

type JobKey = { id: string; projectId: string };
export type CompileArtifact = Pick<
  typeof projectJob.$inferSelect,
  "id" | "status" | "objectKey"
>;

export async function listCompileHistory(
  db: Db,
  projectId: string,
  since: Date | null,
  limit: number,
) {
  const jobs = await db
    .select({
      id: projectJob.id,
      status: projectJob.status,
      error: projectJob.error,
      createdAt: projectJob.createdAt,
      startedAt: projectJob.startedAt,
      finishedAt: projectJob.finishedAt,
      timing: projectJob.timeline,
    })
    .from(projectJob)
    .where(
      and(
        eq(projectJob.projectId, projectId),
        since ? gte(projectJob.createdAt, since) : undefined,
      ),
    )
    .orderBy(desc(projectJob.createdAt))
    .limit(limit + 1);
  return {
    jobs: jobs.slice(0, limit),
    truncated: jobs.length > limit,
  };
}

export function readPreviewTimingJob(db: Db, where: JobKey) {
  return db.query.projectJob.findFirst({
    columns: { id: true, status: true, timeline: true },
    where,
  });
}

export function readJobLog(db: Db, where: JobKey) {
  return db.query.projectJob.findFirst({
    columns: { status: true, log: true },
    where,
  });
}

export function findPreviewJob(db: Db, where: JobKey) {
  return db.query.projectJob.findFirst({
    columns: { id: true },
    where,
  });
}

export function readArtifactJob(db: Db, where: JobKey) {
  return db.query.projectJob.findFirst({
    columns: { id: true, status: true, objectKey: true },
    where,
  });
}
