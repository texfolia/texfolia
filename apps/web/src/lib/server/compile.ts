import { COMPILER_TOKEN, COMPILER_URL } from "$app/env/private";
import { GetObjectCommand, NoSuchKey, type S3Client } from "@aws-sdk/client-s3";
import type { CompileEngineName } from "@texfolia/latex";
import { env } from "cloudflare:workers";
import { and, desc, eq } from "drizzle-orm";

import {
  reserveCompileBudget,
  settleCompileReservation,
} from "#lib/server/billing/ledger.ts";
import { stripeClient } from "#lib/server/billing/stripe-client.ts";
import {
  checkpointProjectDrafts,
  notifyProjectChanged,
} from "#lib/server/collaboration.ts";
import {
  type CompileDiagnostic,
  parseCompilerResponse,
  type ParsedCompilerResponse,
} from "#lib/server/compile/protocol.ts";
import type { Db } from "#lib/server/db/index.ts";
import { project, projectJob } from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import { loadProjectConfig } from "#lib/server/projects/config.ts";
import { listProjectNodes, pickMainFile } from "#lib/server/projects/tree.ts";

export type CompileEngine = CompileEngineName;

export class CompileRevisionChanged extends Error {
  constructor() {
    super("Saved sources changed. Compile again for the latest PDF.");
  }
}

export function compilerConfig() {
  const url = COMPILER_URL.split(",")[0]!.trim().replace(/\/+$/, "");
  return { url, token: COMPILER_TOKEN };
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

    await settleCompileReservation(opts.db, {
      reservationId,
      organizationId: opts.organizationId,
      compileMs: parsed.compileMs,
      billable: parsed.billable,
      outcome: parsed.outcome,
      queueWaitMs: parsed.queueWaitMs,
      stripeClient,
    }).catch((err) => {
      console.warn("[compile] reservation settlement failed:", err);
    });

    return { ok: true, response: parsed, wallMs };
  } catch (err) {
    const wallMs = Math.round(performance.now() - startedMs);
    const isAbort = err instanceof DOMException && err.name === "AbortError";

    // Network/infra failures and pre-response aborts do not bill unless the
    // compiler reported execution time.
    await settleCompileReservation(opts.db, {
      reservationId,
      organizationId: opts.organizationId,
      compileMs: 0,
      billable: false,
      outcome: isAbort ? "cancelled" : "infra_error",
    }).catch(() => {});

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
  bindings?: App.Locals["bindings"];
  userId?: string;
  engine?: CompileEngine;
  mainFile?: string;
  clean?: boolean;
  fast?: boolean;
  expectedSourceRevision?: string;
  signal?: AbortSignal;
}): Promise<CompileResult> {
  const startedAt = new Date();
  await checkpointProjectDrafts({
    bindings: opts.bindings,
    db: opts.db,
    sources: opts.sources,
    projectId: opts.projectId,
  });
  const [[projRow], paths] = await Promise.all([
    opts.db
      .select({ organizationId: project.organizationId })
      .from(project)
      .where(eq(project.id, opts.projectId))
      .limit(1),
    listProjectNodes(opts.db, opts.projectId),
  ]);
  if (!projRow) throw new Error("Project not found");

  const config =
    opts.engine && opts.mainFile
      ? undefined
      : await loadProjectConfig(opts.db, opts.sources, opts.projectId, paths);
  const requestedMainFile = opts.mainFile ?? config?.mainFile;
  const chosen = pickMainFile(paths, requestedMainFile);
  const mainFile = chosen?.path ?? requestedMainFile;
  const engine = opts.engine ?? config?.engine;
  if (!mainFile || !engine) throw new Error("Missing compile configuration");

  const sourceList = compileSources(paths);

  const sourceRevision = await sha256Hex(
    JSON.stringify([engine, mainFile, sourceList]),
  );
  if (
    opts.expectedSourceRevision &&
    opts.expectedSourceRevision !== sourceRevision
  ) {
    throw new CompileRevisionChanged();
  }

  const [job] = await opts.db
    .insert(projectJob)
    .values({
      projectId: opts.projectId,
      status: "running",
      requestDigest: sourceRevision,
      sizeBytes: 0n,
      startedAt,
    })
    .returning();
  await notifyProjectChanged(opts.bindings, opts.projectId);

  const exec = await executeBilledCompile({
    db: opts.db,
    organizationId: projRow.organizationId,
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
    await opts.db
      .update(projectJob)
      .set({
        status: "failed",
        error: exec.error,
        finishedAt: new Date(),
        durationMs: 0,
      })
      .where(eq(projectJob.id, job.id));
    await notifyProjectChanged(opts.bindings, opts.projectId);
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
  const outputsPrefix = `projects/${opts.projectId}/builds/${job.id}/`;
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
  const sizeBytes = BigInt(parsed.pdfSize ?? 0);
  const error =
    parsed.error ??
    (succeeded
      ? undefined
      : "Compiler did not return a valid PDF artifact key");

  const stale =
    succeeded &&
    JSON.stringify(sourceList) !==
      JSON.stringify(
        compileSources(await listProjectNodes(opts.db, opts.projectId)),
      );
  const durationMs = parsed.compileMs > 0 ? parsed.compileMs : exec.wallMs;
  await opts.db
    .update(projectJob)
    .set({
      status: succeeded ? "succeeded" : "failed",
      objectKey,
      timeline: { synctexKey, stale },
      sizeBytes,
      log: parsed.log.slice(0, 512 * 1024),
      diagnostics: parsed.diagnostics,
      error: error ?? null,
      finishedAt: new Date(),
      durationMs,
    })
    .where(eq(projectJob.id, job.id));
  await notifyProjectChanged(opts.bindings, opts.projectId);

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
    synctexUrl: synctexKey
      ? `/api/synctex/${opts.projectId}/${job.id}`
      : undefined,
  };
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
  kind: "pdf" | "synctex",
) {
  const [job] = await db
    .select({
      objectKey: projectJob.objectKey,
      status: projectJob.status,
      timeline: projectJob.timeline,
    })
    .from(projectJob)
    .where(and(eq(projectJob.projectId, projectId), eq(projectJob.id, jobId)))
    .limit(1);
  if (!job || job.status !== "succeeded") return null;
  const key = kind === "pdf" ? job.objectKey : job.timeline?.synctexKey;
  if (!key) return null;
  try {
    const { Body } = await artifacts.send(
      new GetObjectCommand({ Bucket: env.ARTIFACTS_BUCKET, Key: key }),
    );
    return Body ?? null;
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

function serializeCompileJob(row: typeof projectJob.$inferSelect) {
  const projectId = row.projectId;
  const timeline = row.timeline;
  return {
    id: row.id,
    status: row.status,
    durationMs: row.durationMs,
    sizeBytes: Number(row.sizeBytes),
    log: row.log ?? "",
    diagnostics: row.diagnostics ?? [],
    error: row.error,
    pdfUrl: row.objectKey ? `/api/pdf/${projectId}/${row.id}` : undefined,
    sourceRevision: row.requestDigest ?? undefined,
    stale: timeline?.stale ?? false,
    synctexUrl:
      row.objectKey && timeline?.synctexKey
        ? `/api/synctex/${projectId}/${row.id}`
        : undefined,
    createdAt: row.createdAt.toISOString(),
  };
}
