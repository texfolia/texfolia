// Runs the benchmark in Bun and in Chromium, Firefox and WebKit.
//
//   bun run bench/run.ts [corpus directory] [--budget ms] [--browsers chromium,firefox,webkit]
//
// The corpus is every .tex file in the directory (the default is a synthetic
// corpus built from the repository's fixtures). Browsers run in the Playwright
// container, which must be serving on ws://127.0.0.1:33333/:
//
//   docker run --rm -d --network host --ipc host mcr.microsoft.com/playwright:v1.65.0-noble \
//     sh -c "npx -y playwright@1.65.0 run-server --port 33333 --host 127.0.0.1"
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";

import { texFiles } from "../test/differential.js";
import { type Result, runSuite, wasmStartup } from "./suite.js";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args.splice(i, 2)[1];
};
const budget = Number(option("budget") ?? 400);
const browsers = (option("browsers") ?? "chromium,firefox,webkit").split(",").filter(Boolean);
const corpusDir = args[0];
const here = new URL(".", import.meta.url).pathname;

function corpus(): Record<string, string> {
  if (corpusDir) {
    const documents: Record<string, string> = {};
    for (const name of readdirSync(corpusDir).filter((n) => n.endsWith(".tex")).sort())
      documents[basename(name, ".tex")] = readFileSync(join(corpusDir, name), "utf8");
    return documents;
  }
  const fixtures = texFiles(join(here, "../../..")).map((f) => readFileSync(f, "utf8"));
  const body = fixtures.map((t) => t.replace(/\\(?:begin|end)\{document\}/g, "")).join("\n");
  const sized = (size: number) => {
    let text = "";
    while (text.length < size) text += body;
    return `\\documentclass{article}\n\\begin{document}\n${text.slice(0, size)}\n\\end{document}\n`;
  };
  return { "synthetic-10k": sized(1e4), "synthetic-100k": sized(1e5), "synthetic-1m": sized(1e6) };
}

const documents = corpus();
const out = join(here, ".out");
const built = await Bun.build({ entrypoints: [join(here, "page.ts")], target: "browser", minify: true });
if (!built.success) throw new AggregateError(built.logs, "build failed");
const bundle = await built.outputs[0]!.text();
const corpusJson = JSON.stringify(documents);

/** Minified, gzipped size of an entry that uses one implementation. */
async function size(source: string) {
  const file = join(here, `.size-${Math.random().toString(36).slice(2)}.ts`);
  writeFileSync(file, source);
  try {
    const result = await Bun.build({ entrypoints: [file], target: "browser", minify: true });
    return gzipSync(await result.outputs[0]!.text()).length;
  } finally {
    await Bun.file(file).delete();
  }
}
const sizes = {
  "TS (current)": await size(`import * as m from "../test/reference/index.js"; console.log(m);`),
  "JS optimized": await size(`import * as m from "./js/index.js"; import * as c from "../test/reference/count.js"; console.log(m, c);`),
  "JS incremental": await size(`import * as m from "./js/incremental.js"; import * as c from "../test/reference/count.js"; console.log(m, c);`),
  WASM: await size(`import * as m from "../src/index.js"; console.log(m);`),
};

const runs: { engine: string; startup?: unknown; results: Result[] }[] = [];
console.error("bun…");
runs.push({ engine: `Bun ${Bun.version} (JavaScriptCore)`, startup: wasmStartup(), results: runSuite(documents, budget) });

if (browsers.length) {
  const { chromium, firefox, webkit } = await import(
    join(here, "../../../apps/web/node_modules/playwright/index.mjs")
  );
  const types: Record<string, typeof chromium> = { chromium, firefox, webkit };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/corpus.json") return new Response(corpusJson, { headers: { "content-type": "application/json" } });
      if (path === "/page.js") return new Response(bundle, { headers: { "content-type": "text/javascript" } });
      return new Response(`<!doctype html><meta charset="utf-8"><script type="module" src="page.js"></script>`, {
        headers: { "content-type": "text/html" },
      });
    },
  });
  for (const name of browsers) {
    console.error(`${name}…`);
    const browser = await types[name]!.connect("ws://127.0.0.1:33333/");
    const page = await browser.newPage();
    page.on("pageerror", (error: Error) => console.error(name, error));
    await page.goto(`http://127.0.0.1:${server.port}/?budget=${budget}`);
    const result = await page.evaluate(() => window.benchmark, undefined);
    runs.push({ engine: `${name} ${browser.version()}`, ...(result as { startup: unknown; results: Result[] }) });
    await browser.close();
  }
  server.stop();
}

const sizesKb = Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, `${(v / 1024).toFixed(1)} KB`]));
writeFileSync(join(here, "results.json"), JSON.stringify({ date: new Date().toISOString(), sizes: sizesKb, runs }, null, 2));

// A table per engine and workload: implementations by document.
const fmt = (ms: number) => (ms >= 10 ? ms.toFixed(0) : ms >= 1 ? ms.toFixed(1) : ms.toFixed(2));
let report = `Bundle sizes (minified + gzip): ${Object.entries(sizesKb).map(([k, v]) => `${k} ${v}`).join(", ")}\n`;
for (const run of runs) {
  report += `\n## ${run.engine}\n\nWASM startup: ${JSON.stringify(run.startup, (_, v) => (typeof v === "number" ? +v.toFixed(2) : v))}\n`;
  const names = Object.keys(documents);
  for (const workload of [...new Set(run.results.map((r) => r.workload))]) {
    report += `\n${workload} (ms)\n\n| | ${names.map((n) => `${n} (${(documents[n]!.length / 1024).toFixed(0)} KB)`).join(" | ")} |\n|---|${names.map(() => "---:").join("|")}|\n`;
    for (const impl of [...new Set(run.results.filter((r) => r.workload === workload).map((r) => r.implementation))])
      report += `| ${impl} | ${names.map((n) => fmt(run.results.find((r) => r.workload === workload && r.implementation === impl && r.document === n)!.ms)).join(" | ")} |\n`;
  }
}
writeFileSync(join(here, "results.md"), report);
console.log(report);
