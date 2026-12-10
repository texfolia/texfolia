#!/usr/bin/env node
import { spawnSync } from "node:child_process";

import { resolveBinary } from "./resolve.js";

if (process.argv[2] === "compile") {
  const { compile } = await import("./compile.js");
  process.exitCode = await compile(process.argv.slice(3));
} else {
  process.exitCode = runNative();
}

function runNative() {
  let binary;
  try {
    binary = resolveBinary();
  } catch (error) {
    process.stderr.write(
      `texfolia: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 2;
  }

  const result = spawnSync(binary, process.argv.slice(2), {
    stdio: "inherit",
  });

  if (result.error) {
    process.stderr.write(
      `texfolia: failed to run ${binary}: ${result.error.message}\n`,
    );
    return 2;
  }

  if (result.signal) {
    process.kill(process.pid, result.signal);
  }

  return result.status ?? 1;
}
