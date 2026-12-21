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
  log: string;
  diagnostics: CompileDiagnostic[];
  error?: string;
  pdfUrl?: string;
  synctexUrl?: string;
  needsConvergence?: boolean;
  sourceRevision?: string;
}

/**
 * Shared compiler transport + idempotent organization credit reservation and
 * settlement used by Web, MCP, and the public `/api/v1/compile` endpoint.
 */
export async function executeBilledCompile(opts: {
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
  const [projRow] = await opts.db
    .select({ organizationId: project.organizationId })
    .from(project)
    .where(eq(project.id, opts.projectId))
    .limit(1);
  if (!projRow) {
    throw new Error("Project not found");
  }

  const paths = await listProjectNodes(opts.db, opts.projectId);
  const resolvedConfig = await loadProjectConfig(
    opts.db,
    opts.sources,
    opts.projectId,
    paths,
  );
  const chosen = pickMainFile(paths, opts.mainFile ?? resolvedConfig.mainFile);
  const mainFile = chosen?.path ?? opts.mainFile ?? resolvedConfig.mainFile;
  const engine: CompileEngine = opts.engine ?? resolvedConfig.engine;

  const sourceList = paths
    .filter((n) => n.kind !== "folder")
    .map((n) => ({
      path: n.path,
      key: n.objectKey ?? "",
      size: n.sizeBytes,
    }));

  const sourceRevision = await sha256Hex(
    JSON.stringify([engine, mainFile, sourceList]),
  );
  if (
    opts.expectedSourceRevision &&
    opts.expectedSourceRevision !== sourceRevision
  ) {
    throw new Error(
      "Saved sources changed during the preview. Compile again for the latest PDF.",
    );
  }

  const [job] = await opts.db
    .insert(projectJob)
    .values({
      projectId: opts.projectId,
      status: "running",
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
  let synctexBytes = parsed.synctexBytes;
  if (!synctexBytes && Array.isArray(parsed.files)) {
    const synctexEntry = parsed.files.find(
      (f) =>
        f.key &&
        (f.path?.endsWith(".synctex.gz") || f.path?.endsWith(".synctex")),
    );
    if (synctexEntry?.key) {
      const obj = await opts.artifacts.get(synctexEntry.key);
      if (obj) synctexBytes = new Uint8Array(await obj.arrayBuffer());
    }
  }

  let objectKey: string | null = null;
  let sizeBytes = 0n;
  if (parsed.succeeded && parsed.pdfBytes) {
    objectKey = `projects/${opts.projectId}/builds/${job.id}/main.pdf`;
    sizeBytes = BigInt(parsed.pdfBytes.byteLength);
    await opts.artifacts.put(objectKey, parsed.pdfBytes, {
      contentType: "application/pdf",
    });
  }

  if (synctexBytes && synctexBytes.byteLength > 0) {
    await opts.artifacts.put(
      syncTexObjectKey(opts.projectId, job.id),
      synctexBytes,
      { contentType: "application/octet-stream" },
    );
  }

  const durationMs = parsed.compileMs > 0 ? parsed.compileMs : exec.wallMs;
  await opts.db
    .update(projectJob)
    .set({
      status: parsed.succeeded ? "succeeded" : "failed",
      objectKey,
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
    log: parsed.log,
    diagnostics: parsed.diagnostics,
    error: parsed.error,
    needsConvergence: parsed.needsConvergence,
    sourceRevision,
    pdfUrl: parsed.succeeded
      ? `/api/pdf/${opts.projectId}/${job.id}`
      : undefined,
    synctexUrl: synctexBytes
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
    .select({ objectKey: projectJob.objectKey, status: projectJob.status })
    .from(projectJob)
    .where(and(eq(projectJob.projectId, projectId), eq(projectJob.id, jobId)))
    .limit(1);
  if (!job || job.status !== "succeeded") return null;
  const key =
    kind === "pdf" ? job.objectKey : syncTexObjectKey(projectId, jobId);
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
    synctexUrl: row.objectKey
      ? `/api/synctex/${projectId}/${row.id}`
      : undefined,
    createdAt: row.createdAt.toISOString(),
  };
}
