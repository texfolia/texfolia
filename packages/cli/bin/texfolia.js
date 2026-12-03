#!/usr/bin/env node
import { spawnSync } from "node:child_process";

import { resolveBinary } from "./resolve.js";

let binary;
try {
  binary = resolveBinary();
} catch (error) {
  process.stderr.write(
    `texfolia: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(2);
}

const result = spawnSync(binary, process.argv.slice(2), {
  stdio: "inherit",
});

if (result.error) {
  process.stderr.write(
    `texfolia: failed to run ${binary}: ${result.error.message}\n`,
  );
  process.exit(2);
}

if (result.signal) {
  process.kill(process.pid, result.signal);
}

process.exit(result.status ?? 1);
