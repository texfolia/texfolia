import * as v from "valibot";

import { compileLimitMessage } from "~/lib/billing/plan-limit-messages";
import {
  compileArchiveType,
  compileHeaders,
  type CompileJob,
  type CompileSource,
  encodeCompileHeaders,
  type InlineCompileJob,
  type PrewarmJob,
  readCompilePlacement,
  readCompileRejection,
  readCompileResponse,
} from "~/lib/builds/compiler-protocol";
import type { CompileEngine } from "~/lib/compile/engines";
import {
  type EngineTiming,
  engineTimingSchema,
  unknownEngineTiming,
} from "~/lib/compile/telemetry-schema";
import { env as serverEnv } from "~/server-env";

import { pdfPath } from "../../lib/builds/artifacts";
import type {
  BuildInput,
  InlineBuildInput,
} from "../../lib/builds/build-input";
import { compilePolicy } from "../../lib/builds/limits";
import { LivePdf } from "../../lib/builds/live-pdf";
import { type Engine, EngineError, HttpError } from "../../lib/builds/types";

export function parseEngineTiming(
  value: string | null | undefined,
): EngineTiming {
  let decoded: unknown = null;
  try {
    decoded = JSON.parse(value ?? "null");
  } catch {
    decoded = null;
  }
  const parsed = v.safeParse(engineTimingSchema, decoded);
  return parsed.success ? parsed.output : unknownEngineTiming;
}

export function emitCompileEvent(
  event: {
    event: "compile_engine_request" | "compile_backend";
    jobId: string;
  } & Record<string, unknown>,
) {
  console.info({ ...event, telemetryVersion: 1 });
}

export type FetchCompiler = (
  path: string,
  init: RequestInit,
) => Promise<Response>;

// The default token from apps/compiler/.env.example.
const localCompilerToken = "local_compiler_token";
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type CompilerTarget = { url: URL; token: string };

function parseCompilerUrl(
  raw: string,
  env: Record<string, string | undefined>,
): CompilerTarget {
  const url = new URL(raw);
  const loopback = loopbackHosts.has(url.hostname);
  // The token must never cross a network in the clear.
  if (url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
    throw new Error(
      "COMPILER_URL must use https unless it is a loopback address",
    );
  const token =
    env.COMPILER_TOKEN ?? (loopback ? localCompilerToken : undefined);
  if (!token) throw new Error("Set COMPILER_TOKEN to the compiler's token");
  return { url, token };
}

/**
 * All configured compiler targets from COMPILER_URL (single URL or
 * comma-separated list for multi-instance consistent-hash routing).
 */
export function compilerTargets(
  env: Record<string, string | undefined> = serverEnv,
  development = Boolean(import.meta.env?.DEV),
): CompilerTarget[] {
  const raw = env.COMPILER_URL ?? (development ? "http://localhost:8080" : "");
  const entries = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length === 0)
    throw new Error("Set COMPILER_URL to the compiler service");
  return entries.map((entry) => parseCompilerUrl(entry, env));
}

/** Where the compiler service listens, from COMPILER_URL and COMPILER_TOKEN. */
export function compilerTarget(
  env: Record<string, string | undefined> = serverEnv,
  development = Boolean(import.meta.env?.DEV),
): CompilerTarget {
  return compilerTargets(env, development)[0]!;
}

// 64-bit FNV-1a hash for deterministic Rendezvous (HRW) consistent hashing.
function rendezvousWeight(projectId: string, origin: string): bigint {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  const input = `${projectId}\0${origin}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash;
}

/**
 * Ranks compiler targets by Rendezvous (Highest Random Weight) consistent hash
 * of `projectId` so repeat builds hit the same warm instance while minimizing
 * remapping when instances are added or removed.
 */
export function rankCompilerTargets<T extends { url: URL }>(
  projectId: string,
  targets: readonly T[],
): T[] {
  if (targets.length <= 1) return [...targets];
  return [...targets]
    .map((target) => ({
      target,
      weight: rendezvousWeight(projectId, target.url.origin),
    }))
    .sort((a, b) => (a.weight > b.weight ? -1 : a.weight < b.weight ? 1 : 0))
    .map(({ target }) => target);
}

// Extract cookie name=value pairs from Set-Cookie headers (e.g. Cloud Run's GAESA).
function extractAffinityCookies(headers: Headers): Map<string, string> {
  const cookies = new Map<string, string>();
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] })
    .getSetCookie;
  const values =
    typeof getSetCookie === "function"
      ? getSetCookie.call(headers)
      : headers.get("set-cookie")
        ? [headers.get("set-cookie")!]
        : [];
  for (const raw of values) {
    const pair = raw.split(";")[0]?.trim();
    if (!pair) continue;
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (name && value) cookies.set(name, value);
  }
  return cookies;
}

function formatCookieHeader(cookies: Map<string, string>): string | null {
  if (cookies.size === 0) return null;
  return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

/** Calls the compiler service. */
export async function fetchCompiler(
  path: string,
  init: RequestInit,
  target = compilerTarget(),
) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${target.token}`);
  const response = await fetch(new URL(path, target.url), {
    ...init,
    headers,
    redirect: "manual",
  });
  if (response.status >= 300 && response.status < 400)
    throw new Error("Compiler returned an unexpected redirect");
  return response;
}

/** Where a sticky transport keeps its cookies, as JSON, between instances. */
export type CompilerCookieStore = {
  load(): string | null;
  save(value: string): void;
};

const cookieJarSchema = v.record(v.string(), v.record(v.string(), v.string()));

function loadCookies(store?: CompilerCookieStore) {
  const jars = new Map<string, Map<string, string>>();
  let decoded: unknown = null;
  try {
    decoded = JSON.parse(store?.load() ?? "null");
  } catch {
    decoded = null;
  }
  const parsed = v.safeParse(cookieJarSchema, decoded);
  if (!parsed.success) return jars;
  for (const [origin, cookies] of Object.entries(parsed.output))
    jars.set(origin, new Map(Object.entries(cookies)));
  return jars;
}

function serializeCookies(jars: Map<string, Map<string, string>>) {
  return JSON.stringify(
    Object.fromEntries(
      [...jars].map(([origin, jar]) => [origin, Object.fromEntries(jar)]),
    ),
  );
}

/**
 * Per-project sticky compiler transport. Routes requests by consistent hash of
 * `projectId` across multiple targets (with fallback on 503 or network error),
 * forwards `X-Compile-Affinity`, and preserves Cloud Run's `GAESA` session
 * affinity cookie across pre-warm, compile, and cancel calls. `cookies` keeps
 * that cookie where it outlives the caller, such as a Durable Object that
 * hibernates between builds.
 */
export function createStickyCompilerFetch(options: {
  projectId: string;
  targets?: () => readonly CompilerTarget[];
  transport?: (
    path: string,
    init: RequestInit,
    target: CompilerTarget,
  ) => Promise<Response>;
  cookies?: CompilerCookieStore;
}): FetchCompiler {
  const resolveTargets = options.targets ?? (() => compilerTargets());
  const transport = options.transport ?? fetchCompiler;
  const cookiesByOrigin = loadCookies(options.cookies);
  let savedCookies = serializeCookies(cookiesByOrigin);
  function persistCookies() {
    const next = serializeCookies(cookiesByOrigin);
    if (next === savedCookies) return;
    savedCookies = next;
    try {
      options.cookies?.save(next);
    } catch (error) {
      console.warn("Saving compiler affinity cookies failed", { error });
    }
  }
  const activeTargetByCompileId = new Map<string, CompilerTarget>();

  function withStickyHeaders(init: RequestInit, origin: string): RequestInit {
    const headers = new Headers(init.headers);
    headers.set(compileHeaders.affinity, options.projectId);
    const jar = cookiesByOrigin.get(origin);
    const cookieHeader = jar ? formatCookieHeader(jar) : null;
    if (cookieHeader && !headers.has("Cookie")) {
      headers.set("Cookie", cookieHeader);
    }
    return { ...init, headers };
  }

  function rememberCookies(origin: string, response: Response) {
    const incoming = extractAffinityCookies(response.headers);
    if (incoming.size === 0) return;
    const jar = cookiesByOrigin.get(origin) ?? new Map<string, string>();
    for (const [k, v] of incoming) jar.set(k, v);
    cookiesByOrigin.set(origin, jar);
    persistCookies();
  }

  return async (path, init) => {
    const cancelMatch =
      init.method === "DELETE"
        ? /^\/compilations\/([^/?#]+)$/.exec(path)
        : null;
    if (cancelMatch) {
      const compileId = cancelMatch[1]!;
      const pinned = activeTargetByCompileId.get(compileId);
      activeTargetByCompileId.delete(compileId);
      if (pinned) {
        return transport(
          path,
          withStickyHeaders(init, pinned.url.origin),
          pinned,
        );
      }
    }

    const ranked = rankCompilerTargets(options.projectId, resolveTargets());
    const compileId = new Headers(init.headers).get(compileHeaders.id);
    let lastError: unknown;
    let lastResponse: Response | undefined;

    for (let i = 0; i < ranked.length; i++) {
      const target = ranked[i]!;
      const origin = target.url.origin;
      const isLast = i === ranked.length - 1;
      if (compileId) activeTargetByCompileId.set(compileId, target);
      try {
        const response = await transport(
          path,
          withStickyHeaders(init, origin),
          target,
        );
        if (response.status === 503) {
          cookiesByOrigin.delete(origin);
          persistCookies();
          if (!isLast) {
            await response.body?.cancel();
            lastResponse = response;
            continue;
          }
        } else {
          rememberCookies(origin, response);
        }
        return response;
      } catch (error) {
        cookiesByOrigin.delete(origin);
        persistCookies();
        lastError = error;
        if (isLast || init.signal?.aborted) throw error;
      }
    }
    if (lastResponse) return lastResponse;
    throw lastError ?? new Error("No compiler targets available");
  };
}

const prewarmTimeoutMs = 15_000;

/**
 * Sends a single best-effort pre-warm request to hydrate a slot's source blobs
 * and build cache on workspace open. Never throws; compilation works without it.
 */
export async function prewarmCompiler(options: {
  projectId: string;
  engine?: CompileEngine;
  mainFile?: string;
  sources: CompileSource[];
  fetch: FetchCompiler;
  timeoutMs?: number;
}): Promise<boolean> {
  const payload: PrewarmJob = {
    projectId: options.projectId,
    ...(options.engine ? { engine: options.engine } : {}),
    ...(options.engine && options.mainFile
      ? { mainFile: options.mainFile }
      : {}),
    sources: options.sources,
  };
  try {
    const response = await options.fetch("/prewarm", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [compileHeaders.affinity]: options.projectId,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? prewarmTimeoutMs),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

// Waiting for a slot, reading the project from storage, and saving outputs.
const requestMarginMs = 180_000;
const cancelTimeoutMs = 10_000;

export function createCompilerEngine(options: {
  projectId: string;
  fetch: FetchCompiler;
  pause?: (ms: number) => Promise<void>;
}): Engine<BuildInput | InlineBuildInput> {
  const pause =
    options.pause ??
    ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  async function send(
    job: CompileJob | InlineCompileJob,
    id: string,
    context: Parameters<Engine>[1],
    timeoutMs: number,
  ) {
    const request = new AbortController();
    let cancellation: Promise<void> | undefined;
    const cancel = () => {
      // Stop the compile first, so a cancelled build never holds a slot while
      // its caller has already moved on.
      cancellation = options
        .fetch(`/compilations/${id}`, {
          method: "DELETE",
          signal: AbortSignal.timeout(cancelTimeoutMs),
        })
        .then(
          (response) => response.body?.cancel(),
          (error: unknown) =>
            console.warn("Compile cancellation failed", { id, error }),
        )
        .finally(() => request.abort());
    };
    context.signal?.addEventListener("abort", cancel, { once: true });
    if (context.signal?.aborted) cancel();
    const finish = async () => {
      context.signal?.removeEventListener("abort", cancel);
      await cancellation;
    };
    try {
      const response = await options.fetch("/compile", {
        method: "POST",
        headers: {
          ...encodeCompileHeaders({
            id,
            timeoutMs,
            priority: compilePolicy(context.plan).priority,
          }),
          [compileHeaders.affinity]: options.projectId,
        },
        body: JSON.stringify(job),
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(timeoutMs + requestMarginMs),
        ]),
      });
      return { response, finish };
    } catch (error) {
      await finish();
      throw error;
    }
  }

  return async (input, context) => {
    const started = performance.now();
    const policy = compilePolicy(context.plan);
    const timeoutMs = Math.max(
      1,
      Math.min(context.timeoutMs ?? Infinity, policy.timeoutMs),
    );
    let timing = unknownEngineTiming;
    const target = {
      projectId: options.projectId,
      engine: input.engine,
      mainFile: input.mainFile,
    };
    const inline = "inlineSources" in input;
    const job: CompileJob | InlineCompileJob = inline
      ? { ...target, inlineSources: input.inlineSources }
      : {
          ...target,
          ...(context.clean ? { clean: true } : {}),
          ...(context.fast && !context.clean ? { fast: true } : {}),
          sources: input.sources,
          ...(context.sourceDateEpoch !== undefined
            ? { sourceDateEpoch: context.sourceDateEpoch }
            : {}),
        };
    try {
      context.signal?.throwIfAborted();
      if (policy.yieldMs) await pause(policy.yieldMs);
      context.signal?.throwIfAborted();
      // The ID also names the folder the compiler saves outputs in.
      let id = crypto.randomUUID();
      let attempt = await send(job, id, context, timeoutMs);
      // A busy compiler gets one more try.
      if (attempt.response.status === 503) {
        const rejection = await readCompileRejection(attempt.response);
        await attempt.finish();
        context.signal?.throwIfAborted();
        if (rejection?.code !== "unavailable")
          throw new Error(
            rejection?.error ?? `Compiler returned ${attempt.response.status}`,
          );
        id = crypto.randomUUID();
        attempt = await send(job, id, context, timeoutMs);
      }
      const { response, finish } = attempt;
      try {
        const placement = readCompilePlacement(response.headers);
        timing = {
          ...parseEngineTiming(response.headers.get(compileHeaders.timing)),
          ...(placement
            ? {
                containerStartMs: placement.waitMs,
                prewarmed: placement.outcome === "spare",
              }
            : {}),
        };
        if (context.signal?.aborted) {
          await response.body?.cancel();
          context.signal.throwIfAborted();
        }
        const contentType = response.headers.get("Content-Type");
        if (
          inline &&
          response.body &&
          contentType?.startsWith("text/plain") &&
          (response.status === 408 || response.status === 422)
        ) {
          const exitCode = Number(
            response.headers.get(compileHeaders.exitCode) ?? Number.NaN,
          );
          throw new HttpError(
            response.status,
            response.status === 408
              ? "Compilation timed out"
              : "LaTeX compilation failed",
            "",
            timing,
            undefined,
            [],
            undefined,
            {
              rawLog: response.body,
              exitCode: Number.isInteger(exitCode) ? exitCode : undefined,
            },
          );
        }
        if (!response.body || !contentType?.startsWith(compileArchiveType)) {
          const rejection = await readCompileRejection(response);
          if (response.status === 400)
            throw new HttpError(
              400,
              rejection?.error ?? "Invalid compile",
              "",
              timing,
            );
          throw new Error(
            rejection?.error ?? `Compiler returned ${response.status}`,
          );
        }
        let sizeBytes = 0;
        const pdfKey = `projects/${options.projectId}/builds/${id}/${pdfPath(input.mainFile)}`;
        const result = await readCompileResponse(
          response.body,
          (size) => {
            sizeBytes = size;
            timing = { ...timing, firstPdfByteMs: performance.now() - started };
            const pdf = new LivePdf();
            context.onPdf?.(pdf);
            return {
              write: (bytes) => pdf.write(bytes),
              close: () => pdf.complete(),
              abort: (cause) => pdf.fail(cause),
            };
          },
          inline,
        );
        // Compilers send timing in result.json now, older ones in a header.
        if (result.timing) timing = { ...timing, ...result.timing };
        context.signal?.throwIfAborted();
        if (result.pdf === undefined) {
          throw new HttpError(
            response.status,
            response.status === 408
              ? compileLimitMessage(
                  result.error ?? "Compilation timed out.",
                  context.plan === "unknown" ? "free" : context.plan,
                )
              : (result.error ?? "LaTeX compilation failed"),
            result.log,
            timing,
            undefined,
            result.files,
            {
              diagnostics: result.diagnostics,
              omittedDiagnostics: result.omittedDiagnostics,
            },
            inline ? { exitCode: result.exitCode } : undefined,
          );
        }
        if (
          result.pdf !== pdfPath(input.mainFile) ||
          (inline
            ? result.exitCode !== 0
            : !result.files.some((file) => file.key === pdfKey))
        ) {
          throw new Error("Compiler returned an unexpected PDF");
        }
        const passMode = result.passMode ?? timing.passMode;
        const needsConvergence =
          result.needsConvergence ?? timing.needsConvergence ?? false;
        return {
          sizeBytes,
          log: result.log,
          diagnostics: result.diagnostics,
          omittedDiagnostics: result.omittedDiagnostics,
          timing: {
            ...timing,
            ...(passMode ? { passMode } : {}),
            ...(needsConvergence ? { needsConvergence } : {}),
          },
          passMode,
          needsConvergence,
          ...(result.pdfSha256 ? { pdfSha256: result.pdfSha256 } : {}),
          files: result.files,
        };
      } finally {
        await finish();
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new EngineError(error, timing);
    } finally {
      emitCompileEvent({
        event: "compile_engine_request",
        jobId: context.jobId,
        projectId: options.projectId,
        attempt: context.attempt,
        plan: context.plan,
        ...timing,
        engineRequestMs: performance.now() - started,
      });
    }
  };
}
