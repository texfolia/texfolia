// Runs integration suites one after another and records how long each took.
// Every suite runs even after a failure, so one run reports all of them.
// Usage: bun scripts/ci-suites.mjs <timings out> <suite>...
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { suites } from "./ci-select.mjs";

const [output, ...names] = process.argv.slice(2);
if (!output) {
  console.error("Usage: bun scripts/ci-suites.mjs <timings out> <suite>...");
  process.exit(2);
}

const durations = {};
const failed = [];
for (const name of names) {
  const suite = suites[name];
  if (!suite) {
    console.error(`::error::Unknown suite ${name}`);
    failed.push(name);
    continue;
  }
  console.info(`::group::${name}`);
  const started = performance.now();
  let ok = true;
  for (const command of suite.run) {
    console.info(`$ ${command}`);
    if (
      spawnSync("bash", ["-ec", command], { stdio: "inherit" }).status !== 0
    ) {
      ok = false;
      break;
    }
  }
  durations[name] = Math.round(performance.now() - started);
  console.info("::endgroup::");
  console.info(
    `${ok ? "passed" : "failed"} ${name} in ${(durations[name] / 1000).toFixed(1)}s`,
  );
  if (!ok) {
    console.error(`::error::Suite ${name} failed`);
    failed.push(name);
  }
}

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({ version: 1, suites: durations }));
if (failed.length) {
  console.error(`Failed suites: ${failed.join(", ")}`);
  process.exit(1);
}
