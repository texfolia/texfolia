// Times the TypeScript parser, its tuned copy and the Rust/WASM port in Bun,
// and the Go port natively; measures payload and bundle sizes, and start-up.
// Writes bench/results/bun.json.
//
//   bun bench/run.ts [--quick]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";

import { parseLatexLog, projectFileResolver } from "../src/index.js";
import {
  buildDirectory,
  goBinary,
  loadWasm,
  smallWasmPath,
  wasmPath,
} from "./candidates.js";
import { type Case, fixtureCases, largeCases } from "./cases.js";
import { measure, summarize } from "./measure.js";
import { caseFiles, parseTs } from "./parity.js";
import { parseLatexLog as parseTuned } from "./ts-tuned/parse.js";

const bench = import.meta.dir;
const quick = process.argv.includes("--quick");
const budget = { budgetMs: quick ? 300 : 1500 };

// ---- Setup --------------------------------------------------------------

const go = goBinary();
const wasm = await loadWasm();
const smallWasm = existsSync(smallWasmPath) ? await loadWasm(true) : undefined;
const fixtures = fixtureCases();
const large = largeCases();
const scratch = join(tmpdir(), "latex-log-bench");
mkdirSync(scratch, { recursive: true });

function goTime(testCase: Case, runs: number) {
  const { log, options } = caseFiles(testCase, scratch);
  const output = Bun.spawnSync([go, "time", log, options, String(runs + 3)]);
  const result = JSON.parse(output.stdout.toString()) as {
    parseMs: number[];
    encodeMs: number[];
    jsonBytes: number;
  };
  return {
    parse: summarize(result.parseMs.slice(3)),
    parseAndEncode: summarize(
      result.parseMs.slice(3).map((ms, i) => ms + result.encodeMs[i + 3]!),
    ),
    jsonBytes: result.jsonBytes,
  };
}

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;

// ---- Parse times ---------------------------------------------------------

console.log(
  `Timing ${large.length} large cases and ${fixtures.length} fixtures…`,
);
const timings: Record<string, unknown> = {};
for (const testCase of large) {
  const resolver = () =>
    projectFileResolver(testCase.paths, { mainFile: testCase.mainFile });
  const ts = measure(
    () =>
      parseLatexLog(testCase.log, {
        resolvePath: resolver(),
        mainFile: testCase.mainFile,
        hints: testCase.hints,
      }),
    budget,
  );
  const tsTuned = measure(
    () =>
      parseTuned(testCase.log, {
        resolvePath: resolver(),
        mainFile: testCase.mainFile,
        hints: testCase.hints,
      }),
    budget,
  );
  const rust = measure(() => wasm.parse(testCase), budget);
  const rustSmall =
    smallWasm && testCase.name.endsWith(".full")
      ? measure(() => smallWasm.parse(testCase), budget)
      : undefined;
  const goResult = goTime(testCase, Math.max(15, Math.min(400, ts.runs)));
  const diagnostics = JSON.stringify(parseTs(testCase));
  // What the browser does with diagnostics that come with the build.
  const jsonParse = measure(() => JSON.parse(diagnostics), budget);
  timings[testCase.name] = {
    logBytes: bytes(testCase.log),
    logGzipBytes: gzipSync(testCase.log).length,
    diagnostics: JSON.parse(diagnostics).length,
    diagnosticsJsonBytes: bytes(diagnostics),
    diagnosticsGzipBytes: gzipSync(diagnostics).length,
    ts,
    tsTuned,
    rust,
    rustSmall,
    go: goResult.parse,
    goWithJson: goResult.parseAndEncode,
    jsonParse,
  };
  console.log(
    `  ${testCase.name.padEnd(32)} ts ${ts.median.toFixed(2).padStart(8)} ms  tuned ${tsTuned.median.toFixed(2).padStart(8)} ms  rust ${rust.median.toFixed(2).padStart(8)} ms  go ${goResult.parse.median.toFixed(2).padStart(8)} ms`,
  );
}

const allFixtures = {
  logBytes: fixtures.reduce((sum, c) => sum + bytes(c.log), 0),
  ts: measure(() => fixtures.forEach((c) => parseTs(c)), budget),
  tsTuned: measure(
    () => fixtures.forEach((c) => parseTs(c, parseTuned)),
    budget,
  ),
  rust: measure(() => fixtures.forEach((c) => wasm.parse(c)), budget),
};
console.log(
  `  all ${fixtures.length} fixtures: ts ${allFixtures.ts.median.toFixed(2)} ms  rust ${allFixtures.rust.median.toFixed(2)} ms`,
);

// ---- Sizes and start-up ----------------------------------------------------

const tsBundle = await Bun.build({
  entrypoints: [join(bench, "..", "src", "index.ts")],
  minify: true,
  target: "browser",
});
const tsCode = await tsBundle.outputs[0]!.text();
const wasmBytes = readFileSync(wasmPath);
const glue = await Bun.build({
  entrypoints: [join(bench, "rust", "pkg", "latex_log.js")],
  minify: true,
  target: "browser",
});
const glueCode = await glue.outputs[0]!.text();
const sizes = {
  ts: {
    minifiedBytes: bytes(tsCode),
    gzipBytes: gzipSync(tsCode).length,
    brotliBytes: brotliCompressSync(tsCode).length,
  },
  rustWasm: {
    bytes: wasmBytes.length,
    gzipBytes: gzipSync(wasmBytes).length,
    brotliBytes: brotliCompressSync(wasmBytes).length,
  },
  rustWasmSmall: existsSync(smallWasmPath)
    ? (() => {
        const small = readFileSync(smallWasmPath);
        return {
          bytes: small.length,
          gzipBytes: gzipSync(small).length,
          brotliBytes: brotliCompressSync(small).length,
        };
      })()
    : undefined,
  rustGlue: {
    minifiedBytes: bytes(glueCode),
    gzipBytes: gzipSync(glueCode).length,
  },
};

/** Cold start in a fresh process: load, compile and the first parse. */
function coldStart(candidate: "ts" | "rust") {
  const script = join(buildDirectory, `cold-${candidate}.ts`);
  writeFileSync(
    script,
    candidate === "ts"
      ? `const t0 = performance.now();
const { parseLatexLog } = await import(${JSON.stringify(join(bench, "..", "src", "index.ts"))});
const t1 = performance.now();
parseLatexLog(${JSON.stringify(fixtures[0]!.log)});
const t2 = performance.now();
console.log(JSON.stringify({ loadMs: t1 - t0, firstParseMs: t2 - t1 }));`
      : `import { readFileSync } from "node:fs";
const t0 = performance.now();
const glue = await import(${JSON.stringify(join(bench, "rust", "pkg", "latex_log.js"))});
const bytes = readFileSync(${JSON.stringify(wasmPath)});
const t1 = performance.now();
const module = await WebAssembly.compile(bytes);
const t2 = performance.now();
glue.initSync({ module });
const t3 = performance.now();
glue.init();
const t4 = performance.now();
glue.parse(${JSON.stringify(fixtures[0]!.log)}, [], "main.tex", false);
const t5 = performance.now();
console.log(JSON.stringify({ loadMs: t1 - t0, compileMs: t2 - t1, instantiateMs: t3 - t2, regexInitMs: t4 - t3, firstParseMs: t5 - t4 }));`,
  );
  const runs = Array.from({ length: 10 }, () =>
    JSON.parse(Bun.spawnSync([process.execPath, script]).stdout.toString()),
  );
  return Object.fromEntries(
    Object.keys(runs[0]).map((key) => [
      key,
      summarize(runs.map((r) => r[key])).median,
    ]),
  );
}

/** Go: how long the package's init (compiling its regular expressions) takes. */
function goInit() {
  const output = Bun.spawnSync(
    [go, "parse", "/dev/null", caseFiles(fixtures[0]!, scratch).options],
    {
      env: { ...process.env, GODEBUG: "inittrace=1" },
    },
  ).stderr.toString();
  const line = output.split("\n").find((l) => l.includes("latexlog"));
  return line
    ? Number(/@[\d.]+ ms, ([\d.]+) ms clock/.exec(line)?.[1])
    : undefined;
}

const startup = {
  ts: coldStart("ts"),
  rust: coldStart("rust"),
  goInitMs: goInit(),
};

// ---- Write ---------------------------------------------------------------

const results = {
  date: new Date().toISOString(),
  machine: {
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    bun: Bun.version,
    go: Bun.spawnSync(["go", "version"]).stdout.toString().trim(),
  },
  sizes,
  startup,
  allFixtures,
  timings,
};
mkdirSync(join(bench, "results"), { recursive: true });
writeFileSync(
  join(bench, "results", "bun.json"),
  JSON.stringify(results, null, 2) + "\n",
);
console.log(JSON.stringify({ sizes, startup }, null, 2));
console.log("Wrote bench/results/bun.json");
