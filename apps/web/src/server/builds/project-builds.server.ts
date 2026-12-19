import { DurableObject } from "cloudflare:workers";
import * as v from "valibot";

import { artifactStore } from "~/data/build-storage";
import { compilePlan } from "~/data/entitlements";
import {
  reconcileProjectJob,
  reserveProjectJob,
} from "~/data/job-persistence.server";
import { reconcileAiUsage } from "~/data/metering";
import {
  type CompileSettlement,
  prepaidCompileAdmission,
  settleCompileUsage,
} from "~/data/prepaid-compile.server";
import { lockProject } from "~/data/project-access";
import { savedProjectSettings } from "~/data/project-config.server";
import { ProjectBuildStore } from "~/data/project-store.server";
import { readSourceTree, cacheProjectSettings } from "~/data/source-tree";
import { CompileUsageStore } from "~/data/usage-store.server";
import { createDb, type Db } from "~/db";
import type { ProductPlan } from "~/lib/billing/plans";
import { compileJobSchema, jobIdSchema } from "~/lib/builds/build-schema";
import type { ProjectEventDelivery } from "~/lib/collaboration/protocol";
import {
  type CompileEngine,
  defaultCompileEngine,
} from "~/lib/compile/engines";
import { encodePdfFrame } from "~/lib/compile/pdf-frame";
import { DutyAlarm } from "~/lib/duty-alarm";
import { sendEmail } from "~/lib/email/delivery";
import {
  maxProjectFiles,
  projectFileLimitMessage,
} from "~/lib/projects/path-policy";
import { InvalidSourcePathError } from "~/lib/source-files";
import { env as serverEnv } from "~/server-env";
import { aiConfig, gatewayRequestCost } from "~/server/agent/gateway.server";
import { withPrepaidCompile } from "~/server/billing/prepaid-compile.server";
import { withBuckets } from "~/server/storage/buckets";

import {
  liveUserHeader,
  type MetadataSourceUpdate,
} from "../../lib/builds/client";
import {
  type CompileRequest,
  compileRequestDigest,
  type CompileResult,
} from "../../lib/builds/compile-request";
import {
  checkCompileAdmission,
  CompileUsageCore,
  type Plan,
} from "../../lib/builds/limits";
import { LiveAccess } from "../../lib/builds/live-access";
import type { SourceTree } from "../../lib/builds/source-tree";
import {
  createCompilerEngine,
  createStickyCompilerFetch,
  type FetchCompiler,
  prewarmCompiler,
} from "./compiler";
import {
  compactWireSnapshot,
  type editorVersionSchema,
  ProjectCoordinatorCore,
} from "./coordinator";
import { compileQueue, processQueueMessage } from "./queues";
import { type BuildSubmission, submitBuild } from "./submission";

const usageFor = (env: Env) => (userId: string) =>
  env.COMPILE_USAGE.getByName(userId);

/** One user's compile admission state and completed usage awaiting settlement. */
export class CompileUsage extends DurableObject<Env> {
  private readonly store: CompileUsageStore;
  private usage: CompileUsageCore;
  private alarms: DutyAlarm<"billing">;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.alarms = new DutyAlarm(ctx.storage);
    this.store = new CompileUsageStore(ctx.storage.sql);
    this.usage = new CompileUsageCore(this.store);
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

  async recordCompileSettlement(settlement: CompileSettlement) {
    this.store.recordSettlement(settlement);
    await this.alarms.planBy("billing", Date.now());
  }

  override async alarm() {
    const now = Date.now();
    const rows = this.store.pendingSettlements();
    if (rows.length) {
      const db = createDb(this.env.HYPERDRIVE.connectionString);
      try {
        for (const { id, units, cost } of rows) {
          await settleCompileUsage(db, {
            id,
            units: BigInt(units),
            cost: BigInt(cost),
          });
          this.store.removeSettlement(id);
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
    if (this.store.hasPendingSettlements())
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
  private readonly store: ProjectBuildStore;
  private compilerFetch: FetchCompiler | undefined;
  private lastWarmAt = 0;
  // The project's files as of the last build. Saves update it; other changes
  // to the tree drop it.
  private tree: SourceTree | null = null;
  private treeGeneration = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, withBuckets(env));
    this.alarms = new DutyAlarm(ctx.storage);
    this.store = new ProjectBuildStore(ctx.storage);
  }

  private metadataFrame(
    version = this.store.metadataVersion(),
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
    return this.store.metadataVersion();
  }

  /** Metadata event version and latest build snapshot for opening a workspace. */
  openState(projectId: string) {
    return {
      eventsVersion: this.store.metadataVersion(),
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
    const version = this.store.bumpMetadataVersion();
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

  private stickyCompiler(projectId: string): FetchCompiler {
    if (!this.compilerFetch) {
      this.compilerFetch = createStickyCompilerFetch({
        projectId,
        cookies: this.store.cookies(),
      });
    }
    return this.compilerFetch;
  }

  private coordinator(projectId: string) {
    if (this.core) return this.core;
    const state = this.store.coordinatorState(projectId);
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
      ...state,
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
      engine: withPrepaidCompile(
        compile,
        (operation) => this.withDb(operation),
        projectId,
        (usage, userId) =>
          usageFor(this.env)(userId).recordCompileSettlement(usage),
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
        (userId) =>
          this.withDb((db) =>
            prepaidCompileAdmission(
              db,
              {
                userId,
                projectId,
                jobId: submission.id,
                plan: submission.plan,
              },
              true,
            ),
          ),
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
        cacheProjectSettings(db, projectId, configKey, engine, mainFile),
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
    const projectId = this.store.projectId();
    return projectId === null ? null : this.coordinator(projectId);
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
            if (!serverEnv.CLOUDFLARE_AI_API_TOKEN) return;
            const db = createDb(env.HYPERDRIVE.connectionString);
            try {
              const config = aiConfig();
              const { retryAfterSeconds } = await reconcileAiUsage({
                db,
                requestCost: gatewayRequestCost(config),
                turnId: runId,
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
