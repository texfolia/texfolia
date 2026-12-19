import { expect, test } from "bun:test";

import {
  compileArchiveType,
  compileHeaders,
  writeArchive,
} from "~/lib/builds/compiler-protocol";

import {
  createCompilerFixture,
  type FixtureOutput,
  type FixtureRequest,
  fixtureResponse,
} from "../../../test/builds/compiler-fixture";
import type {
  BuildInput,
  InlineBuildInput,
} from "../../lib/builds/build-input";
import type { LivePdf } from "../../lib/builds/live-pdf";
import { EngineError, HttpError } from "../../lib/builds/types";
import type { Engine } from "../../lib/builds/types";
import {
  compilerTarget,
  compilerTargets,
  createCompilerEngine,
  createStickyCompilerFetch,
  type FetchCompiler,
  fetchCompiler,
  prewarmCompiler,
  rankCompilerTargets,
} from "./compiler";
import { memoryStore, type StoredObject } from "./stores.testing";

const projectId = crypto.randomUUID();
const sources = [
  {
    path: "main.tex",
    key: `projects/${projectId}/sources/${"a".repeat(64)}`,
    size: 5,
  },
];
const input: BuildInput = {
  engine: "pdflatex",
  mainFile: "main.tex",
  version: "v1",
  sources,
};

const inlineInput: InlineBuildInput = {
  engine: "pdflatex",
  mainFile: "main.tex",
  inlineSources: [{ path: "main.tex", content: "dGVzdA==" }],
};
const inlineContext = {
  jobId: projectId,
  plan: "pro",
  attempt: 1,
} satisfies Parameters<Engine>[1];

test("an inline build returns PDF bytes without saved artifacts", async () => {
  const encoder = new TextEncoder();
  const metadata = encoder.encode(
    '{"pdf":"main.pdf","files":[],"log":"","exitCode":0}',
  );
  const archive = writeArchive([
    { name: "output.pdf", content: encoder.encode("%PDF"), size: 4 },
    { name: "output.log", content: encoder.encode("built"), size: 5 },
    {
      name: "result.json",
      content: metadata,
      size: metadata.byteLength,
    },
  ]);
  const engine = createCompilerEngine({
    projectId,
    fetch: async (path, init) => {
      expect(path).toBe("/compile");
      expect(JSON.parse(String(init.body))).toEqual({
        projectId,
        ...inlineInput,
      });

      return new Response(archive.body, {
        headers: { "Content-Type": compileArchiveType },
      });
    },
  });
  const received: { pdf?: LivePdf } = {};
  const result = await engine(inlineInput, {
    ...inlineContext,
    onPdf: (pdf) => {
      received.pdf = pdf;
    },
  });

  expect(result.files).toEqual([]);
  expect(await new Response(received.pdf?.read()).text()).toBe("%PDF");
});

test("an inline failure exposes the raw compiler stream and exit code", async () => {
  const raw = "Undefined control sequence.\n";
  const engine = createCompilerEngine({
    projectId,
    fetch: async () =>
      new Response(raw, {
        status: 422,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          [compileHeaders.exitCode]: "12",
        },
      }),
  });
  const failed = await engine(inlineInput, inlineContext).catch(
    (error: unknown) => error,
  );
  if (!(failed instanceof HttpError))
    throw new Error("Expected a compile error");

  expect(failed.status).toBe(422);
  expect(failed.inlineFailure?.exitCode).toBe(12);
  expect(await new Response(failed.inlineFailure?.rawLog).text()).toBe(raw);
});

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
    { projectId, engine: "pdflatex", mainFile: "main.tex", sources },
    {
      projectId,
      engine: "xelatex",
      mainFile: "paper/a.tex",
      clean: true,
      sources,
    },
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

test("compilerTargets parses comma-separated multi-instance URLs", () => {
  const targets = compilerTargets({
    COMPILER_URL:
      "https://c1.compiler.example, https://c2.compiler.example ,https://c3.compiler.example",
    COMPILER_TOKEN: "secret",
  });

  expect(targets.map((t) => t.url.origin)).toEqual([
    "https://c1.compiler.example",
    "https://c2.compiler.example",
    "https://c3.compiler.example",
  ]);
  expect(targets.every((t) => t.token === "secret")).toBe(true);
});

test("sticky consistent-hash routing retains affinity across multi-instance scale-out and falls back when an instance is gone", async () => {
  const objects = new Map<string, StoredObject>();
  const store = memoryStore(objects);
  const save = async (key: string, bytes: Uint8Array) => {
    await store.create(key, bytes);
  };

  // Three independent compiler instances, each tracking its own warm slots.
  const instances = [0, 1, 2].map((index) => ({
    origin: `https://compiler-${index}.example`,
    down: false,
    fixture: createCompilerFixture(() => ({ pdf: "%PDF", log: "ok" }), save),
  }));
  const targets = instances.map((inst) => ({
    url: new URL(inst.origin),
    token: "secret",
  }));

  const transport = async (
    path: string,
    init: RequestInit,
    target: { url: URL; token: string },
  ) => {
    const inst = instances.find((i) => i.origin === target.url.origin)!;
    if (inst.down) throw new Error("connection refused");
    return inst.fixture.fetch(path, init);
  };

  // 12 projects each compile twice: repeat builds must hit the same instance
  // and achieve 100% warm affinity (prewarmed: false means outcome === "affinity").
  const projects = Array.from({ length: 12 }, () => crypto.randomUUID());
  let repeatTotal = 0;
  let repeatAffinity = 0;

  for (const pid of projects) {
    const stickyFetch = createStickyCompilerFetch({
      projectId: pid,
      targets: () => targets,
      transport,
    });
    const engine = createCompilerEngine({
      projectId: pid,
      fetch: stickyFetch,
      pause: async () => {},
    });
    const ctx = {
      jobId: crypto.randomUUID(),
      plan: "pro" as const,
      attempt: 1,
    };
    const first = await engine(input, ctx);

    expect(first.timing.prewarmed).toBe(true); // spare on first build

    const second = await engine(input, ctx);
    repeatTotal++;
    if (second.timing.prewarmed === false) repeatAffinity++;
  }

  expect(repeatAffinity).toBe(repeatTotal);
  // Projects should distribute across more than one instance.
  expect(
    instances.filter((i) => i.fixture.requests.length > 0).length,
  ).toBeGreaterThan(1);

  // Take down the primary instance for projects[0] and verify clean fallback.
  const pid = projects[0]!;
  const primary = rankCompilerTargets(pid, targets)[0]!;
  const secondary = rankCompilerTargets(pid, targets)[1]!;
  instances.find((i) => i.origin === primary.url.origin)!.down = true;

  const fallbackFetch = createStickyCompilerFetch({
    projectId: pid,
    targets: () => targets,
    transport,
  });
  const fallbackEngine = createCompilerEngine({
    projectId: pid,
    fetch: fallbackFetch,
    pause: async () => {},
  });
  const fallbackBefore = instances.find(
    (i) => i.origin === secondary.url.origin,
  )!.fixture.requests.length;
  const fallbackResult = await fallbackEngine(input, {
    jobId: crypto.randomUUID(),
    plan: "pro",
    attempt: 1,
  });

  expect(fallbackResult.sizeBytes).toBe(4);
  expect(
    instances.find((i) => i.origin === secondary.url.origin)!.fixture.requests
      .length,
  ).toBe(fallbackBefore + 1);
});

test("sticky fetch forwards X-Compile-Affinity and Cloud Run GAESA cookie from prewarm to compile and clears stale cookies on 503", async () => {
  const seenHeaders: Array<{
    path: string;
    affinity: string | null;
    cookie: string | null;
  }> = [];
  let failNext = false;
  const target = { url: new URL("https://compiler.run.app"), token: "secret" };
  const stickyFetch = createStickyCompilerFetch({
    projectId,
    targets: () => [target],
    transport: async (path, init) => {
      const headers = new Headers(init.headers);
      seenHeaders.push({
        path,
        affinity: headers.get("X-Compile-Affinity"),
        cookie: headers.get("Cookie"),
      });
      if (failNext) {
        failNext = false;
        return Response.json(
          { error: "busy", code: "unavailable" },
          { status: 503 },
        );
      }
      return new Response(null, {
        status: 204,
        headers: {
          "Set-Cookie": "GAESA=instance-a-token; Path=/; HttpOnly; Secure",
        },
      });
    },
  });

  // 1. Prewarm captures the GAESA cookie and sends X-Compile-Affinity.
  expect(
    await prewarmCompiler({
      projectId,
      sources,
      engine: "pdflatex",
      fetch: stickyFetch,
    }),
  ).toBe(true);

  // 2. Subsequent request replays GAESA cookie.
  await stickyFetch("/compile", { method: "POST" });
  // 3. 503 clears the stale cookie so the next request gets a fresh instance.
  failNext = true;
  await stickyFetch("/compile", { method: "POST" });
  await stickyFetch("/compile", { method: "POST" });

  expect(seenHeaders).toEqual([
    { path: "/prewarm", affinity: projectId, cookie: null },
    { path: "/compile", affinity: projectId, cookie: "GAESA=instance-a-token" },
    { path: "/compile", affinity: projectId, cookie: "GAESA=instance-a-token" },
    { path: "/compile", affinity: projectId, cookie: null },
  ]);
});

test("prewarmCompiler never throws when the compiler is unreachable", async () => {
  const ok = await prewarmCompiler({
    projectId,
    sources,
    engine: "pdflatex",
    fetch: async () => {
      throw new Error("network down");
    },
  });

  expect(ok).toBe(false);
});

test("prewarmCompiler sends mainFile only when engine is set", async () => {
  const bodies: unknown[] = [];
  const fetch: FetchCompiler = async (_path, init) => {
    bodies.push(JSON.parse(String(init.body)));
    return new Response(null, { status: 204 });
  };

  expect(
    await prewarmCompiler({
      projectId,
      sources,
      engine: "pdflatex",
      mainFile: "main.tex",
      fetch,
    }),
  ).toBe(true);
  expect(
    await prewarmCompiler({
      projectId,
      sources,
      mainFile: "main.tex",
      fetch,
    }),
  ).toBe(true);

  expect(bodies).toEqual([
    { projectId, engine: "pdflatex", mainFile: "main.tex", sources },
    { projectId, sources },
  ]);
});

test("timing comes from result.json, or from the header of an older compiler", async () => {
  const timing = {
    engine: "pdflatex",
    temperature: "warm",
    inputPrepMs: 2,
    compileMs: 90,
    outputMs: 3,
  };
  const current = await harness(() => ({
    pdf: "%PDF",
    log: "ok",
    timing,
  })).run();
  const legacy = await harness(() => ({
    pdf: "%PDF",
    log: "ok",
    timing,
    timingHeader: true,
  })).run();

  for (const output of [current, legacy]) {
    expect(output.timing).toMatchObject({ ...timing, containerStartMs: 1 });
    expect(output.timing.firstPdfByteMs).toBeNumber();
  }
});

test("sticky fetch keeps Cloud Run's GAESA cookie in its store across instances", async () => {
  const target = { url: new URL("https://compiler.run.app"), token: "secret" };
  let saved: string | null = null;
  const saves: string[] = [];
  const cookies = {
    load: () => saved,
    save: (value: string) => {
      saved = value;
      saves.push(value);
    },
  };
  const seen: Array<string | null> = [];
  const transport = async (_path: string, init: RequestInit) => {
    seen.push(new Headers(init.headers).get("Cookie"));
    return new Response(null, {
      status: 204,
      headers: { "Set-Cookie": "GAESA=instance-a; Path=/; HttpOnly" },
    });
  };
  const first = createStickyCompilerFetch({
    projectId,
    targets: () => [target],
    transport,
    cookies,
  });
  await first("/compile", { method: "POST" });
  await first("/compile", { method: "POST" });

  // A Durable Object woken from hibernation builds a new transport.
  const second = createStickyCompilerFetch({
    projectId,
    targets: () => [target],
    transport,
    cookies,
  });
  await second("/compile", { method: "POST" });

  expect(seen).toEqual([null, "GAESA=instance-a", "GAESA=instance-a"]);
  // An unchanged cookie is not written again.
  expect(saves).toEqual([
    JSON.stringify({ [target.url.origin]: { GAESA: "instance-a" } }),
  ]);

  // A corrupt store starts with no cookies rather than failing.
  const corrupt = createStickyCompilerFetch({
    projectId,
    targets: () => [target],
    transport,
    cookies: { load: () => "{not json", save: () => {} },
  });
  await corrupt("/compile", { method: "POST" });

  expect(seen.at(-1)).toBeNull();
});
