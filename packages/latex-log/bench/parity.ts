// Checks that every candidate returns the TypeScript parser's diagnostics on
// every case. Exits with 1 on any difference.
//
//   bun bench/parity.ts
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseLatexLog, projectFileResolver } from "../src/index.js";
import { goBinary, loadWasm } from "./candidates.js";
import { type Case, fixtureCases, largeCases } from "./cases.js";
import { parseLatexLog as parseTuned } from "./ts-tuned/parse.js";

export function parseTs(testCase: Case, parse = parseLatexLog) {
  return parse(testCase.log, {
    resolvePath: projectFileResolver(testCase.paths, {
      mainFile: testCase.mainFile,
    }),
    mainFile: testCase.mainFile,
    hints: testCase.hints,
  });
}

/** Writes a case's log and options where the Go binary can read them. */
export function caseFiles(testCase: Case, directory: string) {
  const name = testCase.name.replace(/[^\w.-]+/g, "_");
  const log = join(directory, `${name}.log`);
  const options = join(directory, `${name}.json`);
  writeFileSync(log, testCase.log);
  writeFileSync(
    options,
    JSON.stringify({
      paths: testCase.paths,
      mainFile: testCase.mainFile,
      hints: testCase.hints,
    }),
  );
  return { log, options };
}

function firstDifference(expected: unknown[], actual: unknown[]) {
  for (let i = 0; i < Math.max(expected.length, actual.length); i++)
    if (!Bun.deepEquals(expected[i], actual[i], true))
      return { index: i, expected: expected[i], actual: actual[i] };
}

if (import.meta.main) {
  const go = goBinary();
  const wasm = await loadWasm();
  const directory = mkdtempSync(join(tmpdir(), "latex-log-parity-"));
  const cases = [...fixtureCases(), ...largeCases()];
  let failures = 0;
  const counts: Record<string, number> = {};
  for (const testCase of cases) {
    const expected = JSON.parse(JSON.stringify(parseTs(testCase)));
    counts[testCase.group] = (counts[testCase.group] ?? 0) + 1;
    const { log, options } = caseFiles(testCase, directory);
    const results = {
      "ts-tuned": JSON.parse(JSON.stringify(parseTs(testCase, parseTuned))),
      go: JSON.parse(
        Bun.spawnSync([go, "parse", log, options]).stdout.toString(),
      ),
      rust: wasm.parse(testCase),
    };
    for (const [candidate, actual] of Object.entries(results)) {
      const difference = firstDifference(expected, actual);
      if (difference) {
        failures++;
        console.log(
          `✗ ${candidate} ${testCase.name}: ${expected.length} vs ${actual.length} diagnostics`,
        );
        console.log(JSON.stringify(difference, null, 2));
      }
    }
  }
  console.log(
    `${cases.length} cases (${Object.entries(counts)
      .map(([k, v]) => `${v} ${k}`)
      .join(", ")}), ` +
      `${failures ? `${failures} differences` : "tuned TypeScript, Go and Rust match TypeScript on all"}`,
  );
  process.exit(failures ? 1 : 0);
}
