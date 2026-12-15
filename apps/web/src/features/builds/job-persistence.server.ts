import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";

import type { Db } from "~/db";
import { projectJob } from "~/db/schema";
import type { CompileJob } from "~/features/builds/build-schema";
import {
  compileHistoryLimit,
  sessionHistoryLimit,
  timelineRetentionMs,
} from "~/features/compile/compile-history";
import type { PreviewTiming } from "~/features/compile/telemetry-schema";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function reserveProjectJob(
  tx: Db | Transaction,
  job: {
    id: string;
    projectId: string;
    requestDigest: string;
    receivedAt: string;
  },
) {
  const { receivedAt, ...identity } = job;
  const [reserved] = await tx
    .insert(projectJob)
    .values({
      ...identity,
      status: "queued",
      sizeBytes: 0n,
      timeline: { web: { receivedAt } },
    })
    .onConflictDoNothing({ target: projectJob.id })
    .returning({ id: projectJob.id });
  if (reserved) return "reserved";
  const existing = await tx.query.projectJob.findFirst({
    columns: { id: true },
    where: identity,
  });
  return existing ? "retry" : "conflict";
}

export function recordPreviewTiming(
  db: Db,
  projectId: string,
  id: string,
  timing: PreviewTiming,
) {
  return db
    .update(projectJob)
    .set({ timeline: mergeJobTiming({ client: timing }) })
    .where(
      and(
        eq(projectJob.id, id),
        eq(projectJob.projectId, projectId),
        isNotNull(projectJob.timeline),
        sql`${projectJob.timeline} -> 'client' is null`,
      ),
    );
}

function updateActiveJob(
  db: Db,
  projectId: string,
  id: string,
  values: PgUpdateSetSource<typeof projectJob>,
) {
  return db
    .update(projectJob)
    .set(values)
    .where(
      and(
        eq(projectJob.id, id),
        eq(projectJob.projectId, projectId),
        inArray(projectJob.status, ["queued", "running"]),
      ),
    );
}

// Adds top-level keys to the job timeline without replacing other parts.
function mergeJobTiming(value: Record<string, unknown>) {
  return sql`coalesce(${projectJob.timeline}, '{}'::jsonb) || ${JSON.stringify(value)}::jsonb`;
}

// Recent compiles keep a timeline so the Logs tab can show a whole editing
// session; older rows remain for accounting.
async function pruneTimelines(db: Db, projectId: string) {
  const latest = (limit: number) =>
    db
      .select({ id: projectJob.id })
      .from(projectJob)
      .where(eq(projectJob.projectId, projectId))
      .orderBy(desc(projectJob.createdAt))
      .limit(limit);
  await db
    .update(projectJob)
    .set({ timeline: null })
    .where(
      and(
        eq(projectJob.projectId, projectId),
        isNotNull(projectJob.timeline),
        notInArray(projectJob.id, latest(compileHistoryLimit)),
        or(
          lt(projectJob.createdAt, new Date(Date.now() - timelineRetentionMs)),
          notInArray(projectJob.id, latest(sessionHistoryLimit)),
        ),
      ),
    );
}

export type ReconcilableJob = Extract<
  CompileJob,
  { status: "succeeded" | "failed" }
>;

export async function reconcileProjectJob(
  db: Db,
  projectId: string,
  job:
    | ReconcilableJob
    | { id: string; status: "running" }
    | { id: string; status: "failed"; error: string; log?: string },
) {
  if (job.status === "running") {
    await db
      .update(projectJob)
      .set({ status: "running", startedAt: new Date() })
      .where(
        and(
          eq(projectJob.id, job.id),
          eq(projectJob.projectId, projectId),
          eq(projectJob.status, "queued"),
        ),
      );
    return;
  }
  const finishedAt = new Date();
  if (!("createdAt" in job)) {
    await updateActiveJob(db, projectId, job.id, {
      status: job.status,
      error: job.error,
      log: job.log,
      finishedAt,
    });
    return;
  }
  const startedAt = job.timing?.startedAt
    ? new Date(job.timing.startedAt)
    : undefined;
  const compileMs = job.timing?.compileMs;
  const durationMs =
    typeof compileMs === "number" &&
    Number.isFinite(compileMs) &&
    compileMs >= 0
      ? Math.round(compileMs)
      : startedAt
        ? Math.max(0, Math.round(finishedAt.getTime() - startedAt.getTime()))
        : undefined;
  const updated = await updateActiveJob(db, projectId, job.id, {
    status: job.status,
    log: job.log,
    diagnostics: job.diagnostics ?? null,
    omittedDiagnostics: job.omittedDiagnostics ?? null,
    finishedAt,
    startedAt,
    durationMs,
    timeline:
      job.timing &&
      mergeJobTiming({
        compiler: { ...job.timing, acceptedAt: job.createdAt },
      }),
    ...(job.status === "succeeded"
      ? {
          objectKey: job.objectKey ?? null,
          sizeBytes: job.objectKey ? BigInt(job.sizeBytes) : 0n,
        }
      : { error: job.error }),
  }).returning({ id: projectJob.id });
  let recorded = updated.length > 0;
  // Background convergence jobs are spawned by the coordinator without a prior
  // compile request's reservation, so insert their terminal row directly.
  if (!recorded && job.convergenceOf) {
    const inserted = await db
      .insert(projectJob)
      .values({
        id: job.id,
        projectId,
        status: job.status,
        log: job.log,
        diagnostics: job.diagnostics ?? null,
        omittedDiagnostics: job.omittedDiagnostics ?? null,
        createdAt: new Date(job.createdAt),
        startedAt,
        finishedAt,
        durationMs,
        timeline: job.timing
          ? { compiler: { ...job.timing, acceptedAt: job.createdAt } }
          : null,
        ...(job.status === "succeeded"
          ? {
              objectKey: job.objectKey ?? null,
              sizeBytes: job.objectKey ? BigInt(job.sizeBytes) : 0n,
            }
          : { error: job.error, sizeBytes: 0n }),
      })
      .onConflictDoNothing({ target: projectJob.id })
      .returning({ id: projectJob.id });
    recorded = inserted.length > 0;
  }
  if (recorded)
    await pruneTimelines(db, projectId).catch((error: unknown) => {
      console.error("Compile timeline pruning failed", { projectId, error });
    });
}
