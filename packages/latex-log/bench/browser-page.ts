// The page browser.ts loads in Chromium.
import { runCases, type RuntimeCase, startWasm } from "./runtime-entry.js";

const { cases, budgetMs } = (await (await fetch("/cases.json")).json()) as {
  cases: RuntimeCase[];
  budgetMs: number;
};

// Start-up: download, compile and instantiate the module, as a page would.
const t0 = performance.now();
const response = await fetch("/parser.wasm");
const module = await WebAssembly.compileStreaming(response);
const t1 = performance.now();
const startup = { fetchAndCompileMs: t1 - t0, ...startWasm(module) };
console.log(
  `isolated: ${crossOriginIsolated}, start-up ${JSON.stringify(startup)}`,
);

const timings = runCases(cases, budgetMs);
console.log(`timed ${cases.length} cases`);
await fetch("/results", {
  method: "POST",
  body: JSON.stringify({
    crossOriginIsolated,
    userAgent: navigator.userAgent,
    startup,
    timings,
  }),
});
