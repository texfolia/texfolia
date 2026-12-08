import {
  type CompileEngine,
  compileJobSchema,
  jobIdSchema,
} from "@texfolia/contracts";
import { createDb } from "@texfolia/db";
import { DurableObject } from "cloudflare:workers";
import * as v from "valibot";

import { aiConfig, gatewayRequestCost } from "#/lib/ai/gateway.server";
import { reconcileAiUsage } from "#/lib/billing/metering";
import { encodePdfFrame } from "#/lib/compile/pdf-frame";
import { sendEmail } from "#/lib/email/delivery";
import { lockProject, shareLinkIdOf } from "#/lib/projects/access";
import { withBuckets } from "#/lib/storage/buckets";

import { liveUserHeader, type MetadataSourceUpdate } from "./client";
import {
  createCompilerEngine,
  createStickyCompilerFetch,
  type FetchCompiler,
  prewarmCompiler,
} from "./compiler";
import {
  compactWireSnapshot,
  type editorVersionSchema,
  parseCoordinatorBuild,
  ProjectCoordinatorCore,
} from "./coordinator";
import { reconcileProjectJob } from "./job-persistence.server";
import {
  checkCompileAdmission,
  CompileUsageCore,
  type Plan,
  withCompileUsage,
} from "./limits";
import { LiveProject } from "./live-object.server";
import { compileQueue, processQueueMessage } from "./queues";
import { artifactStore } from "./storage";
import { type BuildSubmission, submitBuild } from "./submission";

const usageFor = (env: Env) => (userId: string) =>
  env.COMPILE_USAGE.getByName(userId);

/** One user's rolling compile allowance. */
export class CompileUsage extends DurableObject<Env> {
  private usage: CompileUsageCore;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL)",
    );
    this.usage = new CompileUsageCore({
      read: () =>
        [
          ...ctx.storage.sql.exec<{ value: string }>(
            "SELECT value FROM usage WHERE id = 1",
          ),
        ][0]?.value ?? null,
      write: (value) => {
        ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO usage VALUES (1, ?)",
          value,
        );
      },
    });
  }

  async check(plan: Plan) {
    return this.usage.check(plan);
  }
  /** Checks the allowance and reserves a build's time in one call. */
  async start(plan: Plan) {
    return this.usage.start(plan);
  }
  async finish(id: string, compileMs: number) {
    this.usage.finish(id, compileMs);
  }
}

const prewarmCooldownMs = 5 * 60_000;

/** One project's builds: admission, debounce, history, artifacts, and push. */
export class ProjectBuilds extends LiveProject {
  private core: ProjectCoordinatorCore | undefined;
  private cachedMetadataVersion: number | null = null;
  private compilerFetch: FetchCompiler | undefined;
  private lastWarmAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, withBuckets(env));
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS identity (projectId TEXT PRIMARY KEY)",
    );
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS state_chunks (part INTEGER PRIMARY KEY, value TEXT NOT NULL)",
    );
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS recent_jobs (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, data TEXT NOT NULL)",
    );
    ctx.storage.sql.exec(
      "CREATE INDEX IF NOT EXISTS recent_jobs_by_seq ON recent_jobs (seq)",
    );
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS metadata (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)",
    );
    // Cloud Run's session-affinity cookie, so a build after hibernation still
    // reaches the instance that holds the project warm.
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS compiler_cookies (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL)",
    );
  }

  private metadataVersion(): number {
    if (this.cachedMetadataVersion !== null) return this.cachedMetadataVersion;
    const version =
      this.ctx.storage.sql
        .exec<{ version: number }>("SELECT version FROM metadata WHERE id = 1")
        .toArray()[0]?.version ?? 0;
    this.cachedMetadataVersion = version;
    return version;
  }

  private bumpMetadataVersion(): number {
    const next = this.metadataVersion() + 1;
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO metadata (id, version) VALUES (1, ?)",
      next,
    );
    this.cachedMetadataVersion = next;
    return next;
  }

  private metadataFrame(
    version = this.metadataVersion(),
    source?: MetadataSourceUpdate,
  ): string {
    return JSON.stringify(
      source
        ? { type: "metadata", version, source }
        : { type: "metadata", version },
    );
  }

  /** The version the next connecting workspace tab would be sent. */
  metadataEventsVersion(): number {
    return this.metadataVersion();
  }

  /** Metadata event version and latest build snapshot for opening a workspace. */
  openState(projectId: string) {
    return {
      eventsVersion: this.metadataVersion(),
      build: compactWireSnapshot(this.coordinator(projectId).snapshot(), {
        includeCurrentOutput: false,
      }),
    };
  }

  /** Broadcasts a metadata invalidation event to connected workspace tabs. */
  notifyMetadata(
    projectId: string,
    userIds?: readonly string[],
    source?: MetadataSourceUpdate,
  ) {
    const version = this.bumpMetadataVersion();
    this.broadcastFrame(
      projectId,
      this.metadataFrame(version, source),
      userIds,
    );
  }

  /** Broadcasts a single-thread comment update to signed-in workspace tabs. */
  notifyComment(projectId: string, threadId: string) {
    const frame = JSON.stringify({ type: "comment", threadId });
    this.broadcastFrame(projectId, frame, undefined, (userId) =>
      userId === null ? false : shareLinkIdOf(userId) === null,
    );
  }

  private stickyCompiler(projectId: string): FetchCompiler {
    if (!this.compilerFetch) {
      const { sql } = this.ctx.storage;
      this.compilerFetch = createStickyCompilerFetch({
        projectId,
        cookies: {
          load: () =>
            sql
              .exec<{ value: string }>(
                "SELECT value FROM compiler_cookies WHERE id = 1",
              )
              .toArray()[0]?.value ?? null,
          save: (value) => {
            sql.exec(
              "INSERT OR REPLACE INTO compiler_cookies (id, value) VALUES (1, ?)",
              value,
            );
          },
        },
      });
    }
    return this.compilerFetch;
  }

  private coordinator(projectId: string) {
    if (this.core) return this.core;
    const { sql } = this.ctx.storage;
    const rows = sql
      .exec<{ part: number; value: string }>(
        "SELECT part, value FROM state_chunks ORDER BY part",
      )
      .toArray();
    const savedChunks = new Map<number, string>(
      rows.map((row) => [row.part, row.value]),
    );
    let lastSaved = rows.map((row) => row.value).join("");
    let identitySaved = rows.length > 0;
    let recentJobSeq =
      sql
        .exec<{ maxSeq: number }>(
          "SELECT coalesce(max(seq), 0) AS maxSeq FROM recent_jobs",
        )
        .toArray()[0]?.maxSeq ?? 0;
    const store = artifactStore(this.env.BUILD_ARTIFACTS);
    const stickyFetch = this.stickyCompiler(projectId);
    const compile = createCompilerEngine({
      projectId,
      fetch: (path, init) => {
        this.lastWarmAt = Date.now();
        return stickyFetch(path, init);
      },
    });
    this.core = new ProjectCoordinatorCore({
      projectId,
      saved: lastSaved || null,
      recentJobs: {
        get: (id) => {
          const row = sql
            .exec<{ data: string }>(
              "SELECT data FROM recent_jobs WHERE id = ?",
              id,
            )
            .toArray()[0];
          return row ? parseCoordinatorBuild(row.data) : null;
        },
        put: (job, maxCount) => {
          const seq = ++recentJobSeq;
          this.ctx.storage.transactionSync(() => {
            sql.exec(
              "INSERT OR REPLACE INTO recent_jobs (id, seq, data) VALUES (?, ?, ?)",
              job.id,
              seq,
              JSON.stringify(job),
            );
            sql.exec(
              "DELETE FROM recent_jobs WHERE id NOT IN (SELECT id FROM recent_jobs ORDER BY seq DESC LIMIT ?)",
              maxCount,
            );
          });
        },
        clear: () => {
          sql.exec("DELETE FROM recent_jobs");
        },
      },
      save: (value) => {
        if (value === lastSaved) return;
        const nextChunks = new Map<number, string>();
        for (let offset = 0; offset < value.length;) {
          let end = Math.min(offset + 64_000, value.length);
          const last = value.charCodeAt(end - 1);
          if (last >= 0xd800 && last <= 0xdbff) end--;
          nextChunks.set(offset, value.slice(offset, end));
          offset = end;
        }
        // Chunk snapshots below SQLite's per-row limit, writing only changed chunks.
        this.ctx.storage.transactionSync(() => {
          for (const part of savedChunks.keys()) {
            if (!nextChunks.has(part))
              sql.exec("DELETE FROM state_chunks WHERE part = ?", part);
          }
          for (const [part, chunk] of nextChunks) {
            if (savedChunks.get(part) !== chunk)
              sql.exec(
                "INSERT OR REPLACE INTO state_chunks VALUES (?, ?)",
                part,
                chunk,
              );
          }
          if (!identitySaved) {
            sql.exec("INSERT OR IGNORE INTO identity VALUES (?)", projectId);
            identitySaved = true;
          }
        });
        savedChunks.clear();
        for (const [part, chunk] of nextChunks) savedChunks.set(part, chunk);
        lastSaved = value;
      },
      publish: (snapshot, detail) =>
        this.publish(
          projectId,
          JSON.stringify(
            compactWireSnapshot(snapshot, {
              includeCurrentOutput: detail.currentTerminal,
            }),
          ),
        ),
      pushPdf: (pdf) => this.broadcastFrame(projectId, encodePdfFrame(pdf)),
      reconcileJob: async (job) => {
        const connectionString = this.env.HYPERDRIVE?.connectionString;
        if (!connectionString) return;
        const db = createDb(connectionString);
        try {
          await reconcileProjectJob(db, projectId, job);
        } finally {
          await db.$client.end();
        }
      },
      schedule: (at) => this.plan("work", at),
      waitUntil: (task) => this.ctx.waitUntil(task),
      overflow: async (message, plan) => {
        await (
          compileQueue(plan) === "compile-pro"
            ? this.env.COMPILE_PRO
            : this.env.COMPILE_FREE
        ).send(message);
      },
      store,
      engine: withCompileUsage(compile, usageFor(this.env), (task) =>
        this.ctx.waitUntil(task),
      ),
      releaseReservation: ({ userId, id }) => {
        this.ctx.waitUntil(
          usageFor(this.env)(userId)
            .finish(id, 0)
            .catch((error: unknown) => {
              console.error("Compile reservation release failed", {
                userId,
                reservationId: id,
                error,
              });
            }),
        );
      },
    });
    return this.core;
  }

  submit(projectId: string, submission: BuildSubmission) {
    this.lastWarmAt = Date.now();
    const core = this.coordinator(projectId);
    return submitBuild(core, submission, () =>
      checkCompileAdmission(
        submission,
        this.env.COMPILE_LIMIT,
        usageFor(this.env),
        !core.busy(),
      ),
    );
  }

  /**
   * Single best-effort slot pre-warm on workspace open. Throttled per project
   * DO instance so refreshes or multiple tabs do not spam the compiler, and
   * never schedules timers or keepalives so Cloud Run scales back to zero.
   */
  prewarm(projectId: string, engine?: CompileEngine, mainFile?: string) {
    const now = Date.now();
    if (now - this.lastWarmAt < prewarmCooldownMs) return;
    this.lastWarmAt = now;
    const stickyFetch = this.stickyCompiler(projectId);
    this.ctx.waitUntil(
      prewarmCompiler({ projectId, engine, mainFile, fetch: stickyFetch }),
    );
  }

  snapshot(projectId: string) {
    return this.coordinator(projectId).snapshot();
  }

  async changed(
    projectId: string,
    editor?: v.InferOutput<typeof editorVersionSchema>,
  ) {
    await this.coordinator(projectId).changed(editor);
    return this.snapshot(projectId);
  }

  clear(projectId: string) {
    return this.coordinator(projectId).clear();
  }

  async get(projectId: string, id: string) {
    const job = await this.coordinator(projectId).get(id);
    return job && v.parse(compileJobSchema, job);
  }

  file(projectId: string, path: string) {
    return this.coordinator(projectId).file(path);
  }

  artifact(projectId: string, id: string) {
    return this.coordinator(projectId).artifact(id);
  }

  override async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    const project = v.safeParse(jobIdSchema, path.split("/")[2]);
    if (!project.success)
      return Response.json({ error: "Invalid project ID" }, { status: 400 });
    const projectId = project.output;
    if (path === `/projects/${projectId}/events`)
      return this.openSocket(request, projectId);

    // Fetch carries cancellation while a preview waits for its first byte.
    const id = v.safeParse(jobIdSchema, path.split("/")[4]);
    if (
      request.method !== "GET" ||
      !id.success ||
      path !== `/projects/${projectId}/jobs/${id.output}/pdf`
    )
      return Response.json({ error: "Job not found" }, { status: 404 });
    try {
      const response = await this.coordinator(projectId).preview(
        id.output,
        request.signal,
      );
      if (!response.ok) response.headers.set("Cache-Control", "no-store");
      const viewer = request.headers.get(liveUserHeader);
      return viewer === null
        ? response
        : await this.guard(response, projectId, viewer);
    } catch (error) {
      console.error("Project coordinator failed", { error });
      return Response.json(
        { error: "Compilation service failed" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  protected override liveFrame(projectId: string) {
    return JSON.stringify(
      compactWireSnapshot(this.coordinator(projectId).snapshot(), {
        includeCurrentOutput: false,
      }),
    );
  }

  protected override extraLiveFrames() {
    return [this.metadataFrame()];
  }

  protected override onAccessVerified(projectId: string, userIds?: string[]) {
    this.notifyMetadata(projectId, userIds);
  }

  protected override async checkLiveAccess(projectId: string, userId: string) {
    const db = createDb(this.env.HYPERDRIVE.connectionString);
    try {
      // One statement: a check that locks nothing needs no transaction. The
      // events route leaves this as the only access check on connect.
      await lockProject({
        tx: db,
        projectId,
        userId,
        access: "read",
        lock: "none",
      });
    } finally {
      await db.$client.end();
    }
  }

  protected override async work() {
    await this.project()?.wake();
  }

  // Null until the project's state is first saved, so there is nothing to do.
  private project() {
    const [identity] = this.ctx.storage.sql
      .exec<{ projectId: string }>("SELECT projectId FROM identity LIMIT 1")
      .toArray();
    return identity ? this.coordinator(identity.projectId) : null;
  }

  async consume(revision: number) {
    return (await this.project()?.consume(revision)) ?? true;
  }

  async fail(revision: number) {
    await this.project()?.fail(revision);
  }
}

/** Consumes the compile overflow, dead-letter, and background queues. */
export async function handleBuildQueue(batch: MessageBatch, env: Env) {
  for (const message of batch.messages) {
    try {
      if (
        await processQueueMessage({
          queue: batch.queue,
          body: message.body,
          attempts: message.attempts,
          coordinator: (projectId) => env.BUILDS.getByName(projectId),
          deliverEmail: (email) => sendEmail(env, email),
          reconcileAiUsage: async (runId) => {
            if (!process.env.CLOUDFLARE_AI_API_TOKEN) return;
            const db = createDb(env.HYPERDRIVE.connectionString);
            try {
              const config = aiConfig();
              const { retryAfterSeconds } = await reconcileAiUsage({
                db,
                config,
                requestCost: gatewayRequestCost(config),
                runId,
              });
              if (retryAfterSeconds !== null)
                await env.BACKGROUND.send(
                  {
                    kind: "reconcile-ai-usage",
                    ...(runId ? { runId } : {}),
                  },
                  { delaySeconds: retryAfterSeconds + 5 },
                );
            } finally {
              await db.$client.end();
            }
          },
        })
      )
        message.ack();
      else message.retry({ delaySeconds: 5 });
    } catch (error) {
      console.error("Compile queue processing failed", {
        queue: batch.queue,
        messageId: message.id,
        attempts: message.attempts,
        error,
      });
      message.retry({ delaySeconds: 5 });
    }
  }
}
