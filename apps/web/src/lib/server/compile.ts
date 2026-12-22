import {
  COMPILER_TOKEN,
  COMPILER_URL,
  STRIPE_SECRET_KEY,
} from "$app/env/private";
import type { CompileEngineName } from "@texfolia/latex";
import { and, desc, eq } from "drizzle-orm";

import {
  reserveCompileBudget,
  settleCompileReservation,
} from "#lib/server/billing.ts";
import {
  classifyCompileOutcome,
  type CompileDiagnostic,
  type CompileTiming,
  parseCompilerResponse,
  type ParsedCompilerResponse,
  readTarEntries,
} from "#lib/server/compile/protocol.ts";
import type { Db } from "#lib/server/db/index.ts";

export {
  classifyCompileOutcome,
  type CompileDiagnostic,
  type CompileTiming,
  parseCompilerResponse,
  type ParsedCompilerResponse,
  readTarEntries,
};
import { project, projectJob } from "#lib/server/db/schema.ts";
import {
  listProjectNodes,
  loadProjectConfig,
  pickMainFile,
  sha256Hex,
} from "#lib/server/projects.ts";
import type { ObjectBucket } from "#lib/server/storage.ts";

export type CompileEngine = CompileEngineName;

export class CompileRevisionChanged extends Error {
  constructor() {
    super("Saved sources changed. Compile again for the latest PDF.");
  }
}

export function compilerConfig() {
  const url = (COMPILER_URL || "http://localhost:8080")
    .split(",")[0]!
    .trim()
    .replace(/\/+$/, "");
  const token = COMPILER_TOKEN || "local_compiler_token";
  return { url, token };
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
    const parsed = await parseCompilerResponse(res, wallMs);

    await settleCompileReservation(opts.db, {
      reservationId,
      organizationId: opts.organizationId,
      compileMs: parsed.compileMs,
      billable: parsed.billable,
      outcome: parsed.outcome,
      queueWaitMs: parsed.queueWaitMs,
      stripeKey: STRIPE_SECRET_KEY || undefined,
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
        status: isAbort ? 409 : 503,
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
  sources: ObjectBucket;
  artifacts: ObjectBucket;
  projectId: string;
  userId?: string;
  engine?: CompileEngine;
  mainFile?: string;
  clean?: boolean;
  fast?: boolean;
  expectedSourceRevision?: string;
  signal?: AbortSignal;
}): Promise<CompileResult> {
  const startedAt = new Date();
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
  const pdfName = mainFile
    .split("/")
    .at(-1)
    ?.replace(/\.tex$/i, ".pdf");
  const pdf = outputs.find((file) => file.path === pdfName);
  const synctex = outputs.find((file) =>
    /\.synctex(?:\.gz)?$/.test(file.path ?? ""),
  );
  let objectKey: string | null = null;
  let synctexKey = synctex?.key;
  let sizeBytes = 0n;
  if (parsed.succeeded && parsed.pdfBytes) {
    objectKey = pdf?.key ?? `${outputsPrefix}main.pdf`;
    sizeBytes = BigInt(parsed.pdfBytes.byteLength);
    if (!pdf) {
      await opts.artifacts.put(objectKey, parsed.pdfBytes, {
        contentType: "application/pdf",
      });
    }
  }
  if (!synctexKey && parsed.synctexBytes?.byteLength) {
    synctexKey = syncTexObjectKey(opts.projectId, job.id);
    await opts.artifacts.put(synctexKey, parsed.synctexBytes, {
      contentType: "application/octet-stream",
    });
  }

  const stale =
    parsed.succeeded &&
    JSON.stringify(sourceList) !==
      JSON.stringify(
        compileSources(await listProjectNodes(opts.db, opts.projectId)),
      );
  const durationMs = parsed.compileMs > 0 ? parsed.compileMs : exec.wallMs;
  await opts.db
    .update(projectJob)
    .set({
      status: parsed.succeeded ? "succeeded" : "failed",
      objectKey,
      timeline: { synctexKey, stale },
      sizeBytes,
      log: parsed.log.slice(0, 512 * 1024),
      diagnostics: parsed.diagnostics,
      error: parsed.error ?? null,
      finishedAt: new Date(),
      durationMs,
    })
    .where(eq(projectJob.id, job.id));

  return {
    jobId: job.id,
    status: parsed.succeeded ? "succeeded" : "failed",
    durationMs,
    compileMs: parsed.compileMs,
    queueWaitMs: parsed.queueWaitMs,
    engineStartedAt: parsed.engineStartedAt,
    log: parsed.log,
    diagnostics: parsed.diagnostics,
    error: parsed.error,
    needsConvergence: parsed.needsConvergence,
    sourceRevision,
    stale,
    pdfUrl: parsed.succeeded
      ? `/api/pdf/${opts.projectId}/${job.id}`
      : undefined,
    synctexUrl: synctexKey
      ? `/api/synctex/${opts.projectId}/${job.id}`
      : undefined,
  };
}

function syncTexObjectKey(projectId: string, jobId: string) {
  return `builds/${projectId}/${jobId}/output.synctex`;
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
  artifacts: ObjectBucket,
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
  const outputs = job.timeline as { synctexKey?: string } | null;
  const key =
    kind === "pdf"
      ? job.objectKey
      : (outputs?.synctexKey ??
        (outputs === null ? syncTexObjectKey(projectId, jobId) : null));
  return key ? artifacts.get(key) : null;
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
  const timeline = row.timeline as {
    synctexKey?: string;
    stale?: boolean;
  } | null;
  return {
    id: row.id,
    status: row.status,
    durationMs: row.durationMs,
    sizeBytes: Number(row.sizeBytes),
    log: row.log ?? "",
    diagnostics: (Array.isArray(row.diagnostics)
      ? row.diagnostics
      : []) as CompileDiagnostic[],
    error: row.error,
    pdfUrl: row.objectKey ? `/api/pdf/${projectId}/${row.id}` : undefined,
    sourceRevision: row.requestDigest ?? undefined,
    stale: timeline?.stale ?? false,
    synctexUrl:
      row.objectKey && (timeline === null || timeline.synctexKey)
        ? `/api/synctex/${projectId}/${row.id}`
        : undefined,
    createdAt: row.createdAt.toISOString(),
  };
}
