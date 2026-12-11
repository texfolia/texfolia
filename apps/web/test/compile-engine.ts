import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import * as v from "valibot";

import {
  buildSnapshotSchema,
  type CompileJob,
  compileJobSchema,
} from "#/lib/builds/build-schema";
import {
  compileHeaders,
  type CompileJob as CompilerJob,
  compileJobSchema as compilerJobSchema,
} from "#/lib/builds/compiler-protocol";
import type { CompileEngine } from "#/lib/compile/engines";
import { decodePdfFrame, type PushedPdf } from "#/lib/compile/pdf-frame";
import { starters } from "#/lib/templates";

import { serveCompiler } from "./builds/compiler-fixture";
import { buildsBindings } from "./builds/miniflare";
import {
  artifacts,
  compilerHealthy,
  compilerToken,
  compilerUrl,
  removeProject,
  saveFiles,
  savedSources,
  saveProject,
  storageSettings,
} from "./compiler-client";
import { bundleWorkerdModules } from "./harness";

// Real build coordinators in workerd and the real Go compiler with TeX Live,
// running in Docker. Both read
// the project saved in Postgres and MinIO, as the app and the compiler do.
const directory = await mkdtemp(join(tmpdir(), "texfolia-compile-engine-"));
const compiles: Array<{ id: string; job: CompilerJob }> = [];
const cancelled: string[] = [];
// Records what the app sends, then passes it on with the real token.
const served = serveCompiler(async (request) => {
  const body =
    request.method === "POST" ? await request.arrayBuffer() : undefined;
  const { pathname } = new URL(request.url);
  if (body)
    compiles.push({
      id: request.headers.get(compileHeaders.id) ?? "",
      job: v.parse(
        compilerJobSchema,
        JSON.parse(new TextDecoder().decode(body)),
      ),
    });
  if (request.method === "DELETE")
    cancelled.push(pathname.split("/").at(-1) ?? "");
  const headers = new Headers(request.headers);
  headers.set("Authorization", `Bearer ${compilerToken}`);
  return fetch(new URL(pathname, compilerUrl), {
    method: request.method,
    headers,
    body,
  });
});
await compilerHealthy();
const modules = await bundleWorkerdModules(
  new URL("./builds/engine-worker.ts", import.meta.url),
);
const document = (body: string) =>
  String.raw`\documentclass{article}\usepackage{graphicx}\begin{document}\tableofcontents\section{One}\label{one}${body} See~\ref{one}.\includegraphics[width=1cm]{image.png}\end{document}`;
// A valid one-pixel PNG; xdvipdfmx rejects a wrong checksum.
const image = (() => {
  const chunk = (name: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, checksum]);
  };
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
      chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
})();
const projectId = await saveProject({
  files: { "main.tex": document("First."), "image.png": image },
});
const mf = new Miniflare({
  ...convertV4MiniflareOptions({
    name: "compile-engine-test",
    modules,
    compatibilityDate: "2026-10-31",
    compatibilityFlags: ["nodejs_compat"],
    ...buildsBindings,
    durableObjects: {
      ...buildsBindings.durableObjects,
      COLLABORATION: { className: "EventsRoom", useSQLite: true },
    },
    // The S3 settings swap the R2 bindings for the compiler's MinIO buckets.
    bindings: { ...served.bindings, ...storageSettings },
  }),
  resourcePersistencePath: directory,
});
const origin = (await mf.ready).origin;
const request = (path: string, init?: RequestInit) =>
  fetch(`${origin}/projects/${projectId}${path}`, init);
let version = 0;
// Each submission names a new saved version, as the route does after a save.
async function submit(
  options: {
    engine?: CompileEngine;
    mainFile?: string;
    files?: Parameters<typeof saveFiles>[1];
  } = {},
) {
  if (options.files) await saveFiles(projectId, options.files);
  const id = crypto.randomUUID();
  const response = await request("/compile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id,
      engine: options.engine ?? "pdflatex",
      mainFile: options.mainFile ?? "main.tex",
      version: `v${++version}`,
      sources: await savedSources(projectId),
    }),
  });
  assert.equal(response.status, 202, await response.text());
  return id;
}
async function settled(id: string): Promise<CompileJob> {
  const deadline = Date.now() + 60_000;
  while (true) {
    const job = v.parse(
      compileJobSchema,
      await (await request(`/jobs/${id}`)).json(),
    );
    if (job.status === "succeeded" || job.status === "failed") return job;
    assert(Date.now() < deadline, "The compile never settled");
    await Bun.sleep(25);
  }
}
const snapshot = async () =>
  v.parse(buildSnapshotSchema, await (await request("")).json());
// A build snapshot as the room sends it to tabs.
const buildEventSchema = v.object({
  type: v.literal("build"),
  snapshot: buildSnapshotSchema,
});
const buildFile = async (path: string) => {
  const response = await request(
    `/build/files?path=${encodeURIComponent(path)}`,
  );
  assert(response.ok, `${path} is not in the build`);
  return new Uint8Array(await response.arrayBuffer());
};
try {
  // Completion is pushed: one socket reports every transition.
  const events: string[] = [];
  // Small finished PDFs arrive as binary frames before their snapshot.
  const pushed: PushedPdf[] = [];
  const socket = new WebSocket(
    `${origin.replace("http", "ws")}/projects/${projectId}/events`,
  );
  socket.binaryType = "arraybuffer";
  socket.onmessage = ({ data }) => {
    if (data instanceof ArrayBuffer) {
      const pdf = decodePdfFrame(data);
      if (pdf) pushed.push(pdf);
      return;
    }
    const parsed = v.safeParse(buildEventSchema, JSON.parse(String(data)));
    if (parsed.success && parsed.output.snapshot.current)
      events.push(parsed.output.snapshot.current.status);
  };
  await new Promise((resolve) => {
    socket.onopen = resolve;
  });

  // The PDF streams while the compiler saves it, and the build lists every
  // output the compiler saved.
  const first = await submit();
  const preview = await request(`/jobs/${first}/pdf`);
  if (preview.status !== 200) assert.fail(JSON.stringify(await settled(first)));
  assert.equal(preview.headers.get("Content-Type"), "application/pdf");
  const streamed = new Uint8Array(await preview.arrayBuffer());
  assert.equal(new TextDecoder().decode(streamed.slice(0, 5)), "%PDF-");
  const firstJob = await settled(first);
  assert.equal(firstJob.status, "succeeded", JSON.stringify(firstJob));
  const byPath = (sources: { path: string }[] = []) =>
    sources.toSorted((a, b) => a.path.localeCompare(b.path));
  assert.deepEqual(
    compiles.map(({ job }) => ({
      ...job,
      sources: byPath(job.sources),
      sourceDateEpoch: undefined,
    })),
    [
      {
        projectId,
        engine: "pdflatex",
        mainFile: "main.tex",
        sources: byPath(await savedSources(projectId)),
        sourceDateEpoch: undefined,
      },
    ],
    "The coordinator lists the saved sources",
  );
  // TeX dates the PDF by when the build was asked for.
  assert(Number.isInteger(compiles[0]?.job.sourceDateEpoch));
  assert.deepEqual(
    new Uint8Array(
      await (await request(`/compilations/${first}.pdf`)).arrayBuffer(),
    ),
    streamed,
  );
  const built = (await snapshot()).artifacts;
  assert.equal(built?.id, first);
  // The compiler hashed the PDF it streamed, and viewers were sent it whole.
  assert.equal(
    built.pdfSha256,
    new Bun.CryptoHasher("sha256").update(streamed).digest("hex"),
  );
  const pushedPdf = pushed.find(
    (pdf) =>
      pdf.key === built.files.find((file) => file.path === "main.pdf")?.key,
  );
  assert(pushedPdf, "The finished PDF was not pushed to the project's tabs");
  assert.equal(pushedPdf.sha256, built.pdfSha256);
  assert.deepEqual(new Uint8Array(pushedPdf.bytes), streamed);
  assert.equal(built.pdf, "main.pdf");
  const paths = built.files.map((file) => file.path);
  for (const path of ["main.pdf", "main.aux", "main.log", "main.synctex.gz"])
    assert(
      paths.includes(path),
      `The build has no ${path}: ${paths.join(", ")}`,
    );
  const folder = `projects/${projectId}/builds/${compiles[0]?.id}/`;
  for (const file of built.files)
    assert(file.key.startsWith(folder), `${file.key} is outside ${folder}`);
  const aux = built.files.find((file) => file.path === "main.aux");
  const saved = await artifacts.get(aux?.key ?? "");
  assert(saved, "The compiler did not save main.aux");
  assert.deepEqual(
    await buildFile("main.aux"),
    new Uint8Array(await saved.arrayBuffer()),
    "The coordinator serves the outputs the compiler saved",
  );
  assert.match(new TextDecoder().decode(await buildFile("main.aux")), /one/);
  assert.match(
    new TextDecoder().decode(await buildFile("main.log")),
    /Output written on out\/main\.pdf/,
  );
  // gzip's magic number.
  assert.deepEqual(
    (await buildFile("main.synctex.gz")).slice(0, 2),
    new Uint8Array([0x1f, 0x8b]),
  );
  for (const status of ["queued", "running", "succeeded"])
    assert(events.includes(status), `The socket never reported ${status}`);

  // A saved edit compiles in the same warm slot with the build cache.
  const second = await submit({
    files: { "main.tex": document("Second.") },
  });
  const secondJob = await settled(second);
  assert.equal(secondJob.status, "succeeded", JSON.stringify(secondJob));
  assert.equal(secondJob.timing?.archiveStatus, "warm");
  assert.equal(secondJob.timing?.cacheUsed, true);
  assert.equal(secondJob.timing?.prewarmed, false);
  assert.notEqual(
    (await snapshot()).artifacts?.files.find((file) => file.path === "main.pdf")
      ?.key,
    built.files.find((file) => file.path === "main.pdf")?.key,
    "Each build saves its own outputs",
  );

  // An ordinary LaTeX syntax error on a cached project is terminal without a
  // clean retry, keeps the last PDF, and exposes its log.
  const before = compiles.length;
  const failed = await submit({
    files: { "main.tex": String.raw`\undefinedcommand` },
  });
  const failedJob = await settled(failed);
  assert.equal(failedJob.status, "failed");
  assert(failedJob.log.includes("undefinedcommand"));
  assert.deepEqual(
    compiles.slice(before).map(({ job }) => job.clean),
    [undefined],
    "An ordinary LaTeX syntax error compiles once without a clean retry",
  );
  assert.equal((await snapshot()).artifacts?.id, second);
  assert((await buildFile("main.pdf")).length > 0);
  assert.match(
    new TextDecoder().decode(await buildFile("main.log")),
    /undefinedcommand/,
  );

  // A main file the project does not have fails before TeX runs.
  const missing = await settled(await submit({ mainFile: "missing.tex" }));
  assert.equal(missing.status, "failed");
  assert(
    missing.status === "failed" && missing.error.includes("missing.tex"),
    JSON.stringify(missing),
  );

  // A newer revision stops the TeX run it replaces.
  const endless = await submit({
    files: {
      "main.tex": String.raw`\documentclass{article}\begin{document}\def\x{\x}\x\end{document}`,
    },
  });
  while (
    v.parse(compileJobSchema, await (await request(`/jobs/${endless}`)).json())
      .status !== "running"
  )
    await Bun.sleep(10);
  // Give TeX time to start, so the cancel stops a running process.
  await Bun.sleep(1_000);
  const endlessCompile = compiles.at(-1)?.id;
  const replaced = performance.now();
  const last = await submit({ files: { "main.tex": document("Last.") } });
  const lastJob = await settled(last);
  assert.equal(lastJob.status, "succeeded", JSON.stringify(lastJob));
  assert.equal((await settled(endless)).status, "failed");
  assert(endlessCompile && cancelled.includes(endlessCompile));
  assert(performance.now() - replaced < 20_000, "Cancellation took too long");

  // Each engine compiles the same project, and a switch never reuses another
  // engine's cache.
  for (const engine of ["xelatex", "lualatex", "pdflatex"] as const) {
    const job = await settled(
      await submit({ engine, files: { "main.tex": document(`${engine}.`) } }),
    );
    assert.equal(job.status, "succeeded", JSON.stringify(job));
    assert.equal(job.timing?.engine, engine);
    assert.notEqual(
      job.timing?.archiveStatus,
      "warm",
      `${engine} reused another engine's cache`,
    );
    assert.equal(compiles.at(-1)?.job.engine, engine);
  }

  // Every built-in starter compiles as a new project.
  for (const starter of starters) {
    const starterProject = await saveProject({
      files: Object.fromEntries(
        starter.files.map((file) => [
          file.path,
          file.kind === "text"
            ? file.content
            : Uint8Array.from(Buffer.from(file.content, "base64")),
        ]),
      ),
    });
    try {
      const starterRequest = (path: string, init?: RequestInit) =>
        fetch(`${origin}/projects/${starterProject}${path}`, init);
      const id = crypto.randomUUID();
      const response = await starterRequest("/compile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          engine: "pdflatex",
          mainFile: "main.tex",
          version: "v1",
          sources: await savedSources(starterProject),
        }),
      });
      assert.equal(response.status, 202, await response.text());
      const deadline = Date.now() + 120_000;
      let job: CompileJob;
      while (true) {
        job = v.parse(
          compileJobSchema,
          await (await starterRequest(`/jobs/${id}`)).json(),
        );
        if (job.status === "succeeded" || job.status === "failed") break;
        assert(Date.now() < deadline, `${starter.id} never settled`);
        await Bun.sleep(25);
      }
      assert.equal(
        job.status,
        "succeeded",
        `${starter.id}: ${JSON.stringify(job)}`,
      );
      const pdf = await starterRequest(`/compilations/${id}.pdf`);
      assert.equal(pdf.status, 200, `${starter.id} has no PDF`);
    } finally {
      await removeProject(starterProject);
    }
  }

  socket.close();
  console.info(
    "Compile engine passed with the Go compiler and TeX Live: pushed completion, streamed PDF, saved artifacts served from MinIO, a warm edit, a TeX failure retried clean, a missing main file, supersede and cancel, switching between pdfLaTeX, XeLaTeX and LuaLaTeX, and every built-in starter.",
  );
} finally {
  await mf.dispose();
  await served.stop();
  await removeProject(projectId);
  await rm(directory, { recursive: true, force: true });
}
