import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  collectArchive,
  readArchive,
  writeArchive,
} from "~/features/builds/compiler-archive";
import {
  compileHeaders,
  compileJobSchema,
  type CompileOptions,
  compileOptionsSchema,
  encodeCompileHeaders,
  readCompilePlacement,
  readCompileRejection,
  readCompileResponse,
} from "~/features/builds/compiler-protocol";
import { compileEngines } from "~/features/compile/engines";
import { maxProjectFiles } from "~/features/projects/path-policy";

const bytes = (text: string) => new TextEncoder().encode(text);
const collect = async (stream: ReadableStream<Uint8Array>) =>
  new Uint8Array(await new Response(stream).arrayBuffer());
const chunked = (data: Uint8Array, size: number) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < data.length; offset += size)
        controller.enqueue(data.slice(offset, offset + size));
      controller.close();
    },
  });
const artifacts = (
  entries: [string, string | Uint8Array][] = [
    ["output.pdf", "%PDF"],
    [
      "result.json",
      JSON.stringify({ log: "ok", pdf: "main.pdf", files: ["main.log"] }),
    ],
    ["artifacts/0", "transcript"],
    ["cache.tar.zst", "cache"],
  ],
) =>
  collect(
    writeArchive(
      entries.map(([name, value]) => {
        const content = typeof value === "string" ? bytes(value) : value;
        return { name, size: content.length, content };
      }),
    ).body,
  );

test("archives round trip through every chunk size and report their exact length", async () => {
  const entries = ["", "a", "x".repeat(511), "y".repeat(512), "z".repeat(1500)];
  const archive = writeArchive(
    entries.map((content, index) => ({
      name: `entries/${index}`,
      size: content.length,
      content:
        index % 2 ? bytes(content) : async () => chunked(bytes(content), 7),
    })),
  );
  const data = await collect(archive.body);

  expect(data.length).toBe(archive.size);

  for (const size of [1, 13, 512, 4096, data.length]) {
    const read = await collectArchive(chunked(data, size), { maxBytes: 1e6 });

    expect(
      [...read].map(([name, content]) => [
        name,
        new TextDecoder().decode(content),
      ]),
    ).toEqual(entries.map((content, index) => [`entries/${index}`, content]));
  }
});

test("the archive format is plain ustar that tar can list", async () => {
  const data = await artifacts();
  const listed = Bun.spawnSync(["tar", "-tf", "-"], { stdin: data });

  expect(listed.stdout.toString().trim().split("\n")).toEqual([
    "output.pdf",
    "result.json",
    "artifacts/0",
    "cache.tar.zst",
  ]);
});

test("truncated, corrupt, oversized and duplicate archives are rejected", async () => {
  const data = await artifacts();
  for (const length of [
    0,
    100,
    512,
    1024,
    data.length - 1024,
    data.length - 600,
  ])
    await expect(
      collectArchive(chunked(data.slice(0, length), 300), { maxBytes: 1e6 }),
    ).rejects.toThrow("Truncated archive");
  const corrupt = data.slice();
  corrupt[3]!++;

  await expect(
    collectArchive(chunked(corrupt, 512), { maxBytes: 1e6 }),
  ).rejects.toThrow("Invalid archive entry");
  await expect(
    collectArchive(chunked(data, 512), { maxBytes: 1000 }),
  ).rejects.toThrow("exceeds its limit");

  const duplicate = await artifacts([
    ["a", "1"],
    ["a", "2"],
  ]);

  await expect(
    collectArchive(chunked(duplicate, 512), { maxBytes: 1e6 }),
  ).rejects.toThrow("Invalid archive entry");
});

test("an entry that changes size fails instead of shifting later entries", async () => {
  const archive = writeArchive([
    { name: "a", size: 3, content: async () => bytes("four") },
  ]);

  await expect(collect(archive.body)).rejects.toThrow("changed size");
});

test("cancelling an archive releases the entry it was reading", async () => {
  let cancelled = false;
  const archive = writeArchive([
    {
      name: "a",
      size: 1e6,
      content: async () =>
        new ReadableStream<Uint8Array>({
          pull: (controller) => controller.enqueue(new Uint8Array(1000)),
          cancel: () => {
            cancelled = true;
          },
        }),
    },
  ]);
  const reader = archive.body.getReader();
  await reader.read();
  await reader.read();
  await reader.cancel();

  expect(cancelled).toBe(true);
});

const saved = (path: string) => ({
  path,
  key: `projects/p/builds/b/${path}`,
  sizeBytes: 1,
});

test("options survive their headers, and invalid ones are refused", () => {
  const options: CompileOptions = {
    id: crypto.randomUUID(),
    timeoutMs: 15_000,
    priority: 1,
  };
  const parse = (headers: Record<string, string>) => {
    const request = new Headers(headers);
    return v.parse(compileOptionsSchema, {
      id: request.get(compileHeaders.id),
      timeoutMs: request.get(compileHeaders.timeoutMs),
      priority: request.get(compileHeaders.priority),
    });
  };

  expect(parse(encodeCompileHeaders(options))).toEqual(options);

  for (const change of [
    { id: "not-a-uuid" },
    { id: "../../builds" },
    { timeoutMs: 0 },
    { timeoutMs: 300_001 },
    { timeoutMs: 1.5 },
    { priority: 10 },
  ])
    expect(() =>
      parse(encodeCompileHeaders({ ...options, ...change })),
    ).toThrow();
});

test("a job names a project, one of the TeX Live engines, a main file and every source", () => {
  const job = {
    projectId: crypto.randomUUID(),
    mainFile: "main.tex",
    sources: [{ path: "main.tex", key: "", size: 0 }],
  };
  for (const engine of compileEngines)
    expect(v.parse(compileJobSchema, { ...job, engine }).engine).toBe(engine);
  for (const change of [
    { engine: undefined },
    { engine: "tectonic" },
    { projectId: "project" },
    { sources: undefined },
    {
      sources: Array.from(
        { length: maxProjectFiles + 1 },
        () => job.sources[0],
      ),
    },
  ])
    expect(
      v.safeParse(compileJobSchema, { ...job, engine: "pdflatex", ...change })
        .success,
    ).toBe(false);
});

test("the PDF reaches its sink as it arrives, and the result follows", async () => {
  const pdf = crypto.getRandomValues(new Uint8Array(5000));
  const data = await artifacts([
    ["output.pdf", pdf],
    [
      "result.json",
      JSON.stringify({
        log: "ok",
        pdf: "main.pdf",
        files: [saved("main.pdf"), saved("main.log")],
      }),
    ],
  ]);
  const tail = Promise.withResolvers<void>();
  const received = Promise.withResolvers<void>();
  const parts: Uint8Array[] = [];
  const reading = readCompileResponse(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(data.slice(0, 700));
        controller.enqueue(data.slice(700, 512 + 5000));
        await tail.promise;
        controller.enqueue(data.slice(512 + 5000));
        controller.close();
      },
    }),
    (size) => ({
      write: (part) => void parts.push(part.slice()),
      close: () => {
        expect(new Blob(parts as Uint8Array<ArrayBuffer>[]).size).toBe(size);

        received.resolve();
      },
    }),
  );
  // The PDF finished while the result does not exist yet.
  await received.promise;
  tail.resolve();

  expect(await reading).toMatchObject({
    log: "ok",
    pdf: "main.pdf",
    files: [saved("main.pdf"), saved("main.log")],
  });
});

test("a slow sink holds the archive back", async () => {
  let pulled = 0;
  const data = await artifacts([["output.pdf", "x".repeat(50_000)]]);
  const release = Promise.withResolvers<void>();
  const slow = readArchive(
    new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.enqueue(data.slice(pulled, pulled + 1000));
          pulled += 1000;
          if (pulled >= data.length) controller.close();
        },
      },
      { highWaterMark: 0 },
    ),
    { maxBytes: 1e6, open: () => ({ write: () => release.promise }) },
  );
  await Bun.sleep(5);

  expect(pulled).toBe(1000);

  release.resolve();
  await slow;

  expect(pulled).toBeGreaterThan(50_000);
});

test("a response cut short aborts the sink it was filling", async () => {
  const data = await artifacts([["output.pdf", "x".repeat(2000)]]);
  let cause: unknown;
  let closed = false;

  await expect(
    readCompileResponse(chunked(data.slice(0, 1200), 600), () => ({
      write: () => {},
      close: () => {
        closed = true;
      },
      abort: (error) => {
        cause = error;
      },
    })),
  ).rejects.toThrow("Truncated archive");
  expect(cause).toBeInstanceOf(Error);
  expect(closed).toBe(false);
});

test("a result that could exhaust memory is refused", async () => {
  await expect(
    readCompileResponse(
      chunked(
        await artifacts([["result.json", "x".repeat(4 * 1024 * 1024 + 1)]]),
        65536,
      ),
    ),
  ).rejects.toThrow("exceeds its limit");
});

test.each([
  ["no result", [["output.pdf", "%PDF"]], "no result"],
  ["empty PDF", [["output.pdf", ""]], "empty PDF"],
  [
    "PDF after the result",
    [
      ["result.json", JSON.stringify({ log: "", pdf: "main.pdf", files: [] })],
      ["output.pdf", "%PDF"],
    ],
    "PDF first",
  ],
  [
    "PDF without a name",
    [
      ["output.pdf", "%PDF"],
      ["result.json", JSON.stringify({ log: "", files: [] })],
    ],
    "does not match",
  ],
  [
    "outputs without keys",
    [
      ["output.pdf", "%PDF"],
      [
        "result.json",
        JSON.stringify({ log: "", pdf: "main.pdf", files: ["main.log"] }),
      ],
    ],
    "",
  ],
] satisfies [string, [string, string][], string][])(
  "responses with %s are rejected",
  async (_name, entries, message) => {
    await expect(
      readCompileResponse(chunked(await artifacts(entries), 512)),
    ).rejects.toThrow(message);
  },
);

test("failures, rejections and placement decode, and unknown shapes do not", async () => {
  const failed = await readCompileResponse(
    chunked(
      await artifacts([
        [
          "result.json",
          JSON.stringify({
            error: "Failed",
            log: "bad",
            files: [saved("main.log")],
          }),
        ],
      ]),
      512,
    ),
  );

  expect(failed).toMatchObject({ error: "Failed", files: [saved("main.log")] });
  expect(
    await readCompileRejection(
      Response.json({ error: "Busy", code: "saturated" }),
    ),
  ).toEqual({ error: "Busy", code: "saturated" });

  for (const body of ["{}", "nonsense", '{"error":"x","code":"resync"}'])
    expect(await readCompileRejection(new Response(body))).toBeNull();
  const placement = { container: "a.0", outcome: "spare", waitMs: 3 };

  expect(
    readCompilePlacement(
      new Headers({ "X-Compile-Placement": JSON.stringify(placement) }),
    ),
  ).toEqual(placement as never);
  expect(readCompilePlacement(new Headers())).toBeNull();
});

test("a result carries the diagnostics the compiler read in the whole log", async () => {
  const diagnostic = {
    severity: "warning",
    kind: "undefined-reference",
    source: "tex",
    message:
      "LaTeX Warning: Reference `a' on page 1 undefined on input line 3.",
    path: "main.tex",
    line: 3,
    hint: "No \\label has this name, or the document needs another run to resolve it.",
  } as const;
  const result = await readCompileResponse(
    chunked(
      await artifacts([
        ["output.pdf", "%PDF"],
        [
          "result.json",
          JSON.stringify({
            log: "cut",
            diagnostics: [diagnostic],
            omittedDiagnostics: { "bad-box": 40 },
            pdf: "main.pdf",
            files: [],
          }),
        ],
      ]),
      512,
    ),
  );

  expect(result.diagnostics).toEqual([diagnostic]);
  expect(result.omittedDiagnostics).toEqual({ "bad-box": 40 });

  // Without any, as from a build that stopped before TeX ran: none.
  const bare = await readCompileResponse(
    chunked(
      await artifacts([
        ["output.pdf", "%PDF"],
        [
          "result.json",
          JSON.stringify({ log: "", pdf: "main.pdf", files: [] }),
        ],
      ]),
      512,
    ),
  );

  expect(bare.diagnostics).toEqual([]);
  expect(bare.omittedDiagnostics).toEqual({});
  // A diagnostic that isn't one is not accepted.
  await expect(
    readCompileResponse(
      chunked(
        await artifacts([
          [
            "result.json",
            JSON.stringify({
              log: "",
              diagnostics: [{ ...diagnostic, line: 0 }],
              files: [],
            }),
          ],
        ]),
        512,
      ),
    ),
  ).rejects.toThrow();
});
