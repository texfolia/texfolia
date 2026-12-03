// Runs one unit test shard and records how long each file took.
// Usage: bun scripts/ci-unit.mjs <timings in> <timings out> <file>...
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { readTimings } from "./ci-select.mjs";

const [input, output, ...files] = process.argv.slice(2);
if (!output || !files.length) {
  console.error(
    "Usage: bun scripts/ci-unit.mjs <timings in> <timings out> <file>...",
  );
  process.exit(2);
}

// Bun rewrites the first timings file with this shard's files only, starting
// from the recorded times so it can begin with the slowest.
const recorded = readTimings(input).files;
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  JSON.stringify({
    version: 1,
    files: Object.fromEntries(
      files.flatMap((file) =>
        file in recorded ? [[file, recorded[file]]] : [],
      ),
    ),
  }),
);

const { status } = spawnSync(
  "bun",
  [
    "test",
    "--conditions=@texfolia/source",
    "--parallel",
    `--timings=${output}`,
    "--update-timings",
    ...files.map((file) => `./${file}`),
  ],
  { stdio: "inherit" },
);
process.exit(status ?? 1);
