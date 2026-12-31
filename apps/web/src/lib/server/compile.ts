import { GetObjectCommand, NoSuchKey, type S3Client } from "@aws-sdk/client-s3";
import { type CompileEngineName, CONFIG_FILENAME } from "@texfolia/latex";
import { env } from "cloudflare:workers";
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  type SQL,
  sql,
} from "drizzle-orm";

import {
  lockOrganizationWallet,
  reserveCompileBudget,
  settleUsage,
} from "#lib/server/billing/ledger.ts";
import { getStripeClient } from "#lib/server/billing/stripe-client.ts";
import { announce, checkpointDrafts } from "#lib/server/collaboration.ts";
import {
  type CompileDiagnostic,
  parseCompilerResponse,
  type ParsedCompilerResponse,
} from "#lib/server/compile/protocol.ts";
import type { Db } from "#lib/server/db/index.ts";
import { project, projectJob } from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import { compileSettings } from "#lib/server/projects/config.ts";
import {
  BUILD_LOST_AFTER_MS,
  collectGarbage,
  discardObjects,
} from "#lib/server/projects/garbage.ts";
import {
  listProjectNodes,
  lockProjectStorage,
  pickMainFile,
  type ProjectNodeWithPath,
  readNodeText,
} from "#lib/server/projects/tree.ts";

export type CompileEngine = CompileEngineName;

/** The sources cannot be built as requested, for a reason to show the caller. */
export class CompileRefused extends Error {}

export function compilerConfig() {
  const url = env.COMPILER_URL.split(",")[0]!.trim().replace(/\/+$/, "");
  return { url, token: env.COMPILER_TOKEN };
}

export interface CompileResult {
  jobId: string;
  status: "succeeded" | "failed";
  durationMs: number;
  compileMs: number;
  queueWaitMs: number;
  engineStartedAt?: number;
  log: string;
  diagnostics: CompileDiagnostic[];
  error?: string;
  pdfUrl?: string;
  synctexUrl?: string;
  needsConvergence?: boolean;
  sourceRevision?: string;
  stale?: boolean;
}

/**
 * Shared compiler transport + idempotent organization credit reservation and
 * settlement used by the editor, Agent, and MCP.
 */
async function executeBilledCompile(opts: {
  db: Db;
  organizationId: string;
  userId?: string;
  projectId?: string;
  compileId: string;
  timeoutMs: number;
  priority: number;
  affinity?: string;
  payload: Record<string, unknown>;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; response: ParsedCompilerResponse; wallMs: number }
  | { ok: false; status: number; error: string }
> {
  const reservationId = `compile:${opts.compileId}`;
  const reservation = await reserveCompileBudget(opts.db, {
    reservationId,
    organizationId: opts.organizationId,
    maxDurationMs: opts.timeoutMs,
    userId: opts.userId,
    projectId: opts.projectId,
  });
  if (!reservation.ok) {
    return reservation;
  }

  const { url, token } = compilerConfig();
  const startedMs = performance.now();

  try {
    const timeoutSignal = AbortSignal.timeout(opts.timeoutMs + 5_000);
    const signal = opts.signal
      ? AbortSignal.any([opts.signal, timeoutSignal])
      : timeoutSignal;

    const res = await fetch(`${url}/compile`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Compile-Id": opts.compileId,
        "X-Compile-Timeout-Ms": String(opts.timeoutMs),
        "X-Compile-Priority": String(opts.priority),
        ...(opts.affinity ? { "X-Compile-Affinity": opts.affinity } : {}),
      },
      body: JSON.stringify(opts.payload),
      signal,
    });

    const wallMs = Math.round(performance.now() - startedMs);
    const parsed = await parseCompilerResponse(res);

    await settleUsage(
      opts.db,
      reservationId,
      opts.organizationId,
      {
        meter: "compile",
        compileMs: parsed.compileMs,
        billable: parsed.billable,
        outcome: parsed.outcome,
        queueWaitMs: parsed.queueWaitMs,
      },
      getStripeClient(),
    );

    return { ok: true, response: parsed, wallMs };
  } catch (err) {
    const wallMs = Math.round(performance.now() - startedMs);
    const isAbort = err instanceof DOMException && err.name === "AbortError";

    // Network/infra failures and pre-response aborts do not bill unless the
    // compiler reported execution time.
    await settleUsage(opts.db, reservationId, opts.organizationId, {
      meter: "compile",
      compileMs: 0,
      billable: false,
      outcome: isAbort ? "cancelled" : "infra_error",
    });

    return {
      ok: true,
      wallMs,
      response: {
        succeeded: false,
        billable: false,
        outcome: isAbort ? "cancelled" : "infra_error",
        compileMs: 0,
        queueWaitMs: 0,
        log: err instanceof Error ? err.message : "Compile request failed",
        diagnostics: [
          {
            severity: "error",
            message:
              err instanceof Error ? err.message : "Compile request failed",
          },
        ],
        error: err instanceof Error ? err.message : "Compile request failed",
      },
    };
  }
}

function compileSources(paths: Awaited<ReturnType<typeof listProjectNodes>>) {
  return paths
    .filter((node) => node.kind !== "folder")
    .map((node) => ({
      path: node.path,
      key: node.objectKey ?? "",
      size: node.sizeBytes,
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export async function compileProject(opts: {
  db: Db;
  sources: S3Client;
  projectId: string;
  userId?: string;
  engine?: CompileEngine;
  mainFile?: string;
  clean?: boolean;
  fast?: boolean;
  expectedSourceRevision?: string;
  signal?: AbortSignal;
}): Promise<CompileResult> {
  const { db, projectId } = opts;
  await checkpointDrafts(db, projectId);
  const { organizationId, job, nodes } = await pinSources(db, projectId);
  let build;
  try {
    build = await describeBuild(opts, nodes);
  } catch (error) {
    await db.delete(projectJob).where(eq(projectJob.id, job.id));
    await announce(projectId, "project-changed");
    throw error;
  }
  const { engine, mainFile, sourceList, sourceRevision } = build;

  const exec = await executeBilledCompile({
    db: opts.db,
    organizationId,
    userId: opts.userId,
    projectId: opts.projectId,
    compileId: job.id,
    timeoutMs: 60_000,
    priority: 5,
    affinity: opts.projectId,
    signal: opts.signal,
    payload: {
      projectId: opts.projectId,
      engine,
      mainFile,
      ...(opts.clean ? { clean: true } : {}),
      ...(opts.fast && !opts.clean ? { fast: true } : {}),
      sources: sourceList,
    },
  });

  if (!exec.ok) {
    await finishBuild(opts, organizationId, job, {
      status: "failed",
      error: exec.error,
      requestDigest: sourceRevision,
      durationMs: 0,
    });
    return {
      jobId: job.id,
      status: "failed",
      durationMs: 0,
      compileMs: 0,
      queueWaitMs: 0,
      log: exec.error,
      diagnostics: [{ severity: "error", message: exec.error }],
      error: exec.error,
    };
  }

  const parsed = exec.response;
  const outputsPrefix = buildPrefix(job);
  const outputs =
    parsed.files?.filter(
      (file) => file.path && file.key === outputsPrefix + file.path,
    ) ?? [];
  const objectKey =
    outputs.find(({ path }) => path === parsed.pdfPath)?.key ?? null;
  const synctexKey = outputs.find(({ path }) =>
    /\.synctex(?:\.gz)?$/.test(path),
  )?.key;
  const succeeded = parsed.succeeded && objectKey !== null;
  const error =
    parsed.error ??
    (succeeded
      ? undefined
      : "Compiler did not return a valid PDF artifact key");

  const current = await listProjectNodes(db, projectId);
  const stale =
    current.some(({ draft }) => draft) ||
    JSON.stringify(sourceList) !== JSON.stringify(compileSources(current));
  const durationMs = parsed.compileMs > 0 ? parsed.compileMs : exec.wallMs;
  await finishBuild(opts, organizationId, job, {
    status: succeeded ? "succeeded" : "failed",
    ...(succeeded ? { objectKey, sizeBytes: BigInt(parsed.pdfSize ?? 0) } : {}),
    timeline: { synctexKey, outputs: outputs.map(({ path }) => path), stale },
    log: parsed.log.slice(0, 512 * 1024),
    diagnostics: parsed.diagnostics,
    error: error ?? null,
    requestDigest: sourceRevision,
    durationMs,
  });

  return {
    jobId: job.id,
    status: succeeded ? "succeeded" : "failed",
    durationMs,
    compileMs: parsed.compileMs,
    queueWaitMs: parsed.queueWaitMs,
    engineStartedAt: parsed.engineStartedAt,
    log: parsed.log,
    diagnostics: parsed.diagnostics,
    error,
    needsConvergence: parsed.needsConvergence,
    sourceRevision,
    stale,
    pdfUrl: succeeded ? `/api/pdf/${opts.projectId}/${job.id}` : undefined,
    synctexUrl:
      succeeded && synctexKey
        ? `/api/synctex/${opts.projectId}/${job.id}`
        : undefined,
  };
}

type Job = typeof projectJob.$inferSelect;

const buildPrefix = ({ projectId, id }: Pick<Job, "projectId" | "id">) =>
  `projects/${projectId}/builds/${id}/`;

/**
 * Takes one snapshot of the project's files for a build. Recording it with the
 * running job keeps its objects while people go on editing.
 */
function pinSources(db: Db, projectId: string) {
  return db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    const nodes = await listProjectNodes(tx, projectId);
    const [job] = await tx
      .insert(projectJob)
      .values({
        projectId,
        status: "running",
        sizeBytes: 0n,
        startedAt: new Date(),
        sourceKeys: nodes.flatMap(({ objectKey }) => objectKey ?? []),
      })
      .returning();
    return { organizationId, job: job!, nodes };
  });
}

/** Reads the build settings from the snapshot, and names its revision. */
async function describeBuild(
  opts: Parameters<typeof compileProject>[0],
  nodes: ProjectNodeWithPath[],
) {
  const toml = nodes.find(
    ({ kind, path }) => kind === "text" && path === CONFIG_FILENAME,
  );
  const settings = await compileSettings(
    nodes,
    await readNodeText(opts.sources, toml?.objectKey ?? null),
  );
  const engine = opts.engine ?? settings.engine;
  const wanted = opts.mainFile ?? settings.mainFile;
  const mainFile = pickMainFile(nodes, wanted)?.path ?? wanted;
  const sourceList = compileSources(nodes);
  const sourceRevision = await sha256Hex(
    JSON.stringify([engine, mainFile, sourceList]),
  );
  if (
    opts.expectedSourceRevision &&
    opts.expectedSourceRevision !== sourceRevision
  )
    throw new CompileRefused(
      "Sources changed. Compile again for the latest PDF.",
    );
  return { engine, mainFile, sourceList, sourceRevision };
}

/**
 * Records a result. A success replaces the artifacts of the build before it,
 * and a failure leaves them in place.
 */
async function finishBuild(
  { db, sources }: Pick<Parameters<typeof compileProject>[0], "db" | "sources">,
  organizationId: string,
  job: Job,
  result: Partial<Job> & { status: "succeeded" | "failed" },
) {
  const { projectId } = job;
  await db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, organizationId);
    const discard = (jobs: Pick<Job, "projectId" | "id">[], after?: Date) =>
      discardObjects(tx, {
        organizationId,
        projectId,
        bucket: "artifacts",
        keys: jobs.map(buildPrefix),
        deleteAfter: after,
      });
    const built = await tx
      .select({
        id: projectJob.id,
        projectId: projectJob.projectId,
        createdAt: projectJob.createdAt,
        timeline: projectJob.timeline,
      })
      .from(projectJob)
      .where(
        and(
          eq(projectJob.projectId, projectId),
          isNotNull(projectJob.objectKey),
        ),
      );
    const superseded = built.some(
      ({ createdAt }) => createdAt.getTime() > job.createdAt.getTime(),
    );
    const kept = result.status === "succeeded" && !superseded;
    const [finished] = await tx
      .update(projectJob)
      .set({
        ...result,
        ...(kept ? {} : { objectKey: null, sizeBytes: 0n }),
        sourceKeys: null,
        finishedAt: new Date(),
      })
      .where(and(eq(projectJob.id, job.id), eq(projectJob.status, "running")))
      .returning({ id: projectJob.id });
    if (!finished || !kept) {
      // A cancelled compiler may still be uploading.
      await discard([job], new Date(Date.now() + BUILD_LOST_AFTER_MS));
      return;
    }
    await discard(built);
    for (const { id, timeline } of built)
      await tx
        .update(projectJob)
        .set({
          objectKey: null,
          sizeBytes: 0n,
          timeline: { ...timeline, synctexKey: undefined, outputs: undefined },
        })
        .where(eq(projectJob.id, id));
  });
  await collectGarbage(db, sources, projectId);
  await announce(projectId, "project-changed");
}

/** Fails builds whose request ended before they could record a result. */
export async function failLostBuilds(db: Db, sources: S3Client) {
  const lost = await db
    .select({ job: projectJob, organizationId: project.organizationId })
    .from(projectJob)
    .innerJoin(project, eq(project.id, projectJob.projectId))
    .where(
      and(
        eq(projectJob.status, "running"),
        lt(projectJob.createdAt, new Date(Date.now() - BUILD_LOST_AFTER_MS)),
      ),
    );
  for (const { job, organizationId } of lost)
    await finishBuild({ db, sources }, organizationId, job, {
      status: "failed",
      error: "The build was interrupted.",
    });
}

/** Finished builds whose log a project keeps, besides the one that has the PDF. */
export const KEPT_BUILDS = 20;

/**
 * Deletes the records of older builds. Their files are gone or queued already:
 * only the build that has the PDF still stores any.
 */
export async function deleteOldBuilds(db: Db) {
  const ranked = db
    .select({
      id: projectJob.id,
      position: sql<number>`row_number() over (
        partition by ${projectJob.projectId}
        order by ${projectJob.createdAt} desc
      )`.as("position"),
    })
    .from(projectJob)
    .where(
      and(
        inArray(projectJob.status, ["succeeded", "failed"]),
        isNull(projectJob.objectKey),
      ),
    )
    .as("ranked");
  await db
    .delete(projectJob)
    .where(
      inArray(
        projectJob.id,
        db
          .select({ id: ranked.id })
          .from(ranked)
          .where(gt(ranked.position, KEPT_BUILDS)),
      ),
    );
}

export async function getCompileJob(db: Db, projectId: string, jobId: string) {
  const [job] = await db
    .select()
    .from(projectJob)
    .where(and(eq(projectJob.projectId, projectId), eq(projectJob.id, jobId)))
    .limit(1);
  return job ? serializeCompileJob(job) : null;
}

export async function getCompileArtifact(
  db: Db,
  artifacts: S3Client,
  projectId: string,
  jobId: string,
  file: "pdf" | "synctex" | { path: string },
  range?: string,
) {
  const [job] = await db
    .select({
      id: projectJob.id,
      projectId: projectJob.projectId,
      objectKey: projectJob.objectKey,
      status: projectJob.status,
      timeline: projectJob.timeline,
    })
    .from(projectJob)
    .where(and(eq(projectJob.projectId, projectId), eq(projectJob.id, jobId)))
    .limit(1);
  if (!job || job.status !== "succeeded") return null;
  const { objectKey, timeline } = job;
  const key =
    file === "pdf"
      ? objectKey
      : file === "synctex"
        ? timeline?.synctexKey
        : timeline?.outputs?.includes(file.path) &&
          buildPrefix(job) + file.path;
  if (!key) return null;
  try {
    return await artifacts.send(
      new GetObjectCommand({
        Bucket: env.ARTIFACTS_BUCKET,
        Key: key,
        Range: range,
      }),
    );
  } catch (error) {
    if (error instanceof NoSuchKey) return null;
    throw error;
  }
}

export async function listCompileJobs(db: Db, projectId: string, limit = 15) {
  const rows = await db
    .select()
    .from(projectJob)
    .where(eq(projectJob.projectId, projectId))
    .orderBy(desc(projectJob.createdAt))
    .limit(limit);

  return rows.map(serializeCompileJob);
}

/** What an open project shows of its builds. Logs are large, so they load apart. */
export async function latestBuilds(db: Db, projectId: string) {
  const newest = async (condition: SQL) => {
    const jobs = await db
      .select({
        id: projectJob.id,
        projectId: projectJob.projectId,
        objectKey: projectJob.objectKey,
        timeline: projectJob.timeline,
      })
      .from(projectJob)
      .where(and(eq(projectJob.projectId, projectId), condition))
      .orderBy(desc(projectJob.createdAt))
      .limit(1);
    return jobs.at(0);
  };
  const preview = await newest(isNotNull(projectJob.objectKey));
  const finished = await newest(
    inArray(projectJob.status, ["succeeded", "failed"]),
  );
  return {
    /** The last good PDF, which stays when a later build fails. */
    preview: preview
      ? {
          ...artifactUrls(preview),
          outputsUrl: `/api/outputs/${projectId}/${preview.id}`,
          outputs: preview.timeline?.outputs ?? [],
        }
      : null,
    finishedId: finished?.id ?? null,
  };
}

function artifactUrls({
  id,
  projectId,
  objectKey,
  timeline,
}: Pick<Job, "id" | "projectId" | "objectKey" | "timeline">) {
  return {
    pdfUrl: objectKey ? `/api/pdf/${projectId}/${id}` : undefined,
    synctexUrl:
      objectKey && timeline?.synctexKey
        ? `/api/synctex/${projectId}/${id}`
        : undefined,
  };
}

function serializeCompileJob(row: Job) {
  return {
    id: row.id,
    status: row.status,
    durationMs: row.durationMs,
    sizeBytes: Number(row.sizeBytes),
    log: row.log ?? "",
    diagnostics: row.diagnostics ?? [],
    error: row.error,
    ...artifactUrls(row),
    sourceRevision: row.requestDigest ?? undefined,
    stale: row.timeline?.stale ?? false,
    createdAt: row.createdAt.toISOString(),
  };
}
