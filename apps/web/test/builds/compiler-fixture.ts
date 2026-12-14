import assert from "node:assert/strict";

import * as v from "valibot";

import { logPath, pdfPath } from "~/features/builds/artifacts";
import {
  compileHeaders,
  type CompileJob,
  compileJobSchema,
  type CompileOptions,
  compileOptionsSchema,
  type PrewarmJob,
  prewarmJobSchema,
  type SavedOutput,
  writeArchive,
} from "~/features/builds/compiler-protocol";

const encode = (value: string | Uint8Array) =>
  typeof value === "string" ? new TextEncoder().encode(value) : value;

export type FixtureRequest = { options: CompileOptions; job: CompileJob };
export type FixtureOutput = {
  status?: 200 | 408 | 413 | 422;
  error?: string;
  pdf?: string | Uint8Array;
  log?: string;
  // What the compiler read in the whole log, as it puts it in the result.
  diagnostics?: unknown[];
  omittedDiagnostics?: Record<string, number>;
  files?: Record<string, string | Uint8Array>;
  timing?: Record<string, unknown>;
  // Send timing in the X-Compile-Timing header, as compilers before
  // result.json carried it did.
  timingHeader?: boolean;
};

/** Where the fixture saves outputs: the artifacts bucket the app reads. */
export type FixtureStorage = (key: string, bytes: Uint8Array) => Promise<void>;

/**
 * A compile response in the wire's own format. Like the compiler, it saves
 * every output under the compile's ID before it sends the result.
 */
export async function fixtureResponse(
  request: FixtureRequest,
  output: FixtureOutput,
  save: FixtureStorage,
  headers: Record<string, string> = {},
) {
  const folder = `projects/${request.job.projectId}/builds/${request.options.id}/`;
  const outputs = new Map<string, Uint8Array>(
    Object.entries(output.files ?? {}).map(([path, content]) => [
      path,
      encode(content),
    ]),
  );
  if (output.pdf !== undefined)
    outputs.set(pdfPath(request.job.mainFile), encode(output.pdf));
  if (!outputs.has(logPath(request.job.mainFile)))
    outputs.set(logPath(request.job.mainFile), encode(output.log ?? ""));
  const timing = output.timing ?? {
    engine: request.job.engine,
    temperature: "warm",
    inputPrepMs: 1,
    compileMs: 1,
    outputMs: 1,
  };
  const files: SavedOutput[] = [];
  for (const [path, content] of outputs) {
    await save(folder + path, content);
    files.push({ path, key: folder + path, sizeBytes: content.byteLength });
  }
  const entries: [string, Uint8Array][] = [];
  if (output.pdf !== undefined)
    entries.push(["output.pdf", encode(output.pdf)]);
  entries.push([
    "result.json",
    encode(
      JSON.stringify({
        log: output.log ?? "",
        diagnostics: output.diagnostics ?? [],
        ...(output.omittedDiagnostics
          ? { omittedDiagnostics: output.omittedDiagnostics }
          : {}),
        files,
        ...(output.error === undefined ? {} : { error: output.error }),
        ...(output.pdf === undefined
          ? {}
          : { pdf: pdfPath(request.job.mainFile) }),
        ...(output.timingHeader ? {} : { timing }),
      }),
    ),
  ]);
  return new Response(
    writeArchive(
      entries.map(([name, content]) => ({
        name,
        size: content.length,
        content,
      })),
    ).body,
    {
      status: output.status ?? (output.pdf === undefined ? 422 : 200),
      headers: {
        "Content-Type": "application/x-tar",
        ...(output.timingHeader
          ? { [compileHeaders.timing]: JSON.stringify(timing) }
          : {}),
        ...headers,
      },
    },
  );
}

/**
 * The compiler's HTTP surface over a fixture engine. Like the compiler, it
 * reads nothing from the request but the job, and saves outputs to `save`.
 */
export function createCompilerFixture(
  compile: (
    request: FixtureRequest,
  ) => Promise<FixtureOutput | Response> | FixtureOutput | Response,
  save: FixtureStorage,
) {
  const cancelled: string[] = [];
  const requests: FixtureRequest[] = [];
  const prewarms: PrewarmJob[] = [];
  const held = new Set<string>();
  return {
    requests,
    prewarms,
    cancelled,
    /** Forgets which projects it held, as a restart or a deploy does. */
    restart() {
      held.clear();
    },
    async fetch(path: string, init: RequestInit = {}): Promise<Response> {
      const { pathname } = new URL(path, "http://compiler");
      if (init.method === "DELETE") {
        cancelled.push(pathname.split("/").at(-1) ?? "");
        return new Response(null, { status: 204 });
      }
      if (pathname === "/prewarm") {
        const job = v.parse(
          prewarmJobSchema,
          await new Request("http://compiler/prewarm", init).json(),
        );
        prewarms.push(job);
        held.add(job.projectId);
        return new Response(null, { status: 204 });
      }
      assert.equal(pathname, "/compile");
      const request = new Request("http://compiler/compile", init);
      const options = v.parse(compileOptionsSchema, {
        id: request.headers.get(compileHeaders.id),
        timeoutMs: request.headers.get(compileHeaders.timeoutMs),
        priority: request.headers.get(compileHeaders.priority),
      });
      const job = v.parse(compileJobSchema, await request.json());
      const parsed = { options, job };
      requests.push(parsed);
      const outcome = held.has(job.projectId) ? "affinity" : "spare";
      held.add(job.projectId);
      const output = await compile(parsed);
      const placement = JSON.stringify({
        container: "compiler.0",
        outcome,
        waitMs: 1,
      });
      if (!(output instanceof Response))
        return fixtureResponse(parsed, output, save, {
          [compileHeaders.placement]: placement,
        });
      const headers = new Headers(output.headers);
      headers.set(compileHeaders.placement, placement);
      return new Response(output.body, { status: output.status, headers });
    },
  };
}

/**
 * Serves a compiler on a loopback port and returns the bindings that point
 * the app at it, the way COMPILER_URL and COMPILER_TOKEN do in production.
 */
export function serveCompiler(
  handle: (request: Request) => Response | Promise<Response>,
) {
  const token = crypto.randomUUID();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch: (request) =>
      request.headers.get("Authorization") === `Bearer ${token}`
        ? handle(request)
        : Response.json(
            { error: "Unauthorized", code: "invalid" },
            { status: 401 },
          ),
  });
  return {
    bindings: { COMPILER_URL: server.url.origin, COMPILER_TOKEN: token },
    stop: () => server.stop(true),
  };
}
