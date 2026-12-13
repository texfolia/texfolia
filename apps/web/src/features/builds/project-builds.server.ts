import { DurableObject } from "cloudflare:workers";
import { eq, sql } from "drizzle-orm";
import * as v from "valibot";

import { createDb, type Db } from "#/db";
import { project } from "#/db/schema";
import { aiConfig, gatewayRequestCost } from "#/features/ai/gateway.server";
import { compilePlan } from "#/features/billing/entitlements";
import { reconcileAiUsage } from "#/features/billing/metering";
import type { ProductPlan } from "#/features/billing/plans";
import {
  type CompileSettlement,
  prepaidCompileAdmission,
  settleCompileUsage,
  withPrepaidCompile,
} from "#/features/billing/prepaid-compile.server";
import { prepaidPricing } from "#/features/billing/prepaid-pricing";
import { compileJobSchema, jobIdSchema } from "#/features/builds/build-schema";
import type { ProjectEventDelivery } from "#/features/collaboration/protocol";
import {
  type CompileEngine,
  defaultCompileEngine,
} from "#/features/compile/engines";
import { encodePdfFrame } from "#/features/compile/pdf-frame";
import { DutyAlarm } from "#/lib/duty-alarm";
import { sendEmail } from "#/lib/email/delivery";
import { lockProject } from "#/features/projects/access";
import {
  maxProjectFiles,
  projectFileLimitMessage,
} from "#/features/projects/path-policy";
import { savedProjectSettings } from "#/features/projects/project-config.server";
import { InvalidSourcePathError } from "#/lib/storage";
import { withBuckets } from "#/lib/storage/buckets";

import { liveUserHeader, type MetadataSourceUpdate } from "./client";
import {
  type CompileRequest,
  compileRequestDigest,
  type CompileResult,
} from "./compile-request";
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
import {
  reconcileProjectJob,
  reserveProjectJob,
} from "./job-persistence.server";
import {
  checkCompileAdmission,
  CompileUsageCore,
  type Plan,
  withCompileUsage,
} from "./limits";
import { LiveAccess } from "./live-access";
import { compileQueue, processQueueMessage } from "./queues";
import { readSourceTree, type SourceTree } from "./source-tree";
import { artifactStore } from "./storage";
import { type BuildSubmission, submitBuild } from "./submission";

const usageFor = (env: Env) => (userId: string) =>
  env.COMPILE_USAGE.getByName(userId);

/** One user's compile admission state and completed usage awaiting settlement. */
export class CompileUsage extends DurableObject<Env> {
  private usage: CompileUsageCore;
  private alarms: DutyAlarm<"billing">;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.alarms = new DutyAlarm(ctx.storage);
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

  async recordCompileSettlement({ id, units, cost }: CompileSettlement) {
    const sql = this.ctx.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS compile_settlement (id TEXT PRIMARY KEY, units TEXT NOT NULL, cost TEXT NOT NULL)",
    );
    sql.exec(
      "INSERT OR IGNORE INTO compile_settlement VALUES (?, ?, ?)",
      id,
      String(units),
      String(cost),
    );
    await this.alarms.planBy("billing", Date.now());
  }

  override async alarm() {
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    const rows = sql
      .exec<{ id: string; units: string; cost: string }>(
        "SELECT id, units, cost FROM compile_settlement",
      )
      .toArray();
    if (rows.length) {
      const db = createDb(this.env.HYPERDRIVE.connectionString);
      try {
        for (const { id, units, cost } of rows) {
          await settleCompileUsage(db, {
            id,
            units: BigInt(units),
            cost: BigInt(cost),
          });
          sql.exec("DELETE FROM compile_settlement WHERE id = ?", id);
        }
      } catch (error) {
        console.error("Compile settlement will retry", { error });
        await this.alarms.plan("billing", Date.now() + 60_000);
        return;
      } finally {
        await db.$client.end();
      }
    }
    this.alarms.done("billing", now);
    if (sql.exec("SELECT 1 FROM compile_settlement LIMIT 1").toArray().length)
      await this.alarms.planBy("billing", Date.now());
    else await this.alarms.setNext();
  }

  private plan: { value: ProductPlan; at: number } | null = null;
  private planGeneration = 0;

  /**
   * The user's plan. Billing and membership changes forget it; the expiry
   * covers a change whose hook failed.
   */
  async planFor(userId: string) {
    if (this.plan && Date.now() - this.plan.at < planCacheMs)
      return this.plan.value;
    const generation = this.planGeneration;
    const at = Date.now();
    const db = createDb(this.env.HYPERDRIVE.connectionString);
    try {
      const value = await compilePlan(db, userId);
      if (generation === this.planGeneration) this.plan = { value, at };
      return value;
    } finally {
      await db.$client.end();
    }
  }

  forgetPlan() {
    this.plan = null;
    this.planGeneration++;
  }
}

const planCacheMs = 5 * 60_000;
const prewarmCooldownMs = 5 * 60_000;
// A backstop for a tree change whose notification was lost.
const sourceTreeMs = 10 * 60_000;

// Attempts to hand events to the room before they are dropped. A tab that
// misses one catches up when it reconnects.
const publishAttempts = 3;

/**
 * One project's builds: admission, debounce, history, artifacts, and push.
 * Events reach the project's tabs through its collaboration room, which owns
 * their sockets.
 */
export class ProjectBuilds extends DurableObject<Env> {
  private core: ProjectCoordinatorCore | undefined;
  private alarms: DutyAlarm<"work">;
  // Who may read preview streams, and the streams each user is reading.
  private access: LiveAccess | undefined;
  private streams = new Map<string, Set<() => void>>();
  // Events waiting for the room, sent in order, in batches.
  private outbox: ProjectEventDelivery[] = [];
  private publishing = false;
  private cachedMetadataVersion: number | null = null;
  private compilerFetch: FetchCompiler | undefined;
  private lastWarmAt = 0;
  // The project's files as of the last build. Saves update it; other changes
  // to the tree drop it.
  private tree: SourceTree | null = null;
  private treeGeneration = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, withBuckets(env));
    this.alarms = new DutyAlarm(ctx.storage);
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

  private buildFrame(
    projectId: string,
    snapshot = this.coordinator(projectId).snapshot(),
    includeCurrentOutput = false,
  ) {
    return JSON.stringify({
      type: "build",
      snapshot: compactWireSnapshot(snapshot, { includeCurrentOutput }),
    });
  }

  // Hands events to the room in the order they were made. Events made while
  // a batch is on its way go in the next one.
  private publish(projectId: string, event: ProjectEventDelivery) {
    this.outbox.push(event);
    if (this.publishing) return;
    this.publishing = true;
    this.ctx.waitUntil(this.flush(projectId));
  }

  private async flush(projectId: string) {
    // Events made in the same turn, like a PDF and its snapshot, go together.
    await Promise.resolve();
    try {
      while (this.outbox.length) {
        const batch = this.outbox.splice(0);
        for (let attempt = 1; ; attempt++)
          try {
            // A stub that has thrown may stay broken, so each try gets one.
            await this.env.COLLABORATION.getByName(projectId).publishEvents(
              batch,
            );
            break;
          } catch (error) {
            if (attempt < publishAttempts) continue;
            console.error("Project events could not be published", {
              projectId,
              count: batch.length,
              error,
            });
            break;
          }
      }
    } finally {
      this.publishing = false;
    }
  }

  /** The version the next listening workspace tab would be sent. */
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

  /** What a tab is sent when it starts listening: the build and file versions. */
  openingEvents(projectId: string): ProjectEventDelivery[] {
    return [
      { frame: this.buildFrame(projectId) },
      { frame: this.metadataFrame() },
    ];
  }

  /**
   * Broadcasts a change to the project's files to connected workspace tabs.
   * `source` names a text file's new saved version; without one, anything
   * may have changed.
   */
  notifyMetadata(
    projectId: string,
    userIds?: readonly string[],
    source?: MetadataSourceUpdate,
  ) {
    // A tree being read now may predate the change, so it is not kept.
    this.treeGeneration++;
    if (!source || !this.tree?.apply(source)) this.tree = null;
    this.broadcastMetadata(
      projectId,
      userIds,
      source && {
        nodeId: source.nodeId,
        objectKey: source.objectKey,
        updatedAt: source.updatedAt,
      },
    );
  }

  private broadcastMetadata(
    projectId: string,
    userIds?: readonly string[],
    source?: MetadataSourceUpdate,
  ) {
    const version = this.bumpMetadataVersion();
    this.publish(projectId, {
      frame: this.metadataFrame(version, source),
      ...(userIds ? { userIds } : {}),
    });
  }

  /**
   * Tells the tabs of people whose access changed, or everyone's, to reload
   * the project and what they may do in it. The room calls this once it has
   * closed the sockets of people who lost access.
   */
  notifyAccessChanged(projectId: string, userIds?: readonly string[]) {
    this.broadcastMetadata(projectId, userIds);
  }

  /** Broadcasts a single-thread comment update to signed-in workspace tabs. */
  notifyComment(projectId: string, threadId: string) {
    this.publish(projectId, {
      frame: JSON.stringify({ type: "comment", threadId }),
      signedIn: true,
    });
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
    const pricing = prepaidPricing();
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
        this.publish(projectId, {
          frame: this.buildFrame(projectId, snapshot, detail.currentTerminal),
        }),
      pushPdf: (pdf) => this.publish(projectId, { frame: encodePdfFrame(pdf) }),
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
      schedule: (at) => this.alarms.plan("work", at),
      waitUntil: (task) => this.ctx.waitUntil(task),
      overflow: async (message, plan) => {
        await (
          compileQueue(plan) === "compile-pro"
            ? this.env.COMPILE_PRO
            : this.env.COMPILE_FREE
        ).send(message);
      },
      store,
      engine: pricing
        ? withPrepaidCompile(
            compile,
            (operation) => this.withDb(operation),
            pricing,
            projectId,
            (usage, userId) =>
              usageFor(this.env)(userId).recordCompileSettlement(usage),
          )
        : withCompileUsage(compile, usageFor(this.env), (task) =>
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
    const pricing = prepaidPricing();
    return submitBuild(core, submission, () =>
      checkCompileAdmission(
        submission,
        this.env.COMPILE_LIMIT,
        usageFor(this.env),
        !core.busy(),
        pricing
          ? (userId) =>
              this.withDb((db) =>
                prepaidCompileAdmission(
                  db,
                  pricing,
                  {
                    userId,
                    projectId,
                    jobId: submission.id,
                    plan: submission.plan,
                  },
                  true,
                ),
              )
          : undefined,
      ),
    );
  }

  private async withDb<T>(operation: (db: Db) => Promise<T>) {
    const db = createDb(this.env.HYPERDRIVE.connectionString);
    try {
      return await operation(db);
    } finally {
      await db.$client.end();
    }
  }

  /**
   * Builds the saved project. Callers check that the user may write to it.
   * The job's row, the user's plan and the file tree are read together, and
   * the tree usually comes from memory.
   */
  async compile(
    projectId: string,
    request: CompileRequest,
  ): Promise<CompileResult> {
    const started = performance.now();
    const receivedAt = new Date().toISOString();
    const { id } = request;
    if (!v.is(jobIdSchema, id))
      return { ok: false, status: 400, error: "Invalid compilation ID" };
    const digest = await compileRequestDigest(projectId, request);
    const plan = usageFor(this.env)(request.userId).planFor(request.userId);
    const tree = this.sourceTree(projectId, request);
    // Settled below, whichever way the reservation goes.
    plan.catch(() => {});
    tree.catch(() => {});
    const kind = await this.withDb((db) =>
      reserveProjectJob(db, {
        id,
        projectId,
        requestDigest: digest,
        receivedAt,
      }),
    );
    if (kind === "conflict")
      return { ok: false, status: 409, error: "Compilation ID already used" };
    // The reserving request owns submission, even while its answer is
    // uncertain. Callers reconcile through the job's status.
    if (kind === "retry") return { ok: true };
    const reject = async (status: number, error: string) => {
      await this.withDb((db) =>
        reconcileProjectJob(db, projectId, { id, status: "failed", error }),
      );
      return { ok: false as const, status, error };
    };
    let snapshot;
    let current;
    try {
      current = await tree;
      if (!current) return await reject(404, "Project not found");
      snapshot = await current.snapshot();
    } catch (error) {
      if (error instanceof InvalidSourcePathError)
        return reject(400, error.message);
      throw error;
    }
    if (snapshot.sources.length > maxProjectFiles)
      return reject(422, projectFileLimitMessage);
    const [resolvedPlan, engine] = await Promise.all([
      plan,
      this.engineFor(projectId, current, snapshot.configKey),
    ]);
    const clean = Boolean(request.clean);
    const result = await this.submit(projectId, {
      id,
      input: {
        engine,
        mainFile: request.mainFile,
        version: snapshot.version,
        sources: snapshot.sources,
      },
      digest,
      plan: resolvedPlan,
      userId: request.userId,
      builtBy: request.builtBy,
      clean,
      fast: Boolean(request.fast) && !clean,
      immediate: !request.auto,
      editor: request.editor,
    });
    console.info({
      telemetryVersion: 1,
      event: "compile_web_submission",
      jobId: id,
      plan: resolvedPlan,
      ...(result.ok ? {} : { outcome: "rejected" }),
      submissionMs: performance.now() - started,
    });
    if (result.ok) return { ok: true, revision: result.revision };
    await this.withDb((db) =>
      reconcileProjectJob(db, projectId, {
        id,
        status: "failed",
        error: result.error,
        log: result.log,
      }),
    );
    return result;
  }

  // The tree in memory when the request agrees with it, else Postgres's.
  private async sourceTree(
    projectId: string,
    request: Pick<CompileRequest, "saved" | "known" | "structure"> = {},
  ) {
    const cached =
      this.tree && Date.now() - this.tree.loadedAt < sourceTreeMs
        ? this.tree
        : null;
    if (
      cached &&
      (request.saved ?? []).every((source) => cached.apply(source)) &&
      // Files the tree lacks, such as deleted ones a room still holds, are
      // left to the structure check.
      (request.known ?? []).every(
        (source) => !cached.has(source.nodeId) || cached.apply(source),
      ) &&
      (!request.structure ||
        request.structure === (await cached.structureVersion()))
    )
      return cached;
    const generation = ++this.treeGeneration;
    this.tree = null;
    const loaded = await this.withDb((db) => readSourceTree(db, projectId));
    if (loaded && generation === this.treeGeneration) this.tree = loaded;
    return loaded;
  }

  // The engine the saved texfolia.toml chooses, read once per version of it.
  private async engineFor(
    projectId: string,
    tree: SourceTree,
    configKey: string | null,
  ): Promise<CompileEngine> {
    if (!configKey) return defaultCompileEngine;
    if (tree.engine?.configKey === configKey) return tree.engine.engine;
    const { engine, mainFile } = await savedProjectSettings(
      this.env.SOURCES,
      configKey,
    );
    tree.engine = { configKey, engine };
    // Opening the project reads this cache too.
    this.ctx.waitUntil(
      this.withDb((db) =>
        db
          .update(project)
          .set({
            engine,
            mainFile,
            engineConfigKey: configKey,
            // A cache fill is not activity: keep the dashboard order.
            updatedAt: sql`${project.updatedAt}`,
          })
          .where(eq(project.id, projectId)),
      ).catch((error: unknown) => {
        console.error("Failed to cache project engine", { projectId, error });
      }),
    );
    return engine;
  }

  /**
   * Single best-effort slot pre-warm on workspace open. Throttled per project
   * DO instance so refreshes or multiple tabs do not spam the compiler, and
   * never schedules timers or keepalives so Cloud Run scales back to zero.
   * The compiler downloads the sources listed in the tree, which the next
   * build reuses.
   */
  prewarm(projectId: string, engine?: CompileEngine, mainFile?: string) {
    const now = Date.now();
    if (now - this.lastWarmAt < prewarmCooldownMs) return;
    this.lastWarmAt = now;
    const stickyFetch = this.stickyCompiler(projectId);
    this.ctx.waitUntil(
      (async () => {
        const tree = await this.sourceTree(projectId);
        if (!tree) return;
        const { sources } = await tree.snapshot();
        if (sources.length > maxProjectFiles) return;
        await prewarmCompiler({
          projectId,
          engine,
          mainFile,
          sources,
          fetch: stickyFetch,
        });
      })().catch(() => {
        // Pre-warming is best-effort; compilation works without it.
      }),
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
    this.tree = null;
    this.treeGeneration++;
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
        : this.guard(response, projectId, viewer);
    } catch (error) {
      console.error("Project coordinator failed", { error });
      return Response.json(
        { error: "Compilation service failed" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  private accessFor(projectId: string) {
    return (this.access ??= new LiveAccess((userId) =>
      // One statement: a check that locks nothing needs no transaction.
      this.withDb(async (db) => {
        await lockProject({
          tx: db,
          projectId,
          userId,
          access: "read",
          lock: "none",
        });
      }),
    ));
  }

  /** Ends a preview's body when the user it is for loses access. */
  private guard(response: Response, projectId: string, userId: string) {
    if (!response.ok || !response.body) return response;
    const streams = this.streams.get(userId) ?? new Set();
    this.streams.set(userId, streams);
    const { body, stop } = this.accessFor(projectId).guard(
      response.body,
      userId,
      () => {
        streams.delete(stop);
        if (!streams.size) this.streams.delete(userId);
      },
    );
    streams.add(stop);
    return new Response(body, response);
  }

  /**
   * Revocation paths call this after committing the access change. Previews
   * being read check access before their next chunk, and those of people who
   * lost it end. The collaboration room closes their tabs' sockets.
   */
  async invalidateAccess(userIds?: string[]) {
    const { access } = this;
    if (!access) return;
    access.invalidate(userIds);
    const readers = [...this.streams.keys()].filter(
      (userId) => !userIds || userIds.includes(userId),
    );
    this.ctx.waitUntil(
      Promise.all(
        readers.map(async (userId) => {
          try {
            await access.verify(userId);
          } catch {
            for (const stop of this.streams.get(userId) ?? []) stop();
          }
        }),
      ),
    );
  }

  override async alarm() {
    const { alarms } = this;
    const now = Date.now();
    // A failure keeps the duty due, so the runtime's retry runs it again.
    if (alarms.idle() || alarms.due("work", now)) {
      await this.project()?.wake();
      alarms.done("work", now);
    }
    await alarms.setNext();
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
