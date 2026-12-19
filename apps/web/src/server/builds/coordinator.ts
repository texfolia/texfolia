import * as v from "valibot";

import type { ReconcilableJob } from "~/data/job-persistence.server";
import {
  type ArtifactManifest,
  type BuildSnapshot,
  buildSnapshotSchema,
  failedJobSchema,
  jobIdSchema,
  queuedJobSchema,
  runningJobSchema,
  succeededJobSchema,
} from "~/lib/builds/build-schema";
import { maxPushedPdfBytes, type PushedPdf } from "~/lib/compile/pdf-frame";
import {
  engineSchema,
  planSchema,
  unknownEngineTiming,
} from "~/lib/compile/telemetry-schema";

import { logPath, pdfPath } from "../../lib/builds/artifacts";
import {
  buildDigest,
  type BuildInput,
  buildInputSchema,
} from "../../lib/builds/build-input";
import { compilePolicy, compileUserSchema } from "../../lib/builds/limits";
import type { LivePdf } from "../../lib/builds/live-pdf";
import {
  type Engine,
  EngineError,
  HttpError,
  type ObjectStore,
} from "../../lib/builds/types";
import { emitCompileEvent } from "./compiler";
import { type CompileMessage, deadLetterError } from "./queues";

// The coordinator stores these fields on each job beyond the shared contract.
const stored = {
  digest: v.string(),
  plan: planSchema,
  userId: v.optional(compileUserSchema),
  builtBy: v.optional(v.string(), "Unknown"),
  clean: v.optional(v.boolean(), false),
  fast: v.optional(v.boolean(), false),
  submissionDigest: v.optional(v.string()),
  // When the sources were asked for, which TeX writes as the PDF's date. A
  // convergence build keeps its preview's, so equal output has equal bytes.
  sourceDate: v.optional(v.string()),
};
const buildSchema = v.variant("status", [
  v.object({ ...queuedJobSchema.entries, ...stored }),
  v.object({ ...runningJobSchema.entries, ...stored }),
  v.object({ ...succeededJobSchema.entries, ...stored }),
  v.object({ ...failedJobSchema.entries, ...stored }),
]);
const coordinatorSnapshotSchema = v.object({
  ...buildSnapshotSchema.entries,
  current: v.nullable(buildSchema),
  latestBuild: v.nullable(buildSchema),
});
export type CoordinatorSnapshot = v.InferOutput<
  typeof coordinatorSnapshotSchema
>;
type Build = v.InferOutput<typeof buildSchema>;
export type CoordinatorBuild = Build;
export type RecentJobStore = {
  get: (id: string) => CoordinatorBuild | null;
  put: (job: CoordinatorBuild, maxCount: number) => void;
  clear: () => void;
};

export function parseCoordinatorBuild(raw: string): CoordinatorBuild {
  return v.parse(buildSchema, JSON.parse(raw));
}

function compactBuildState(
  build: Build | null,
  includeOutput: boolean,
): BuildSnapshot["current"] {
  if (!build) return null;
  return {
    id: build.id,
    revision: build.revision,
    status: build.status,
    ...(build.passMode !== undefined ? { passMode: build.passMode } : {}),
    ...(build.needsConvergence !== undefined
      ? { needsConvergence: build.needsConvergence }
      : {}),
    ...(build.convergenceOf !== undefined
      ? { convergenceOf: build.convergenceOf }
      : {}),
    ...(build.status === "failed" ? { error: build.error } : {}),
    ...(includeOutput
      ? {
          log: build.log,
          ...(build.diagnostics !== undefined
            ? { diagnostics: build.diagnostics }
            : {}),
          ...(build.omittedDiagnostics !== undefined
            ? { omittedDiagnostics: build.omittedDiagnostics }
            : {}),
        }
      : {}),
  };
}

/**
 * Produces a compact WebSocket frame without internal fields or repeated logs.
 * Only terminal `current` transitions include `log` and `diagnostics`.
 */
export function compactWireSnapshot(
  snapshot: Pick<
    CoordinatorSnapshot,
    "revision" | "current" | "latestBuild" | "artifacts" | "stale"
  >,
  options: { includeCurrentOutput?: boolean } = {},
): BuildSnapshot {
  return {
    revision: snapshot.revision,
    current: compactBuildState(
      snapshot.current,
      Boolean(options.includeCurrentOutput),
    ),
    latestBuild: compactBuildState(snapshot.latestBuild, false),
    stale: snapshot.stale,
    artifacts: snapshot.artifacts,
  };
}
export const editorVersionSchema = v.object({
  editorId: jobIdSchema,
  sequence: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(0),
    v.maxValue(Number.MAX_SAFE_INTEGER),
  ),
});
const pendingReservationSchema = v.object({
  id: v.string(),
  timeoutMs: v.number(),
  userId: compileUserSchema,
});
export type PendingReservation = v.InferOutput<typeof pendingReservationSchema>;
const savedSchema = v.object({
  ...coordinatorSnapshotSchema.entries,
  lastActivity: v.optional(v.number(), Date.now),
  cacheValid: v.optional(v.boolean(), true),
  editors: v.optional(
    v.record(jobIdSchema, v.pipe(v.number(), v.integer(), v.minValue(0))),
    {},
  ),
  maintenanceAt: v.optional(v.nullable(v.number()), null),
  // Recent replaced or superseded jobs so direct /jobs/:id lookups work without R2 result files.
  recentJobs: v.optional(v.array(buildSchema), []),
  pending: v.nullable(
    v.object({
      project: buildInputSchema,
      due: v.number(),
      attempt: v.number(),
      delivery: v.optional(v.picklist(["direct", "queued", "sent"]), "direct"),
      // Compile time admission reserved, until the first attempt takes it.
      reservation: v.optional(pendingReservationSchema),
    }),
  ),
});

const retentionMs = 30 * 24 * 60 * 60_000;
// A build that is due now starts on the request that made it due. The alarm
// starts it after this long only if that never happened.
const directStartGraceMs = 5_000;
const watchdogFor = (due: number) => {
  const now = Date.now();
  return due > now ? due : now + directStartGraceMs;
};
// Tabs whose last sequence is remembered. Older ones have long stopped sending.
const maxEditors = 64;
const maxRecentJobs = 16;
// The log a build keeps in the coordinator's state and in every snapshot. The
// job's record has the log up to 512 KiB, and the build's saved log has all of
// it; these copies are for the snapshot's readers and a job record that failed
// to save.
const keptLogLength = 64 * 1024;

function keepLog(log: string) {
  return log.length <= keptLogLength
    ? log
    : `${log.slice(0, keptLogLength / 2)}\n…\n${log.slice(-keptLogLength / 2)}`;
}

// Builds that aren't the current or latest one keep no diagnostics: the job
// record has them.
function withoutDiagnostics<T extends { diagnostics?: unknown }>(build: T): T {
  const {
    diagnostics: _,
    omittedDiagnostics: __,
    ...rest
  } = build as T & {
    omittedDiagnostics?: unknown;
  };
  return rest as T;
}

// Omitted diagnostics are counted only when there are some.
function omittedOf(counts: Record<string, number> | undefined) {
  return counts && Object.keys(counts).length ? counts : undefined;
}
type RunContext = {
  attempt: number;
  delivery: "direct" | "overflow";
  debounceMs: number;
  reservation?: PendingReservation;
};

const cacheAuxExtensions =
  "(?:aux|bbl|bcf|toc|lof|lot|out|nav|snm|vrb|idx|ind|ilg|glo|gls|glg|acn|acr|alg|loa|tdo|run\\.xml|fls|fdb_latexmk|brf|mtc\\d*|ptc\\d*|stc\\d*|xdy|thm|lol)";
const cacheAuxPathPattern = new RegExp(`\\.${cacheAuxExtensions}$`, "i");
const cacheAuxFileLineErrorPattern = new RegExp(
  `(?:^|[\\r\\n])[^\\r\\n:()]*\\.${cacheAuxExtensions}:\\d+:`,
  "im",
);
// TeX opens `(.../main.aux` and hits an error before closing `)`.
const cacheAuxUnclosedErrorPattern = new RegExp(
  `\\([^()\\r\\n]*\\.${cacheAuxExtensions}\\b[^()]*[\\r\\n]+(?:! |Runaway argument\\?|File ended while scanning)`,
  "i",
);
const cacheCorruptionMessagePatterns = [
  /Package biblatex Error:.*(?:Incompatible|version|bcf|bbl)/i,
  /Data file ['"`][^'"`\r\n]*\.bcf['"`] cannot be read/i,
  /ERROR - .*\.bcf.*(?:malformed|corrupt|invalid|version|incompatible)/i,
  /Biber.*format version.*incompatible/i,
  /Package babel Error:.*(?:You haven't loaded the option .* yet|aux)/i,
  /File ended while scanning .* of \\(?:@writefile|newlabel|bibcite|@newl@bel|contentsline|Hy@|abx@)/i,
  /Runaway argument\?[\s\S]{0,200}\\(?:@writefile|newlabel|bibcite|contentsline|Hy@|abx@)/i,
  /Undefined control sequence\.[\s\S]{0,200}\\(?:select@language|babel@aux|Hy@|abx@|bibcite|@newl@bel|@writefile)/i,
];

/**
 * Returns true when a failed cached compile shows signatures of stale or
 * corrupt auxiliary files (`.aux`, `.bbl`, `.toc`, etc.) rather than an
 * ordinary syntax error in the user's `.tex` sources.
 */
export function isCacheCorruptionError(error: HttpError): boolean {
  if (
    error.parsed?.diagnostics?.some(
      (diagnostic) =>
        diagnostic.severity === "error" &&
        diagnostic.path !== undefined &&
        cacheAuxPathPattern.test(diagnostic.path),
    )
  )
    return true;
  const log = error.log;
  if (!log) return false;
  if (
    cacheAuxFileLineErrorPattern.test(log) ||
    cacheAuxUnclosedErrorPattern.test(log)
  )
    return true;
  return cacheCorruptionMessagePatterns.some((pattern) => pattern.test(log));
}

// Every state transition of a project's builds. Engine I/O runs outside the writer so a newer edit can cancel it immediately.
export class ProjectCoordinatorCore {
  private state: v.InferOutput<typeof savedSchema>;
  private writer = Promise.resolve();
  private background = new Set<Promise<void>>();
  private active: {
    id: string;
    queued: boolean;
    controller: AbortController;
    done: Promise<boolean>;
  } | null = null;
  private listeners = new Set<(snapshot: CoordinatorSnapshot) => void>();
  private previews = new Map<string, (pdf: LivePdf) => void>();
  private livePdf: { id: string; pdf: LivePdf } | null = null;

  constructor(
    private options: {
      projectId: string;
      saved: string | null;
      save: (value: string) => void;
      // Normalized storage for replaced/superseded jobs so they are not re-serialized on every transition.
      recentJobs?: RecentJobStore;
      // Hears about every public state change.
      publish?: (
        snapshot: Pick<
          CoordinatorSnapshot,
          "revision" | "current" | "latestBuild" | "artifacts" | "stale"
        >,
        detail: { currentTerminal: boolean },
      ) => void;
      // Sends a small finished PDF to every viewer, just before the snapshot
      // that names it, so they need not read it from storage.
      pushPdf?: (pdf: PushedPdf) => void;
      // Persists terminal job results to the app database directly.
      reconcileJob?: (job: ReconcilableJob) => Promise<void>;
      // Keeps non-critical post-compile bookkeeping alive off the completion path.
      waitUntil?: (task: Promise<unknown>) => void;
      schedule: (at: number) => Promise<void>;
      overflow: (
        message: CompileMessage,
        plan: v.InferOutput<typeof planSchema>,
      ) => Promise<void>;
      store: ObjectStore;
      engine: Engine;
      debounceMs?: number;
      // Gives back compile time reserved for a build that will never run.
      releaseReservation?: (reservation: PendingReservation) => void;
    },
  ) {
    this.state = options.saved
      ? v.parse(savedSchema, JSON.parse(options.saved))
      : {
          revision: 0,
          artifacts: null,
          stale: false,
          lastActivity: Date.now(),
          cacheValid: true,
          current: null,
          latestBuild: null,
          pending: null,
          editors: {},
          maintenanceAt: null,
          recentJobs: [],
        };
    if (options.recentJobs && this.state.recentJobs.length > 0) {
      for (const job of this.state.recentJobs)
        options.recentJobs.put(withoutDiagnostics(job), maxRecentJobs);
      this.state.recentJobs = [];
    }
    this.trimEditors();
  }

  private release(reservation: PendingReservation | undefined) {
    if (reservation) this.options.releaseReservation?.(reservation);
  }

  private rememberJob(job: Build) {
    const trimmed = withoutDiagnostics(job);
    if (this.options.recentJobs) {
      this.options.recentJobs.put(trimmed, maxRecentJobs);
      return;
    }
    this.state.recentJobs = [
      ...this.state.recentJobs.filter((entry) => entry.id !== job.id),
      trimmed,
    ].slice(-maxRecentJobs);
  }

  // The least recently seen editors come first.
  private trimEditors() {
    const editors = Object.entries(this.state.editors);
    if (editors.length > maxEditors)
      this.state.editors = Object.fromEntries(editors.slice(-maxEditors));
  }

  private recordEditor({
    editorId,
    sequence,
  }: v.InferOutput<typeof editorVersionSchema>) {
    delete this.state.editors[editorId];
    this.state.editors[editorId] = sequence;
    this.trimEditors();
  }

  /** Whether a build is running or waiting to, which a new one supersedes. */
  busy() {
    return Boolean(this.active || this.state.pending);
  }

  snapshot(): CoordinatorSnapshot {
    const { revision, current, latestBuild, artifacts, stale } = this.state;
    return structuredClone({
      revision,
      current,
      latestBuild,
      artifacts,
      stale,
    });
  }

  private exclusive<T>(action: () => Promise<T>): Promise<T> {
    const next = this.writer.then(action);
    this.writer = next.then(
      () => {},
      () => {},
    );
    return next;
  }

  private persist(
    options: { publish?: boolean; currentTerminal?: boolean } = {},
  ) {
    this.options.save(JSON.stringify(this.state));
    if (options.publish !== false && this.options.publish)
      this.options.publish(this.state, {
        currentTerminal: Boolean(options.currentTerminal),
      });
    if (this.listeners.size > 0) {
      const snapshot = this.snapshot();
      for (const listener of this.listeners) listener(snapshot);
    }
  }

  private runInBackground(task: Promise<void>) {
    const tracked = task.finally(() => {
      this.background.delete(tracked);
    });
    this.background.add(tracked);
    this.options.waitUntil?.(tracked);
  }

  private async reconcile(job: ReconcilableJob) {
    if (!this.options.reconcileJob) return;
    try {
      await this.options.reconcileJob(job);
    } catch (error) {
      console.error("Compile job reconciliation failed", {
        projectId: this.options.projectId,
        jobId: job.id,
        error,
      });
    }
  }

  async submit(
    id: string,
    input: BuildInput,
    submissionDigest: string,
    plan: v.InferOutput<typeof planSchema>,
    version?: v.InferOutput<typeof editorVersionSchema>,
    buildOptions: {
      clean: boolean;
      fast?: boolean;
      builtBy: string;
      userId?: string;
      immediate?: boolean;
      reservation?: PendingReservation;
    } = {
      clean: false,
      builtBy: "Unknown",
    },
  ) {
    const { reservation } = buildOptions;
    let reserved = false;
    const accepted = await this.exclusive(async () => {
      const existing = await this.get(id);
      if (existing) {
        if ((existing.submissionDigest ?? existing.digest) !== submissionDigest)
          throw new HttpError(
            409,
            "Compilation ID already used for different sources",
          );
        return existing;
      }
      if (
        version &&
        version.sequence < (this.state.editors[version.editorId] ?? -1)
      )
        throw new HttpError(409, "Source revision superseded by a newer edit");
      const digest = await buildDigest(input);
      if (version) this.recordEditor(version);
      const previous = this.state.current;
      const supersededId =
        previous &&
        (previous.status === "queued" || previous.status === "running")
          ? previous.id
          : undefined;
      if (previous && supersededId) {
        const superseded: Build = {
          ...previous,
          status: "failed",
          error: "Compilation superseded by a newer revision",
        };
        this.rememberJob(superseded);
        this.runInBackground(this.reconcile(superseded));
      } else if (previous) {
        this.rememberJob(previous);
      }
      this.livePdf = null;
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const { immediate, reservation: _, ...restOptions } = buildOptions;
      const storedOptions = {
        ...restOptions,
        fast: Boolean(restOptions.fast) && !restOptions.clean,
      };
      // Short-circuit unchanged sources by reusing the existing build artifacts.
      const reusableArtifacts = this.state.artifacts;
      const reusableBuild = this.state.latestBuild;
      if (
        !storedOptions.clean &&
        (storedOptions.fast || reusableArtifacts?.converged !== false) &&
        !this.state.stale &&
        !supersededId &&
        !this.active &&
        !this.state.pending &&
        reusableArtifacts?.digest === digest &&
        reusableArtifacts.pdf &&
        reusableBuild?.status === "succeeded" &&
        reusableBuild.digest === digest
      ) {
        const engine = v.is(engineSchema, reusableArtifacts.engine)
          ? reusableArtifacts.engine
          : "unknown";
        const current: Extract<Build, { status: "succeeded" }> = {
          id,
          revision: this.state.revision + 1,
          digest,
          submissionDigest,
          status: "succeeded",
          createdAt: nowIso,
          plan,
          log: reusableBuild.log,
          diagnostics: reusableBuild.diagnostics,
          omittedDiagnostics: reusableBuild.omittedDiagnostics,
          sizeBytes: reusableBuild.sizeBytes,
          objectKey: reusableBuild.objectKey,
          timing: {
            ...unknownEngineTiming,
            engine,
            inputPrepMs: 0,
            compileMs: 0,
            outputMs: 0,
            cacheUsed: true,
            plan,
            attempt: 1,
            queueWaitMs: 0,
            engineRequestMs: 0,
            publishMs: 0,
            backendMs: 0,
            debounceMs: 0,
            delivery: "direct",
            startedAt: nowIso,
            engineFinishedAt: nowIso,
            publishedAt: nowIso,
          },
          ...storedOptions,
        };
        this.state = {
          ...this.state,
          revision: current.revision,
          stale: false,
          lastActivity: now,
          current,
          latestBuild: current,
          artifacts: {
            ...reusableArtifacts,
            id,
            revision: current.revision,
          },
          pending: null,
        };
        this.persist({ currentTerminal: true });
        this.runInBackground(this.reconcile(current));
        return { ...current, supersededId };
      }
      // Persist the new revision and its wake-up before returning acceptance.
      const current: Build = {
        id,
        revision: this.state.revision + 1,
        digest,
        submissionDigest,
        status: "queued",
        createdAt: nowIso,
        plan,
        log: "",
        ...storedOptions,
      };
      // The editor already waits for typing to pause before an auto-compile.
      const due = now + (immediate ? 0 : (this.options.debounceMs ?? 0));
      // A replaced build that never started gives its time back.
      this.release(this.state.pending?.reservation);
      reserved = true;
      this.state = {
        ...this.state,
        revision: current.revision,
        stale: this.state.stale || this.state.artifacts?.digest !== digest,
        cacheValid: storedOptions.clean ? false : this.state.cacheValid,
        lastActivity: now,
        current,
        pending: {
          project: input,
          due,
          attempt: 0,
          delivery: "direct",
          ...(reservation ? { reservation } : {}),
        },
      };
      this.persist();
      this.active?.controller.abort();
      await this.options.schedule(watchdogFor(due));
      return { ...current, supersededId };
    }).finally(() => {
      // Reused artifacts, a repeated ID, and a rejection run nothing.
      if (!reserved) this.release(reservation);
    });
    this.startDue();
    return accepted;
  }

  /**
   * Starts a build that is due on this request instead of waiting for the
   * alarm, which stays as a watchdog in case this one never runs.
   */
  private startDue() {
    const pending = this.state.pending;
    if (
      !pending ||
      this.active ||
      pending.delivery !== "direct" ||
      pending.attempt > 0 ||
      pending.due > Date.now()
    )
      return;
    this.runInBackground(
      this.start(undefined, true).then(
        () => {},
        (error: unknown) => {
          console.error("Direct build start failed", {
            projectId: this.options.projectId,
            error,
          });
        },
      ),
    );
  }

  async changed(version?: v.InferOutput<typeof editorVersionSchema>) {
    return this.exclusive(async () => {
      if (
        version &&
        version.sequence <= (this.state.editors[version.editorId] ?? -1)
      )
        return;
      if (version) this.recordEditor(version);
      this.state.revision++;
      this.state.stale = true;
      this.state.lastActivity = Date.now();
      this.persist();
      // A change leaves nothing to clean up now. Builds request their own cleanup.
      if (!this.state.pending && this.state.maintenanceAt === null)
        await this.scheduleMaintenance(this.state.lastActivity + retentionMs);
    });
  }

  async clear() {
    this.active?.controller.abort();
    await this.active?.done;
    this.livePdf = null;
    await this.exclusive(async () => {
      this.state.artifacts = null;
      this.state.latestBuild = null;
      this.state.current = null;
      this.release(this.state.pending?.reservation);
      this.state.pending = null;
      this.state.recentJobs = [];
      this.options.recentJobs?.clear();
      this.persist();
      for await (const key of this.options.store.keys(
        `projects/${this.options.projectId}/`,
      ))
        await this.options.store.remove(key);
    });
  }

  private async pruneArtifacts(before: number, revision: number) {
    const keep = new Set(this.state.artifacts?.files.map((file) => file.key));
    for await (const key of this.options.store.keys(
      `projects/${this.options.projectId}/builds/`,
      before,
    ))
      if (this.state.revision !== revision || this.state.pending) return;
      else if (!keep.has(key)) await this.options.store.remove(key);
  }

  // Runs inside `exclusive`, like everything else that changes state or alarms.
  private async scheduleMaintenance(at = Date.now() + 1000) {
    if (
      this.state.maintenanceAt === null ||
      at < this.state.maintenanceAt ||
      this.state.maintenanceAt < Date.now()
    ) {
      this.state.maintenanceAt = at;
      this.persist({ publish: false });
    }
    if (!this.state.pending && !this.active)
      await this.options.schedule(this.state.maintenanceAt);
  }

  // Storage is cleaned up outside `exclusive`, so a submission never waits for
  // it. Each removal first checks that nothing newer started.
  async maintain() {
    const due = await this.exclusive(async () => {
      const at = this.state.maintenanceAt;
      if (at === null) return null;
      if (this.state.pending || this.active) {
        // The build schedules maintenance again when it finishes.
        this.state.maintenanceAt = null;
        this.persist({ publish: false });
        return null;
      }
      if (at > Date.now()) {
        await this.options.schedule(at);
        return null;
      }
      const before = Date.now();
      const expired = before - this.state.lastActivity >= retentionMs;
      if (expired) {
        this.state.artifacts = null;
        this.state.latestBuild = null;
        this.state.current = null;
        this.state.recentJobs = [];
        this.options.recentJobs?.clear();
        this.persist();
      }
      return { at, before, expired, revision: this.state.revision };
    });
    if (!due) return;
    const { at, before, revision } = due;
    if (due.expired) {
      for await (const key of this.options.store.keys(
        `projects/${this.options.projectId}/`,
        before,
      )) {
        if (this.state.revision !== revision || this.state.pending) break;
        await this.options.store.remove(key);
      }
    } else {
      await this.pruneArtifacts(before, revision);
    }
    await this.exclusive(async () => {
      if (this.state.maintenanceAt !== at) return;
      this.state.maintenanceAt = null;
      this.persist({ publish: false });
      if (this.state.current || this.state.artifacts)
        await this.scheduleMaintenance(this.state.lastActivity + retentionMs);
    });
  }

  async fail(revision: number) {
    await this.exclusive(async () => {
      const current = this.state.current;
      if (!current || current.revision !== revision || !this.state.pending)
        return;
      this.active?.controller.abort();
      this.livePdf = null;
      const result: Build = {
        ...current,
        status: "failed",
        error: deadLetterError,
      };
      await this.reconcile(result);
      this.state.current = result;
      this.release(this.state.pending.reservation);
      this.state.pending = null;
      this.persist({ currentTerminal: true });
      await this.scheduleMaintenance();
    });
  }

  // Every build lists its log. TeX writes one unless it never ran.
  private async withLog(
    files: ArtifactManifest["files"],
    project: BuildInput,
    log: string,
  ) {
    const path = logPath(project.mainFile);
    if (files.some((entry) => entry.path === path)) return files;
    const key = `projects/${this.options.projectId}/builds/${crypto.randomUUID()}/${path}`;
    const data = new TextEncoder().encode(log);
    await this.options.store.create(key, data);
    return [...files, { path, key, sizeBytes: data.length }];
  }

  /** The latest build's output at `path`. */
  async file(path: string) {
    const file = this.state.artifacts?.files.find((file) => file.path === path);
    return file
      ? ((await this.options.store.open(file.key))?.body ?? null)
      : null;
  }

  async get(id: string): Promise<Build | null> {
    if (this.state.current?.id === id)
      return structuredClone(this.state.current);
    if (this.state.latestBuild?.id === id)
      return structuredClone(this.state.latestBuild);
    if (this.options.recentJobs) return this.options.recentJobs.get(id);
    const recent = this.state.recentJobs.find((job) => job.id === id);
    return recent ? structuredClone(recent) : null;
  }

  async artifact(id: string) {
    const manifest = this.state.artifacts;
    return manifest?.id === id && manifest.pdf ? this.file(manifest.pdf) : null;
  }

  async preview(id: string, signal: AbortSignal): Promise<Response> {
    signal.throwIfAborted();
    const job = await this.get(id);
    if (!job) return Response.json({ error: "Job not found" }, { status: 404 });
    const pdfResponse = (body: ReadableStream<Uint8Array>) =>
      new Response(body, {
        headers: {
          "Content-Type": "application/pdf",
          "Cache-Control": "no-store",
        },
      });
    if (this.livePdf?.id === id) return pdfResponse(this.livePdf.pdf.read());
    const saved = async () => {
      const body = await this.artifact(id);
      return body
        ? pdfResponse(body)
        : Response.json({ error: "PDF not found" }, { status: 404 });
    };
    if (job.status === "succeeded") return saved();
    if (job.status === "failed")
      return Response.json({ error: job.error, log: job.log }, { status: 409 });
    if (this.previews.has(id))
      return Response.json(
        { error: "PDF stream already requested" },
        { status: 409 },
      );
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        this.previews.delete(id);
        this.listeners.delete(check);
        signal.removeEventListener("abort", abort);
      };
      const abort = () => {
        cleanup();
        reject(signal.reason);
      };
      const check = (snapshot: CoordinatorSnapshot) => {
        const current = snapshot.current;
        if (current?.id !== id || current.status === "failed") {
          cleanup();
          resolve(
            Response.json(
              {
                error:
                  current?.id === id && current.status === "failed"
                    ? current.error
                    : "Compilation superseded",
              },
              { status: 409 },
            ),
          );
        } else if (current.status === "succeeded") {
          cleanup();
          void saved().then(resolve, reject);
        }
      };
      this.previews.set(id, (pdf) => {
        cleanup();
        resolve(pdfResponse(pdf.read()));
      });
      this.listeners.add(check);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      else check(this.snapshot());
    });
  }

  async wake() {
    await this.start();
  }

  async consume(revision: number) {
    return this.start(revision);
  }

  private async dispatchOverflow() {
    const { pending, current } = this.state;
    if (!pending || !current || pending.delivery === "sent") return;
    pending.delivery = "queued";
    this.persist({ publish: false });
    await this.options.schedule(Date.now() + 5000);
    await this.options.overflow(
      { projectId: this.options.projectId, revision: current.revision },
      current.plan,
    );
    pending.delivery = "sent";
    this.persist({ publish: false });
  }

  // `direct` starts a due build from a request and leaves every other case,
  // and the alarm, to `wake`.
  private async start(revision?: number, direct = false): Promise<boolean> {
    const execution = await this.exclusive(async () => {
      const { pending, current } = this.state;
      if (revision !== undefined && (!current || current.revision !== revision))
        return null;
      if (
        direct &&
        (!pending ||
          !current ||
          this.active ||
          pending.delivery !== "direct" ||
          pending.attempt > 0 ||
          pending.due > Date.now())
      )
        return null;
      if (!pending || !current) {
        if (revision === undefined && !this.active) {
          if (this.state.maintenanceAt !== null) {
            if (this.state.maintenanceAt <= Date.now())
              return { maintain: true as const };
            await this.options.schedule(this.state.maintenanceAt);
          } else if (current || this.state.artifacts) {
            await this.scheduleMaintenance();
          }
        }
        return null;
      }
      if (this.active) {
        if (
          revision !== undefined &&
          (!this.active.queued || this.active.id !== current.id)
        )
          return {
            done: this.active.done.then(
              () => this.start(revision),
              () => this.start(revision),
            ),
          };
        if (revision !== undefined)
          return {
            done: this.active.done.then(
              () =>
                this.state.current?.revision !== revision ||
                !this.state.pending,
            ),
          };
        await this.options.schedule(Date.now() + 1000);
        return null;
      }
      if (
        revision === undefined &&
        (pending.delivery !== "direct" || pending.attempt > 0)
      ) {
        await this.dispatchOverflow();
        return null;
      }
      if (
        revision !== undefined &&
        (pending.delivery === "direct" || pending.attempt >= 3)
      )
        return { done: Promise.resolve(false) };
      if (revision === undefined && pending.due > Date.now()) {
        await this.options.schedule(pending.due);
        return null;
      }
      // A watchdog recovers a process/DO restart during engine I/O.
      if (revision === undefined)
        await this.options.schedule(
          Date.now() + compilePolicy(current.plan).timeoutMs + 120_000,
        );
      pending.attempt++;
      // The first attempt runs on the time admission reserved.
      const { reservation } = pending;
      delete pending.reservation;
      this.state.current = { ...current, status: "running" };
      this.persist();
      const controller = new AbortController();
      const done = this.execute(
        structuredClone(current),
        pending.project,
        {
          attempt: pending.attempt,
          // Only a queue consumer runs the overflow path. The direct path's
          // debounce is a coordinator alarm, not a queue.
          delivery: revision === undefined ? "direct" : "overflow",
          debounceMs: Math.max(
            0,
            Math.min(pending.due, Date.now()) - Date.parse(current.createdAt),
          ),
          reservation,
        },
        controller.signal,
      );
      this.active = {
        id: current.id,
        queued: revision !== undefined,
        controller,
        done,
      };
      return { done };
    });
    if (!execution) return true;
    if ("maintain" in execution) {
      await this.maintain();
      return true;
    }
    return execution.done;
  }

  private async execute(
    build: Build,
    project: BuildInput,
    run: RunContext,
    signal: AbortSignal,
  ) {
    try {
      return await this.runEngine(build, project, run, signal);
    } finally {
      await this.exclusive(async () => {
        this.active = null;
        if (this.state.pending?.delivery === "direct")
          await this.options.schedule(watchdogFor(this.state.pending.due));
        else if (!this.state.pending) await this.scheduleMaintenance();
      });
      // A newer submission or a convergence pass waits for no alarm.
      this.startDue();
    }
  }

  private async runEngine(
    build: Build,
    project: BuildInput,
    { attempt, delivery, debounceMs, reservation }: RunContext,
    signal: AbortSignal,
  ) {
    const started = performance.now();
    const startedAt = new Date().toISOString();
    let firstPdfAt: string | undefined;
    const queueWaitMs = Math.max(0, Date.now() - Date.parse(build.createdAt));
    let engineTiming = unknownEngineTiming;
    let result: Extract<Build, { status: "succeeded" | "failed" }>;
    let output: Awaited<ReturnType<Engine>> | undefined;
    let cacheUsed = false;
    let cleanRetried = false;
    let compileMs = 0;
    // The log a failed build's compiler saved.
    let failureFiles: ArtifactManifest["files"] = [];
    const onPdf = (pdf: LivePdf) => {
      firstPdfAt ??= new Date().toISOString();
      if (signal.aborted || this.state.current?.id !== build.id) return;
      this.livePdf = { id: build.id, pdf };
      this.previews.get(build.id)?.(pdf);
    };
    try {
      // The compiler keeps one cache per engine, so a switch needs no clean build.
      cacheUsed = !build.clean && this.state.cacheValid;
      const context = {
        jobId: build.id,
        attempt,
        plan: build.plan,
        userId: build.userId,
        signal,
        clean: !cacheUsed,
        fast: Boolean(build.fast) && !build.clean && cacheUsed,
        sourceDateEpoch: Math.max(
          0,
          Math.floor(Date.parse(build.sourceDate ?? build.createdAt) / 1000) ||
            0,
        ),
        onPdf,
        ...(reservation
          ? {
              reservation: {
                id: reservation.id,
                timeoutMs: reservation.timeoutMs,
              },
            }
          : {}),
      };
      try {
        output = await this.options.engine(project, context);
      } catch (error) {
        if (
          !cacheUsed ||
          signal.aborted ||
          !(error instanceof HttpError) ||
          error.timing.cacheUsed === false ||
          ![408, 422].includes(error.status) ||
          !isCacheCorruptionError(error)
        )
          throw error;
        compileMs += error.timing.compileMs ?? 0;
        cleanRetried = true;
        await this.exclusive(async () => {
          this.state.cacheValid = false;
          this.persist({ publish: false });
        });
        // The first run already charged its reservation.
        const { reservation: _, ...retry } = context;
        output = await this.options.engine(project, {
          ...retry,
          clean: true,
          fast: false,
        });
      }
      engineTiming = output.timing;
      cacheUsed = output.timing.cacheUsed ?? cacheUsed;
      compileMs += output.timing.compileMs ?? 0;
      const passMode =
        output.passMode ??
        output.timing.passMode ??
        (context.fast && !cleanRetried ? "fast" : "full");
      const needsConvergence =
        !cleanRetried &&
        Boolean(output.needsConvergence ?? output.timing.needsConvergence);
      result = {
        ...build,
        status: "succeeded",
        log: output.log,
        diagnostics: output.diagnostics,
        omittedDiagnostics: omittedOf(output.omittedDiagnostics),
        passMode,
        ...(needsConvergence ? { needsConvergence: true } : {}),
        sizeBytes: output.sizeBytes,
      };
    } catch (error) {
      if (error instanceof HttpError || error instanceof EngineError)
        engineTiming = error.timing;
      if (error instanceof HttpError) failureFiles = error.files;
      result = {
        ...build,
        status: "failed",
        error:
          error instanceof HttpError
            ? error.message
            : "Compilation service failed",
        log: error instanceof HttpError ? error.log : "",
        diagnostics:
          error instanceof HttpError ? error.parsed?.diagnostics : undefined,
        omittedDiagnostics:
          error instanceof HttpError
            ? omittedOf(error.parsed?.omittedDiagnostics)
            : undefined,
      };
      if (!signal.aborted && !(error instanceof HttpError)) {
        console.error("Compile infrastructure failure", {
          projectId: this.options.projectId,
          jobId: build.id,
          revision: build.revision,
          attempt,
          error,
        });
        await this.exclusive(async () => {
          if (this.state.current?.id !== build.id || !this.state.pending)
            return;
          this.state.current = { ...this.state.current, status: "queued" };
          this.livePdf = null;
          this.persist();
          if (this.state.pending.delivery === "direct")
            await this.dispatchOverflow();
        });
        return false;
      }
    }
    const engineRequestMs = performance.now() - started;
    const engineFinishedAt = new Date().toISOString();
    await this.exclusive(async () => {
      if (
        signal.aborted ||
        this.state.current?.id !== build.id ||
        !this.state.pending
      )
        return;
      const publishStarted = performance.now();
      let manifest: ArtifactManifest | null = this.state.artifacts;
      if (output && result.status === "succeeded") {
        try {
          // The compiler saved every output before it answered.
          const files = await this.withLog(output.files, project, output.log);
          const pdf = pdfPath(project.mainFile);
          if (!files.some((entry) => entry.path === pdf))
            throw new Error("Build has no PDF artifact");
          manifest = {
            id: build.id,
            revision: build.revision,
            digest: build.digest,
            builtBy: build.builtBy,
            files,
            builtAt: new Date().toISOString(),
            engine: output.timing.engine,
            pdf,
            ...(output.pdfSha256 ? { pdfSha256: output.pdfSha256 } : {}),
            ...(result.passMode ? { passMode: result.passMode } : {}),
            converged: !result.needsConvergence,
          };
          result = {
            ...result,
            objectKey: files.find((entry) => entry.path === pdf)?.key,
          };
        } catch (error) {
          console.error("Build artifact persistence failed", {
            jobId: build.id,
            error,
          });
          manifest = this.state.artifacts;
          result = {
            ...build,
            status: "failed",
            log: output.log,
            diagnostics: output.diagnostics,
            omittedDiagnostics: omittedOf(output.omittedDiagnostics),
            error:
              "PDF compiled but could not be saved. Recompile to try again.",
          };
        }
      } else if (result.status === "failed") {
        const path = logPath(project.mainFile);
        const file = (
          await this.withLog(failureFiles, project, result.log)
        ).find((entry) => entry.path === path)!;
        manifest = manifest
          ? {
              ...manifest,
              files: [
                ...manifest.files.filter((entry) => entry.path !== path),
                file,
              ],
            }
          : {
              id: build.id,
              revision: build.revision,
              digest: build.digest,
              builtAt: new Date().toISOString(),
              builtBy: build.builtBy,
              engine: engineTiming.engine,
              pdf: null,
              files: [file],
            };
      }
      result.timing = {
        ...engineTiming,
        plan: build.plan,
        attempt,
        queueWaitMs,
        engineRequestMs,
        publishMs: performance.now() - publishStarted,
        backendMs: Date.now() - Date.parse(build.createdAt),
        debounceMs,
        delivery,
        startedAt,
        ...(firstPdfAt ? { firstPdfAt } : {}),
        engineFinishedAt,
        publishedAt: new Date().toISOString(),
      };
      // The job record has the log; the state keeps a cut of it.
      const kept = { ...result, log: keepLog(result.log) };
      this.state.current = kept;
      if (result.status === "succeeded") {
        this.state.latestBuild = kept;
        this.state.cacheValid = true;
      }
      const live = this.livePdf?.id === build.id ? this.livePdf.pdf : null;
      const pdfKey =
        result.status === "succeeded" && manifest?.id === build.id
          ? result.objectKey
          : undefined;
      if (pdfKey && live && live.size <= maxPushedPdfBytes) {
        const bytes = live.bytes();
        if (bytes)
          this.options.pushPdf?.({
            key: pdfKey,
            ...(manifest?.pdfSha256 ? { sha256: manifest.pdfSha256 } : {}),
            bytes,
          });
      }
      this.livePdf = null;
      this.state.artifacts = manifest;
      if (result.status === "succeeded")
        this.state.stale = this.state.revision !== build.revision;
      this.state.lastActivity = Date.now();
      this.state.pending = null;
      // Publish the terminal snapshot before awaiting Postgres log persistence
      // and timeline pruning so viewers complete without waiting on DB I/O.
      this.persist({ currentTerminal: true });
      this.runInBackground(this.reconcile(result));
      emitCompileEvent({
        event: "compile_backend",
        jobId: build.id,
        projectId: this.options.projectId,
        revision: build.revision,
        status: result.status,
        cacheUsed,
        cleanRetried,
        ...(result.passMode ? { passMode: result.passMode } : {}),
        ...(result.needsConvergence ? { needsConvergence: true } : {}),
        ...(build.convergenceOf ? { convergenceOf: build.convergenceOf } : {}),
        weightedCompileSeconds:
          engineTiming.compileMs === null
            ? null
            : (compileMs + (output ? 0 : engineTiming.compileMs)) / 1000,
        ...result.timing,
      });
      // When a fast preview detected reference/citation/bibliography changes,
      // automatically enqueue a background full convergence pass.
      if (
        result.status === "succeeded" &&
        result.needsConvergence &&
        this.state.revision === build.revision
      ) {
        const convergenceNow = Date.now();
        const convergenceBuild: Build = {
          id: crypto.randomUUID(),
          revision: this.state.revision + 1,
          digest: build.digest,
          submissionDigest: build.submissionDigest,
          status: "queued",
          createdAt: new Date(convergenceNow).toISOString(),
          plan: build.plan,
          log: "",
          clean: false,
          fast: false,
          builtBy: build.builtBy,
          userId: build.userId,
          convergenceOf: build.id,
          sourceDate: build.sourceDate ?? build.createdAt,
        };
        this.rememberJob(kept);
        this.state = {
          ...this.state,
          revision: convergenceBuild.revision,
          current: convergenceBuild,
          pending: {
            project,
            due: convergenceNow,
            attempt: 0,
            delivery: "direct",
          },
        };
        this.persist();
      }
    });
    return true;
  }

  async close() {
    this.active?.controller.abort();
    await this.active?.done;
    this.livePdf = null;
    await this.writer;
    await Promise.allSettled(this.background);
  }
}
