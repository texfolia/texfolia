// Measures how much memory one parse of each large pdfLaTeX log takes, in a
// fresh process per candidate and case. Linux keeps a process's peak RSS
// (VmHWM) across exec, so each process resets it (/proc/self/clear_refs)
// right before parsing and reads it after. Writes bench/results/memory.json.
//
//   bun bench/memory.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { goBinary, loadWasm } from "./candidates.js";
import { fixtureCases, largeCases } from "./cases.js";
import { caseFiles, parseTs } from "./parity.js";

const bench = import.meta.dir;

function peakRss() {
  const status = readFileSync("/proc/self/status", "utf8");
  return Number(/VmHWM:\s+(\d+) kB/.exec(status)![1]) * 1024;
}

function resetPeakRss() {
  writeFileSync("/proc/self/clear_refs", "5");
}

if (process.argv[2] === "--child") {
  const [, , , candidate, name] = process.argv;
  const testCase = largeCases().find((c) => c.name === name)!;
  const wasm = candidate === "rust" ? await loadWasm() : undefined;
  // Warm up on a small log, so the JIT and the regular expressions exist.
  const small = fixtureCases()[0]!;
  if (wasm) wasm.parse(small);
  else parseTs(small);
  Bun.gc(true);
  const wasmBefore = wasm?.memory.buffer.byteLength ?? 0;
  resetPeakRss();
  const before = peakRss();
  const result = wasm ? wasm.parse(testCase) : parseTs(testCase);
  const after = peakRss();
  console.log(
    JSON.stringify({
      peakRssGrowthBytes: after - before,
      wasmMemoryGrowthBytes: wasm
        ? wasm.memory.buffer.byteLength - wasmBefore
        : undefined,
      diagnostics: result.length,
    }),
  );
  process.exit(0);
}

const go = goBinary();
const scratch = join(tmpdir(), "latex-log-bench");
mkdirSync(scratch, { recursive: true });
const memory: Record<string, unknown> = {};
for (const testCase of largeCases().filter(
  (c) => c.name.includes("/pdflatex.") && /\.(?:full|compiler)$/.test(c.name),
)) {
  // The median of five processes.
  const median = (run: () => Record<string, number>) => {
    const runs = Array.from({ length: 5 }, run);
    return Object.fromEntries(
      Object.keys(runs[0]!).map((key) => {
        const values = runs.map((r) => r[key]!).sort((a, b) => a - b);
        return [key, values[2]];
      }),
    );
  };
  const child = (candidate: string) => () =>
    JSON.parse(
      Bun.spawnSync([
        process.execPath,
        import.meta.path,
        "--child",
        candidate,
        testCase.name,
      ]).stdout.toString(),
    );
  const { log, options } = caseFiles(testCase, scratch);
  memory[testCase.name] = {
    logBytes: new TextEncoder().encode(testCase.log).length,
    ts: median(child("ts")),
    rust: median(child("rust")),
    go: median(() =>
      JSON.parse(Bun.spawnSync([go, "memory", log, options]).stdout.toString()),
    ),
  };
  console.log(testCase.name, JSON.stringify(memory[testCase.name]));
}

mkdirSync(join(bench, "results"), { recursive: true });
writeFileSync(
  join(bench, "results", "memory.json"),
  JSON.stringify({ date: new Date().toISOString(), memory }, null, 2) + "\n",
);
console.log("Wrote bench/results/memory.json");
