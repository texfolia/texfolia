import {
  type CompileEngine,
  compileEngineSchema,
  defaultCompileEngine,
  previewTimingSchema,
  sourcePathSchema,
} from "@texfolia/contracts";
import {
  type CompileSource,
  maxCompileSources,
} from "@texfolia/contracts/compiler";
import type { Db } from "@texfolia/db";
import { project, projectJob } from "@texfolia/db/schema";
import { CONFIG_FILENAME } from "@texfolia/latex";
import { and, desc, eq, gte } from "drizzle-orm";
import * as v from "valibot";

import type { Auth } from "#/lib/auth/auth";
import {
  type RequestPrincipal,
  requestPrincipal,
} from "#/lib/auth/request-principal.server";
import { compilePlan } from "#/lib/billing/entitlements";
import {
  buildsFor,
  connectBuilds,
  immutableArtifact,
  previewBuild,
} from "#/lib/builds/client";
import { editorVersionSchema } from "#/lib/builds/coordinator";
import {
  reconcileProjectJob,
  recordPreviewTiming,
  reserveProjectJob,
} from "#/lib/builds/job-persistence.server";
import { buildFileResponse, readBuildFileObject } from "#/lib/builds/storage";
import { lockProject } from "#/lib/projects/access";
import { projectMetadataVersion } from "#/lib/projects/metadata";
import {
  assertProjectSourcePaths,
  projectNodePaths,
} from "#/lib/projects/paths";
import { savedProjectSettings } from "#/lib/projects/project-config.server";
import { hashSource } from "#/lib/storage";
import { withBuckets } from "#/lib/storage/buckets";

import {
  compileHistoryLimit,
  parseJobTimeline,
  sessionElapsedSchema,
  sessionHistoryLimit,
  sessionHistoryParam,
} from "./compile-history";

type CompileArgs = {
  request: Request;
  params: { projectId: string };
  context: { db: Db } & (
    | { auth: Auth; principal?: RequestPrincipal }
    // An account the caller already authenticated, such as an MCP token's
    // or an agent run's, needs no session.
    | { auth?: undefined; principal: RequestPrincipal }
  );
};

// Saved sources, as the compiler reads them.
async function sourceBucket() {
  const { env } = await import("cloudflare:workers");
  return withBuckets(env).SOURCES;
}

const idSchema = v.pipe(v.string(), v.uuid());
const prewarmMainFileSchema = v.pipe(sourcePathSchema, v.endsWith(".tex"));
const noStore = { "Cache-Control": "no-store" };

function json(data: unknown, status = 200, headers: HeadersInit = noStore) {
  return Response.json(data, { status, headers });
}

function submissionResponse({
  id,
  projectId,
  revision,
  sourceRevision,
  serverMs,
}: {
  id: string;
  projectId: string;
  revision?: number;
  sourceRevision?: number;
  serverMs?: number;
}) {
  const statusUrl = `/api/compile/${projectId}?job=${id}`;
  return json(
    {
      id,
      revision,
      sourceRevision,
      // Lets the browser subtract route processing from its round trip when it
      // maps its own measurements onto receivedAt.
      serverMs,
      status: "queued",
      statusUrl,
      previewUrl: `${statusUrl}&preview=pdf`,
    },
    202,
    { ...noStore, Location: statusUrl, "Retry-After": "1" },
  );
}

// The browser names the main file; the compiler reads the saved project.
const compileRequestSchema = v.object({
  mainFile: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
});

function compileRequestDigest({
  request,
  projectId,
  userId,
  body,
}: {
  request: Request;
  projectId: string;
  userId: string;
  body: v.InferOutput<typeof compileRequestSchema>;
}) {
  return hashSource(
    new TextEncoder().encode(
      JSON.stringify({
        projectId,
        userId,
        clean: request.headers.get("X-Clean-Build") === "1",
        fast:
          request.headers.get("X-Fast-Preview") === "1" &&
          request.headers.get("X-Clean-Build") !== "1",
        metadata: request.headers.get("X-Source-Metadata") ?? "",
        editorId: request.headers.get("X-Editor-Id"),
        editorSequence: request.headers.get("X-Editor-Sequence"),
        mainFile: body.mainFile,
      }),
    ),
  );
}

async function resolveAuthorizedPrincipal(
  request: Request,
  projectId: string,
  context: CompileArgs["context"],
) {
  const principal =
    context.principal ??
    (context.auth
      ? await requestPrincipal({
          request,
          projectId,
          db: context.db,
          auth: context.auth,
        })
      : null);
  if (!principal) return json({ error: "Unauthorized" }, 401);
  if (!v.safeParse(idSchema, projectId).success)
    return json({ error: "Project not found" }, 404);
  if (principal.share && request.method !== "GET")
    return json({ error: "Project not found" }, 404);
  return { userId: principal.userId, name: principal.name };
}

async function checkProject(
  request: Request,
  projectId: string,
  context: CompileArgs["context"],
) {
  const principal = await resolveAuthorizedPrincipal(
    request,
    projectId,
    context,
  );
  if (principal instanceof Response) return principal;
  try {
    // An access check only: a lock would end with its transaction anyway,
    // and waiting behind a save holding the project lock adds latency.
    await lockProject({
      tx: context.db,
      projectId,
      userId: principal.userId,
      access:
        request.method === "GET" || request.method === "PATCH"
          ? "read"
          : "write",
      lock: "none",
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Project not found")
      return json({ error: "Project not found" }, 404);
    throw error;
  }
  return principal;
}

async function readLimitedText(request: Request, limit: number) {
  const reader = request.body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  while (reader) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(new Uint8Array(value));
  }
  return new Blob(chunks).text();
}

async function readJsonBody<T>(
  request: Request,
  schema: v.GenericSchema<unknown, T>,
  limit = 4096,
): Promise<{ ok: true; data: T } | { ok: false; tooLarge: boolean }> {
  const text = await readLimitedText(request, limit);
  if (text === null) return { ok: false, tooLarge: true };
  try {
    const parsed = v.safeParse(schema, JSON.parse(text));
    return parsed.success
      ? { ok: true, data: parsed.output }
      : { ok: false, tooLarge: false };
  } catch {
    return { ok: false, tooLarge: false };
  }
}

// The job row and the server clock can disagree slightly, so the session
// includes compiles created just before the editor opened.
const sessionClockSlackMs = 5_000;

export const compileHandlers = {
  POST: async ({ request, params, context }: CompileArgs) => {
    const started = performance.now();
    const receivedAt = new Date().toISOString();
    const { db } = context;
    const url = new URL(request.url);
    if (url.searchParams.get("prewarm") === "1") {
      const principal = await resolveAuthorizedPrincipal(
        request,
        params.projectId,
        context,
      );
      if (principal instanceof Response) return principal;
      let engine: CompileEngine = defaultCompileEngine;
      try {
        const row = await lockProject({
          tx: db,
          projectId: params.projectId,
          userId: principal.userId,
          access: "write",
          lock: "none",
        });
        if (v.is(compileEngineSchema, row.engine)) engine = row.engine;
      } catch (error) {
        if (error instanceof Error && error.message === "Project not found")
          return json({ error: "Project not found" }, 404);
        throw error;
      }
      const rawMainFile = url.searchParams.get("mainFile");
      const mainFile = v.is(prewarmMainFileSchema, rawMainFile)
        ? rawMainFile
        : undefined;
      try {
        const builds = await buildsFor(params.projectId);
        await builds.prewarm(params.projectId, engine, mainFile);
      } catch {
        // Pre-warming is best-effort; compilation works without it.
      }
      return new Response(null, { status: 202, headers: noStore });
    }
    if (url.searchParams.get("changed") === "1") {
      const denied = await checkProject(request, params.projectId, context);
      if (denied instanceof Response) return denied;
      const body = await readJsonBody(request, editorVersionSchema);
      if (!body.ok) return json({ error: "Invalid editor revision" }, 400);
      try {
        const builds = await buildsFor(params.projectId);
        return json(await builds.changed(params.projectId, body.data));
      } catch (error) {
        console.error("Project coordinator failed", { error });
        return json({ error: "Compilation service failed" }, 503);
      }
    }
    const denied = await resolveAuthorizedPrincipal(
      request,
      params.projectId,
      context,
    );
    if (denied instanceof Response) return denied;
    if (!request.headers.get("Content-Type")?.startsWith("application/json"))
      return json({ error: "Expected application/json" }, 415);
    const parsedBody = await readJsonBody(request, compileRequestSchema);
    if (!parsedBody.ok) return json({ error: "Invalid compile request" }, 400);
    const body = parsedBody.data;

    const header = request.headers.get("X-Compilation-Id");
    const id = v.is(idSchema, header) ? header : crypto.randomUUID();
    const requestDigest = await compileRequestDigest({
      request,
      projectId: params.projectId,
      userId: denied.userId,
      body,
    });
    // One query, on its own connection while the transaction runs.
    const planQuery = compilePlan(db, denied.userId);
    planQuery.catch(() => {});
    let prep:
      | { kind: "retry" | "conflict" }
      | {
          kind: "reserved";
          row: Awaited<ReturnType<typeof lockProject>>;
          configKey: string | null;
          version: string;
          sources: CompileSource[] | undefined;
        };
    try {
      prep = await db.transaction(async (tx) => {
        const row = await lockProject({
          tx,
          projectId: params.projectId,
          userId: denied.userId,
          access: "write",
          lock: "share",
        });
        const kind = await reserveProjectJob(tx, {
          id,
          projectId: params.projectId,
          requestDigest,
          receivedAt,
        });
        if (kind !== "reserved") return { kind };
        const rows = await tx.query.projectNode.findMany({
          columns: {
            id: true,
            projectId: true,
            parentId: true,
            name: true,
            kind: true,
            objectKey: true,
            sizeBytes: true,
            updatedAt: true,
          },
          where: { projectId: params.projectId, deletedAt: { isNull: true } },
        });
        assertProjectSourcePaths(rows);
        const paths = projectNodePaths(rows);
        const configKey =
          rows.find(
            (node) =>
              node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
          )?.objectKey ?? null;
        const version = await projectMetadataVersion({
          nodes: rows.map(({ id, projectId, parentId, name, kind }) => ({
            id,
            projectId,
            parentId,
            name,
            kind,
          })),
          sourceVersions: Object.fromEntries(
            rows
              .filter((node) => node.kind !== "folder")
              .map((node) => [
                node.id,
                {
                  objectKey: node.objectKey,
                  updatedAt: node.updatedAt.getTime(),
                },
              ]),
          ),
        });
        // The compiler reads these instead of querying the project again. Over
        // the limit it queries, and refuses the project with its own message.
        const files = rows.filter((node) => node.kind !== "folder");
        const sources =
          files.length > maxCompileSources
            ? undefined
            : files.flatMap((node) => {
                const path = paths.get(node.id);
                return path
                  ? [
                      {
                        path,
                        key: node.objectKey ?? "",
                        size: Number(node.sizeBytes),
                      },
                    ]
                  : [];
              });
        return { kind, row, configKey, version, sources };
      });
    } catch (error) {
      if (error instanceof Error && error.message === "Project not found")
        return json({ error: "Project not found" }, 404);
      throw error;
    }
    if (prep.kind !== "reserved") {
      if (prep.kind === "conflict")
        return json({ error: "Compilation ID already used" }, 409);
      // The reserving request owns submission, even while its response is
      // uncertain. Reconcile through GET without resubmitting newer sources.
      return submissionResponse({ id, projectId: params.projectId });
    }
    const resolveEngine = async (): Promise<CompileEngine> => {
      if (!prep.configKey) return defaultCompileEngine;
      if (
        prep.row.engineConfigKey === prep.configKey &&
        v.is(compileEngineSchema, prep.row.engine)
      )
        return prep.row.engine;
      const { engine, mainFile } = await savedProjectSettings(
        await sourceBucket(),
        prep.configKey,
      );
      await db
        .update(project)
        .set({ engine, mainFile, engineConfigKey: prep.configKey })
        .where(eq(project.id, params.projectId))
        .catch((error: unknown) => {
          console.error("Failed to cache project engine", {
            projectId: params.projectId,
            error,
          });
        });
      return engine;
    };
    const [plan, engine] = await Promise.all([planQuery, resolveEngine()]);

    let revision: number | undefined;
    try {
      const projectId = params.projectId;
      const editorId = request.headers.get("X-Editor-Id");
      const sequence = request.headers.get("X-Editor-Sequence");
      const editor =
        editorId || sequence
          ? v.safeParse(editorVersionSchema, {
              editorId,
              sequence: Number(sequence ?? ""),
            })
          : undefined;
      const result =
        editor && !editor.success
          ? {
              ok: false as const,
              status: 400,
              error: "Invalid editor revision",
              log: undefined,
              retryAfter: undefined,
            }
          : await (
              await buildsFor(projectId)
            ).submit(projectId, {
              id,
              input: {
                engine,
                mainFile: body.mainFile,
                version: prep.version,
                sources: prep.sources,
              },
              digest: requestDigest,
              plan,
              userId: denied.userId,
              builtBy: denied.name,
              clean: request.headers.get("X-Clean-Build") === "1",
              fast:
                request.headers.get("X-Fast-Preview") === "1" &&
                request.headers.get("X-Clean-Build") !== "1",
              immediate: request.headers.get("X-Auto-Compile") !== "1",
              editor: editor?.output,
            });
      if (result.ok) {
        revision = result.revision;
      } else {
        const { status, error, log, retryAfter } = result;
        await reconcileProjectJob(db, projectId, {
          id,
          status: "failed",
          error,
          log,
        });
        const headers = new Headers(noStore);
        if (retryAfter) headers.set("Retry-After", String(retryAfter));
        console.info({
          telemetryVersion: 1,
          event: "compile_web_submission",
          jobId: id,
          plan,
          outcome: "rejected",
          submissionMs: performance.now() - started,
        });
        return json({ error, log }, status, headers);
      }
    } catch (error) {
      // A lost response can follow a successful submission. Let the client
      // check the reserved ID before asking the user to submit new work.
      console.error("Compile submission response failed", {
        jobId: id,
        error,
      });
    }
    console.info({
      telemetryVersion: 1,
      event: "compile_web_submission",
      jobId: id,
      plan,
      submissionMs: performance.now() - started,
    });
    return submissionResponse({
      id,
      projectId: params.projectId,
      revision,
      serverMs: performance.now() - started,
    });
  },
  PATCH: async ({ request, params, context }: CompileArgs) => {
    const denied = await checkProject(request, params.projectId, context);
    if (denied instanceof Response) return denied;
    const id = v.safeParse(
      idSchema,
      new URL(request.url).searchParams.get("job"),
    );
    if (!id.success) return json({ error: "Job not found" }, 404);
    const job = await context.db.query.projectJob.findFirst({
      columns: { id: true, status: true, timing: true },
      where: { id: id.output, projectId: params.projectId },
    });
    if (!job) return json({ error: "Job not found" }, 404);
    if (!["succeeded", "failed"].includes(job.status)) {
      const live = await (
        await buildsFor(params.projectId)
      )
        .get(params.projectId, id.output)
        .catch(() => null);
      if (!live || !["succeeded", "failed"].includes(live.status))
        return json({ error: "Job not found" }, 404);
    }
    const parsedBody = await readJsonBody(request, previewTimingSchema);
    if (!parsedBody.ok) return json({ error: "Invalid preview timing" }, 400);
    const body = parsedBody.data;
    // Persist the first report for the Logs timeline. Pruned or older jobs
    // have no timeline to extend.
    await recordPreviewTiming(context.db, params.projectId, id.output, body);
    console.info({
      ...parseJobTimeline(job.timing).compiler,
      ...body,
      telemetryVersion: 1,
      event: "compile_preview",
      jobId: id.output,
      source: "browser",
    });
    return new Response(null, { status: 204, headers: noStore });
  },
  GET: async ({ request, params, context }: CompileArgs) => {
    const url = new URL(request.url);
    if (
      url.searchParams.get("events") === "1" &&
      !url.searchParams.has("history") &&
      !url.searchParams.has("job") &&
      !url.searchParams.has("file")
    ) {
      // Like /api/collaboration, the coordinator checks project access once,
      // when it accepts a socket. Anything else is checked here first, so
      // someone without access learns only that there is no project.
      const upgrade =
        request.headers.get("Upgrade")?.toLowerCase() === "websocket" &&
        url.origin === request.headers.get("Origin");
      const principal = upgrade
        ? await resolveAuthorizedPrincipal(request, params.projectId, context)
        : await checkProject(request, params.projectId, context);
      if (principal instanceof Response) return principal;
      return openEvents(request, params.projectId, url, principal.userId);
    }
    const denied = await checkProject(request, params.projectId, context);
    if (denied instanceof Response) return denied;
    if (url.searchParams.get("history") === "1")
      return compileHistory(context.db, params.projectId, url);
    if (url.searchParams.has("job"))
      return readJob({ request, params, context }, url, denied.userId);
    return readProjectBuild(request, params.projectId, url);
  },
};

async function compileHistory(db: Db, projectId: string, url: URL) {
  const session = url.searchParams.has(sessionHistoryParam)
    ? v.safeParse(
        sessionElapsedSchema,
        url.searchParams.get(sessionHistoryParam),
      )
    : null;
  if (session && !session.success)
    return json({ error: "Invalid session" }, 400);
  const since = session
    ? new Date(Date.now() - session.output - sessionClockSlackMs)
    : null;
  const limit = since ? sessionHistoryLimit : compileHistoryLimit;
  const jobs = await db
    .select({
      id: projectJob.id,
      status: projectJob.status,
      error: projectJob.error,
      createdAt: projectJob.createdAt,
      startedAt: projectJob.startedAt,
      finishedAt: projectJob.finishedAt,
      timing: projectJob.timing,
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
  return json({
    jobs: jobs.slice(0, limit),
    truncated: jobs.length > limit,
  });
}

async function readProjectBuild(request: Request, projectId: string, url: URL) {
  try {
    const file = url.searchParams.get("file");
    if (file !== null) {
      const version = url.searchParams.get("version") ?? undefined;
      const contentType = file.endsWith(".pdf")
        ? "application/pdf"
        : file.endsWith(".log")
          ? "text/plain; charset=utf-8"
          : "application/octet-stream";
      const baseHeaders = {
        "Content-Type": contentType,
        "Cache-Control": version ? immutableArtifact : "no-store",
        "X-Content-Type-Options": "nosniff",
      };
      // A version names a saved output, which storage serves directly with
      // Content-Length, ETag, and Range pass-through. Without one, the
      // coordinator knows which output is the latest.
      if (file && version !== undefined) {
        const object = await readBuildFileObject(projectId, version, {
          path: file,
          range: request.headers.has("Range") ? request.headers : undefined,
        });
        return object
          ? buildFileResponse(object, baseHeaders, request.headers)
          : json({ error: "Build file not found" }, 404);
      }
      const body =
        file && (await (await buildsFor(projectId)).file(projectId, file));
      return body
        ? new Response(body, { headers: baseHeaders })
        : json({ error: "Build file not found" }, 404);
    }
    return json(await (await buildsFor(projectId)).snapshot(projectId));
  } catch {
    return json({ error: "Project coordinator unavailable" }, 502);
  }
}

async function openEvents(
  request: Request,
  projectId: string,
  url: URL,
  userId: string,
) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    return new Response("WebSocket required", { status: 426 });
  if (url.origin !== request.headers.get("Origin"))
    return new Response("Invalid origin", { status: 403 });
  try {
    return await connectBuilds(projectId, userId);
  } catch {
    return json({ error: "Project coordinator unavailable" }, 502);
  }
}

async function readPreview(
  request: Request,
  projectId: string,
  id: string,
  userId: string,
) {
  const response = await previewBuild(
    projectId,
    id,
    userId,
    AbortSignal.any([request.signal, AbortSignal.timeout(10 * 60_000)]),
  );
  if (!response.ok) return response;
  if (response.headers.get("Content-Type") !== "application/pdf")
    throw new Error("Invalid compiler PDF stream");
  return new Response(response.body, {
    headers: {
      ...noStore,
      "Content-Type": "application/pdf",
      "X-Accel-Buffering": "no",
    },
  });
}

async function readArtifact(
  request: Request,
  projectId: string,
  job: Pick<typeof projectJob.$inferSelect, "id" | "status" | "objectKey">,
) {
  const baseHeaders = {
    "Cache-Control": immutableArtifact,
    "Content-Type": "application/pdf",
  };
  // Postgres names a finished build's PDF, so storage serves it directly. Until
  // the coordinator's result reaches Postgres, the coordinator serves it.
  if (job.status === "succeeded") {
    const object =
      job.objectKey &&
      (await readBuildFileObject(projectId, job.objectKey, {
        range: request.headers.has("Range") ? request.headers : undefined,
      }));
    return object
      ? buildFileResponse(object, baseHeaders, request.headers)
      : json({ error: "PDF not found" }, 404);
  }
  const body = await (await buildsFor(projectId)).artifact(projectId, job.id);
  return body
    ? new Response(body, { headers: baseHeaders })
    : json({ error: "PDF not found" }, 404);
}

async function readJob(
  { request, params: { projectId }, context: { db } }: CompileArgs,
  url: URL,
  userId: string,
) {
  const parsedId = v.safeParse(idSchema, url.searchParams.get("job"));
  if (!parsedId.success) return json({ error: "Job not found" }, 404);
  const id = parsedId.output;
  const where = { id, projectId };
  const mode =
    url.searchParams.get("log") === "1"
      ? "log"
      : url.searchParams.get("preview") === "pdf"
        ? "preview"
        : url.searchParams.get("artifact") === "pdf"
          ? "artifact"
          : "status";
  // Each mode reads only its own columns: log and diagnostics can be large.
  if (mode === "log") {
    const job = await db.query.projectJob.findFirst({
      columns: { status: true, log: true },
      where,
    });
    return job
      ? json({ id, status: job.status, log: job.log ?? "" })
      : json({ error: "Job not found" }, 404);
  }
  try {
    if (mode === "preview") {
      const job = await db.query.projectJob.findFirst({
        columns: { id: true },
        where,
      });
      return job
        ? await readPreview(request, projectId, id, userId)
        : json({ error: "Job not found" }, 404);
    }
    if (mode === "artifact") {
      const job = await db.query.projectJob.findFirst({
        columns: { id: true, status: true, objectKey: true },
        where,
      });
      if (!job) return json({ error: "Job not found" }, 404);
      return job.status !== "failed"
        ? await readArtifact(request, projectId, job)
        : json({ error: "PDF not found" }, 404);
    }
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
      where,
    });
    if (!job) return json({ error: "Job not found" }, 404);
    return await readJobStatus(db, projectId, job);
  } catch (error) {
    console.error("Compile status or artifact fetch failed", {
      jobId: id,
      error,
    });
    return json({ error: "Compilation service failed" }, 502);
  }
}

function artifactUrl(projectId: string, id: string) {
  return `/api/compile/${projectId}?job=${id}&artifact=pdf`;
}

// What the compiler read in the build's whole log. Builds from before it did
// that have none, which is not the same as no diagnostics.
function storedDiagnostics(
  job: Pick<
    typeof projectJob.$inferSelect,
    "diagnostics" | "omittedDiagnostics"
  >,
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

async function readJobStatus(
  db: Db,
  projectId: string,
  job: Pick<
    typeof projectJob.$inferSelect,
    | "id"
    | "status"
    | "log"
    | "diagnostics"
    | "omittedDiagnostics"
    | "error"
    | "sizeBytes"
    | "createdAt"
  >,
) {
  const { id } = job;
  if (job.status === "succeeded") {
    return json({
      id,
      status: "succeeded",
      log: job.log ?? "",
      ...storedDiagnostics(job),
      sizeBytes: Number(job.sizeBytes),
      artifactUrl: artifactUrl(projectId, id),
    });
  }
  if (job.status === "failed") {
    return json({
      id,
      status: "failed",
      error: job.error ?? "Compilation failed",
      log: job.log ?? "",
      ...storedDiagnostics(job),
    });
  }

  const result = await (await buildsFor(projectId)).get(projectId, id);
  const retry = { ...noStore, "Retry-After": "1" };
  if (!result) {
    if (Date.now() - job.createdAt.getTime() < 30_000)
      return json({ id, status: "queued" }, 200, retry);
    const error = "The compiler did not receive this job. Try again.";
    await reconcileProjectJob(db, projectId, { id, status: "failed", error });
    return json({ id, status: "failed", error, log: "" });
  }
  if (result.status === "queued" || result.status === "running") {
    if (result.status === "running" && job.status === "queued")
      await reconcileProjectJob(db, projectId, result);
    return json(result, 200, retry);
  }
  await reconcileProjectJob(db, projectId, result);
  return json(
    result.status === "succeeded"
      ? { ...result, artifactUrl: artifactUrl(projectId, id) }
      : result,
  );
}
