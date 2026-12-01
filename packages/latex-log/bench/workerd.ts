// Runs the TypeScript parser, its tuned copy and the Rust/WASM port in
// workerd (the binary wrangler uses, from node_modules) on the pdfLaTeX
// cases. A Worker's clock only moves on I/O, so each parse is timed from
// outside: a request that parses n times minus one that parses none.
// Writes bench/results/workerd.json.
//
//   bun bench/workerd.ts [--quick]
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildDirectory, wasmPath } from "./candidates.js";
import { largeCases } from "./cases.js";
import { summarize } from "./measure.js";

const bench = import.meta.dir;
const quick = process.argv.includes("--quick");
const root = join(bench, "../../..");

function workerdBinary() {
  const store = join(root, "node_modules", ".bun");
  const versions = readdirSync(store)
    .filter((name) => name.startsWith("@cloudflare+workerd-linux-64@"))
    .sort();
  const latest = versions.at(-1);
  if (!latest) throw new Error("workerd isn't installed; run bun install");
  return {
    path: join(
      store,
      latest,
      "node_modules/@cloudflare/workerd-linux-64/bin/workerd",
    ),
    version: latest.split("@").at(-1)!,
  };
}

const cases = largeCases().filter(
  (c) => c.name.includes("/pdflatex.") && !c.name.endsWith(".wrapped"),
);
const directory = join(buildDirectory, "workerd");
mkdirSync(directory, { recursive: true });
const bundle = await Bun.build({
  entrypoints: [join(bench, "workerd-worker.ts")],
  target: "browser",
  format: "esm",
  minify: true,
  external: ["parser.wasm", "cases.json"],
});
if (!bundle.success) throw new AggregateError(bundle.logs, "bundle failed");
writeFileSync(join(directory, "worker.js"), await bundle.outputs[0]!.text());
copyFileSync(wasmPath, join(directory, "parser.wasm"));
writeFileSync(join(directory, "cases.json"), JSON.stringify(cases));
const port = 20000 + Math.floor(Math.random() * 20000);
writeFileSync(
  join(directory, "config.capnp"),
  `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [(name = "main", worker = .worker)],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")],
);
const worker :Workerd.Worker = (
  modules = [
    (name = "worker.js", esModule = embed "worker.js"),
    (name = "parser.wasm", wasm = embed "parser.wasm"),
    (name = "cases.json", json = embed "cases.json"),
  ],
  compatibilityDate = "2026-11-01",
);
`,
);

const workerd = workerdBinary();
const child = Bun.spawn(
  [workerd.path, "serve", join(directory, "config.capnp")],
  {
    stdout: "inherit",
    stderr: "inherit",
  },
);
const base = `http://127.0.0.1:${port}`;
for (let attempt = 0; ; attempt++) {
  try {
    await fetch(`${base}/start`);
    break;
  } catch (error) {
    if (attempt > 100) throw error;
    await Bun.sleep(100);
  }
}

async function wall(url: string) {
  const start = performance.now();
  const response = await fetch(url);
  if (!response.ok) throw new Error(await response.text());
  await response.arrayBuffer();
  return performance.now() - start;
}

const timings: Record<
  string,
  Record<string, ReturnType<typeof summarize>>
> = {};
try {
  for (const testCase of cases) {
    timings[testCase.name] = {};
    for (const candidate of ["ts", "tsTuned", "rust"]) {
      const url = (n: number) =>
        `${base}/run?case=${encodeURIComponent(testCase.name)}&candidate=${candidate}&n=${n}`;
      // Warm up, then pick n so one request takes about 200 ms.
      const once = Math.max(0.05, (await wall(url(3))) / 3);
      const n = Math.max(
        3,
        Math.min(500, Math.round((quick ? 50 : 200) / once)),
      );
      const samples: number[] = [];
      for (let round = 0; round < (quick ? 3 : 7); round++) {
        const empty = await wall(url(0));
        samples.push(((await wall(url(n))) - empty) / n);
      }
      timings[testCase.name]![candidate] = summarize(samples);
    }
    const t = timings[testCase.name]!;
    console.log(
      `  ${testCase.name.padEnd(32)} ts ${t.ts!.median.toFixed(2).padStart(8)} ms  tuned ${t.tsTuned!.median.toFixed(2).padStart(8)} ms  rust ${t.rust!.median.toFixed(2).padStart(8)} ms`,
    );
  }
} finally {
  child.kill();
}

mkdirSync(join(bench, "results"), { recursive: true });
writeFileSync(
  join(bench, "results", "workerd.json"),
  JSON.stringify(
    { date: new Date().toISOString(), workerd: workerd.version, timings },
    null,
    2,
  ) + "\n",
);
console.log("Wrote bench/results/workerd.json");
