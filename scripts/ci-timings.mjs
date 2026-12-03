// Merges the timings each shard recorded into the table the next plan reads.
// New measurements replace old ones; tests and suites that no longer exist
// are dropped.
// Usage: bun scripts/ci-timings.mjs <previous> <output> <shard file>...
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { isUnitTest } from "./ci-graph.mjs";
import { readTimings, suites } from "./ci-select.mjs";

const [previous, output, ...shards] = process.argv.slice(2);
if (!output) {
  console.error(
    "Usage: bun scripts/ci-timings.mjs <previous> <output> <shard file>...",
  );
  process.exit(2);
}

const { files, suites: suiteTimes } = readTimings(previous);
for (const shard of shards) {
  const recorded = JSON.parse(readFileSync(shard, "utf8"));
  Object.assign(files, recorded.files);
  Object.assign(suiteTimes, recorded.suites);
}

const tests = new Set(
  execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(isUnitTest),
);
const sorted = (entries) =>
  Object.fromEntries(
    Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)),
  );
const recordedFiles = sorted(
  Object.fromEntries(Object.entries(files).filter(([file]) => tests.has(file))),
);
const recordedSuites = sorted(
  Object.fromEntries(
    Object.entries(suiteTimes).filter(([name]) => name in suites),
  ),
);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  `${JSON.stringify(
    {
      version: 1,
      files: recordedFiles,
      suites: recordedSuites,
    },
    null,
    2,
  )}\n`,
);
console.info(
  `Recorded ${Object.keys(recordedFiles).length} test files and ${Object.keys(recordedSuites).length} suites in ${output}`,
);
