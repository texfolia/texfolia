// The benchmark as it runs inside a browser page or a workerd Worker: the
// TypeScript parser, its tuned copy and the Rust/WASM port, on cases passed
// in. Bundled by browser.ts and workerd.ts.
import { parseLatexLog, projectFileResolver } from "../src/index.js";
import type { Case } from "./cases.js";
import { measure, type Timing } from "./measure.js";
import * as glue from "./rust/pkg/latex_log.js";
import { parseLatexLog as parseTuned } from "./ts-tuned/parse.js";

export type RuntimeCase = Case & { diagnosticsJson: string };

export type RuntimeResult = Record<
  string,
  { ts: Timing; tsTuned: Timing; rust: Timing; jsonParse: Timing }
>;

/** Instantiates the WASM module and compiles its regular expressions. */
export function startWasm(module: WebAssembly.Module) {
  const t0 = performance.now();
  glue.initSync({ module });
  const t1 = performance.now();
  glue.init();
  const t2 = performance.now();
  return { instantiateMs: t1 - t0, regexInitMs: t2 - t1 };
}

export function parseWith(
  candidate: "ts" | "tsTuned" | "rust",
  testCase: Case,
) {
  if (candidate === "rust")
    return JSON.parse(
      glue.parse(
        testCase.log,
        testCase.paths,
        testCase.mainFile,
        testCase.hints,
      ),
    );
  return (candidate === "ts" ? parseLatexLog : parseTuned)(testCase.log, {
    resolvePath: projectFileResolver(testCase.paths, {
      mainFile: testCase.mainFile,
    }),
    mainFile: testCase.mainFile,
    hints: testCase.hints,
  });
}

export function runCases(
  cases: RuntimeCase[],
  budgetMs: number,
): RuntimeResult {
  const results: RuntimeResult = {};
  for (const testCase of cases) {
    results[testCase.name] = {
      ts: measure(() => parseWith("ts", testCase), { budgetMs }),
      tsTuned: measure(() => parseWith("tsTuned", testCase), { budgetMs }),
      rust: measure(() => parseWith("rust", testCase), { budgetMs }),
      // What the browser does with diagnostics that come with the build.
      jsonParse: measure(() => JSON.parse(testCase.diagnosticsJson), {
        budgetMs,
      }),
    };
  }
  return results;
}
