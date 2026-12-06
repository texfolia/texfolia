import {
  type EngineTiming,
  engineTimingSchema,
  unknownEngineTiming,
} from "@texfolia/contracts";
import {
  compileArchiveType,
  compileHeaders,
  type CompileJob,
  encodeCompileHeaders,
  readCompilePlacement,
  readCompileRejection,
  readCompileResponse,
} from "@texfolia/contracts/compiler";
import * as v from "valibot";

import { compileLimitMessage } from "#/lib/billing/plan-limit-messages";

import { pdfPath } from "./artifacts";
import { compilePolicy } from "./limits";
import { LivePdf } from "./live-pdf";
import { type Engine, EngineError, HttpError, type ObjectStore } from "./types";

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

/** Where the compiler service listens, from COMPILER_URL and COMPILER_TOKEN. */
export function compilerTarget(
  env: Record<string, string | undefined> = process.env,
  development = Boolean(import.meta.env?.DEV),
) {
  const raw = env.COMPILER_URL ?? (development ? "http://localhost:8080" : "");
  if (!raw) throw new Error("Set COMPILER_URL to the compiler service");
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

// Waiting for a slot, reading the project from storage, and saving outputs.
const requestMarginMs = 180_000;
const cancelTimeoutMs = 10_000;

/**
 * Runs builds of one project on the compiler, which reads the project's saved
 * sources and saves every output itself. The PDF also streams back, so a
 * viewer can follow it as it arrives.
 */
export function createCompilerEngine(options: {
  projectId: string;
  store: Pick<ObjectStore, "open">;
  fetch: FetchCompiler;
  pause?: (ms: number) => Promise<void>;
}): Engine {
  const pause =
    options.pause ??
    ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  async function send(
    job: CompileJob,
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
        headers: encodeCompileHeaders({
          id,
          timeoutMs,
          priority: compilePolicy(context.plan).priority,
        }),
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
    const job: CompileJob = {
      projectId: options.projectId,
      engine: input.engine,
      mainFile: input.mainFile,
      ...(context.clean ? { clean: true } : {}),
      ...(context.fast && !context.clean ? { fast: true } : {}),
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
        if (
          !response.body ||
          !response.headers.get("Content-Type")?.startsWith(compileArchiveType)
        ) {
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
        const saved = Promise.withResolvers<void>();
        // Only a PDF that arrived waits on this.
        saved.promise.catch(() => {});
        const pdfKey = `projects/${options.projectId}/builds/${id}/${pdfPath(input.mainFile)}`;
        let result;
        try {
          result = await readCompileResponse(response.body, (size) => {
            sizeBytes = size;
            timing = { ...timing, firstPdfByteMs: performance.now() - started };
            // A viewer that falls behind reads the copy the compiler saves.
            const pdf = new LivePdf(
              async (offset) =>
                (await options.store.open(pdfKey, offset))?.body ?? null,
            );
            context.onPdf?.(pdf);
            return {
              write: (bytes) => pdf.write(bytes),
              close: () => pdf.complete(saved.promise),
              abort: (cause) => pdf.fail(cause),
            };
          });
        } catch (error) {
          saved.reject(error);
          throw error;
        }
        context.signal?.throwIfAborted();
        if (result.pdf === undefined) {
          saved.reject(new Error("The build has no PDF"));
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
          );
        }
        // The result comes only once every output is saved.
        if (
          result.pdf !== pdfPath(input.mainFile) ||
          !result.files.some((file) => file.key === pdfKey)
        ) {
          saved.reject(new Error("Compiler returned an unexpected PDF"));
          throw new Error("Compiler returned an unexpected PDF");
        }
        saved.resolve();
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
