import { expect, test } from "bun:test";

import {
  createCompilerFixture,
  type FixtureOutput,
  type FixtureRequest,
  fixtureResponse,
} from "../../../test/builds/compiler-fixture";
import { memoryStore, type StoredObject } from "../../../test/builds/stores";
import type { BuildInput } from "./build-input";
import {
  compilerTarget,
  createCompilerEngine,
  fetchCompiler,
} from "./compiler";
import type { LivePdf } from "./live-pdf";
import { EngineError, HttpError } from "./types";
import type { Engine } from "./types";

const projectId = crypto.randomUUID();
const input: BuildInput = {
  engine: "pdflatex",
  mainFile: "main.tex",
  version: "v1",
};

function harness(
  compile: (
    request: FixtureRequest,
  ) => FixtureOutput | Response | Promise<FixtureOutput | Response> = () => ({
    pdf: "%PDF",
    log: "ok",
  }),
) {
  const objects = new Map<string, StoredObject>();
  const store = memoryStore(objects);
  const save = async (key: string, bytes: Uint8Array) => {
    await store.create(key, bytes);
  };
  const compiler = createCompilerFixture(compile, save);
  const pauses: number[] = [];
  const engine = createCompilerEngine({
    projectId,
    store,
    fetch: (path, init) => compiler.fetch(path, init),
    pause: async (ms) => void pauses.push(ms),
  });
  const run = async (
    context: Partial<Parameters<Engine>[1]> = {},
    build: Partial<BuildInput> = {},
  ) => {
    let pdf: LivePdf | undefined;
    const output = await engine(
      { ...input, ...build },
      {
        jobId: crypto.randomUUID(),
        plan: "free",
        attempt: 1,
        onPdf: (live) => {
          pdf = live;
        },
        ...context,
      },
    );
    return {
      ...output,
      pdf: pdf ? await new Response(pdf.read()).text() : undefined,
    };
  };
  return { compiler, objects, pauses, run, save };
}

test("the compiler gets a job naming the saved project, and reports where it ran", async () => {
  const { compiler, run } = harness();
  const first = await run();
  await run({ clean: true }, { engine: "xelatex", mainFile: "paper/a.tex" });
  expect(compiler.requests.map(({ job }) => job)).toEqual([
    { projectId, engine: "pdflatex", mainFile: "main.tex" },
    { projectId, engine: "xelatex", mainFile: "paper/a.tex", clean: true },
  ]);
  expect(first.timing).toMatchObject({ containerStartMs: 1, prewarmed: true });
  expect((await run()).timing.prewarmed).toBe(false);
});

test("plans choose the timeout, queue priority, and Free yield; fair use can shorten the timeout", async () => {
  const { compiler, pauses, run } = harness();
  await run({ plan: "pro" });
  await run({ plan: "team", timeoutMs: 42_000 });
  expect(pauses).toEqual([]);
  await run({ plan: "free", timeoutMs: 999_999 });
  await run({ plan: "unknown" });
  expect(pauses).toEqual([25, 25]);
  expect(
    compiler.requests.map(({ options }) => [
      options.timeoutMs,
      options.priority,
    ]),
  ).toEqual([
    [300_000, 1],
    [42_000, 1],
    [10_000, 0],
    [10_000, 0],
  ]);
});

test("the build returns the outputs the compiler saved under its compile ID", async () => {
  const { compiler, objects, run } = harness(() => ({
    pdf: "%PDF",
    log: "summary",
    files: { "main.aux": "aux", "nested/data.bin": new Uint8Array([0, 255]) },
  }));
  const output = await run();
  const folder = `projects/${projectId}/builds/${compiler.requests[0]!.options.id}/`;
  expect(output.files.map(({ path, key }) => [path, key]).sort()).toEqual(
    ["main.aux", "main.log", "main.pdf", "nested/data.bin"].map((path) => [
      path,
      folder + path,
    ]),
  );
  expect(objects.get(`${folder}nested/data.bin`)?.bytes).toEqual(
    new Uint8Array([0, 255]),
  );
  expect(output).toMatchObject({ sizeBytes: 4, log: "summary", pdf: "%PDF" });
  expect(output.timing.firstPdfByteMs).toBeNumber();
});

const diagnostic = {
  severity: "error",
  kind: "error",
  source: "tex",
  message: "Undefined control sequence.",
  path: "main.tex",
  line: 5,
  context: "\\foo",
} as const;

test("the build returns the diagnostics the compiler read in the whole log", async () => {
  const { run } = harness(() => ({
    pdf: "%PDF",
    log: "cut summary",
    diagnostics: [diagnostic],
    omittedDiagnostics: { "bad-box": 12 },
  }));
  expect(await run()).toMatchObject({
    log: "cut summary",
    diagnostics: [diagnostic],
    omittedDiagnostics: { "bad-box": 12 },
  });
  // A compiler without them (or a log without problems) has none.
  const none = harness(() => ({ pdf: "%PDF", log: "ok" }));
  expect(await none.run()).toMatchObject({
    diagnostics: [],
    omittedDiagnostics: {},
  });
});

test("compile failures are terminal and carry the saved log; everything else is retryable", async () => {
  for (const status of [408, 413, 422] as const) {
    const { run } = harness(() => ({
      status,
      error: "Failed",
      log: "summary",
      diagnostics: [diagnostic],
      files: { "main.log": "full transcript" },
    }));
    const error = await run().catch((cause: unknown) => cause);
    if (!(error instanceof HttpError)) throw new Error("Expected an HttpError");
    expect(error).toMatchObject({
      status,
      message: status === 408 ? "Failed. Compare plans to upgrade." : "Failed",
      log: "summary",
      timing: { compileMs: 1 },
      parsed: { diagnostics: [diagnostic], omittedDiagnostics: {} },
    });
    expect(error.files.map(({ path }: { path: string }) => path)).toEqual([
      "main.log",
    ]);
  }
  const invalid = harness(() =>
    Response.json({ error: "Bad paths", code: "invalid" }, { status: 400 }),
  );
  expect(await invalid.run().catch((cause: unknown) => cause)).toMatchObject({
    status: 400,
    message: "Bad paths",
  });
  for (const response of [
    () => Response.json({ error: "Full", code: "saturated" }, { status: 503 }),
    () => new Response("gateway", { status: 502 }),
    () => Response.json({ error: "Ended", code: "lease" }, { status: 409 }),
    () =>
      new Response("%PDF", {
        headers: { "Content-Type": "application/pdf" },
      }),
  ]) {
    const { run } = harness(response);
    expect(await run().catch((cause: unknown) => cause)).toBeInstanceOf(
      EngineError,
    );
  }
});

test("a truncated response is retryable", async () => {
  const fixture = harness(async (request) => {
    const response = await fixtureResponse(
      request,
      { pdf: "%PDF", log: "ok" },
      fixture.save,
    );
    const data = await response.arrayBuffer();
    return new Response(data.slice(0, 1200), { headers: response.headers });
  });
  expect(await fixture.run().catch((cause: unknown) => cause)).toBeInstanceOf(
    EngineError,
  );
});

test("an unavailable compiler costs one retry under a new ID before the overflow queue", async () => {
  let lost = 0;
  const { compiler, run } = harness(() => {
    if (!lost) return { pdf: "%PDF" };
    lost--;
    return Response.json(
      { error: "The compile container failed", code: "unavailable" },
      { status: 503 },
    );
  });
  lost = 1;
  await run();
  const [failed, retried] = compiler.requests.map(({ options }) => options.id);
  expect(retried).not.toBe(failed);
  lost = 2;
  await expect(run()).rejects.toBeInstanceOf(EngineError);
  expect(compiler.requests).toHaveLength(4);
});

test("cancelling stops the compiler's run before the build settles", async () => {
  const started = Promise.withResolvers<string>();
  const { compiler, run } = harness(async ({ options }) => {
    started.resolve(options.id);
    while (!compiler.cancelled.includes(options.id)) await Bun.sleep(1);
    return Response.json(
      { error: "Compilation cancelled", code: "cancelled" },
      { status: 409 },
    );
  });
  const controller = new AbortController();
  const pending = run({ signal: controller.signal });
  void pending.catch(() => {});
  const id = await started.promise;
  controller.abort(new Error("superseded"));
  const error = await pending.catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(EngineError);
  expect(compiler.cancelled).toEqual([id]);
});

test("a build cancelled before it starts never reaches the compiler", async () => {
  const { compiler, run } = harness();
  const controller = new AbortController();
  controller.abort();
  await expect(run({ signal: controller.signal })).rejects.toBeInstanceOf(
    EngineError,
  );
  expect(compiler.requests).toEqual([]);
});

test("a PDF saved under another name fails the build", async () => {
  const fixture = harness((request) =>
    fixtureResponse(
      { ...request, job: { ...request.job, mainFile: "other.tex" } },
      { pdf: "%PDF", log: "ok" },
      fixture.save,
    ),
  );
  await expect(fixture.run()).rejects.toThrow("unexpected PDF");
});

test("the compiler is reached over https with its token, or on loopback", () => {
  expect(
    compilerTarget({
      COMPILER_URL: "https://compiler.example",
      COMPILER_TOKEN: "t",
    }),
  ).toEqual({ url: new URL("https://compiler.example"), token: "t" });
  expect(compilerTarget({ COMPILER_URL: "http://127.0.0.1:8080" }).token).toBe(
    "local_compiler_token",
  );
  expect(compilerTarget({}, true).url.href).toBe("http://localhost:8080/");
  for (const env of [
    {},
    { COMPILER_URL: "http://compiler.example", COMPILER_TOKEN: "t" },
    { COMPILER_URL: "https://compiler.example" },
  ])
    expect(() => compilerTarget(env, false)).toThrow();
});

test("every compiler request carries the bearer token", async () => {
  let authorization = null as string | null;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      authorization = request.headers.get("Authorization");
      return new Response(null, { status: 204 });
    },
  });
  try {
    const response = await fetchCompiler(
      "/compilations/job",
      { method: "DELETE", headers: { Authorization: "Bearer forged" } },
      { url: server.url, token: "secret" },
    );
    expect(response.status).toBe(204);
    expect(authorization).toBe("Bearer secret");
  } finally {
    await server.stop(true);
  }
});
