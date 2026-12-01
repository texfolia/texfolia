// Builds and loads the Go and Rust candidates.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Case } from "./cases.js";

const bench = import.meta.dir;
export const buildDirectory = join(bench, ".build");
export const wasmPath = join(bench, "rust", "pkg", "latex_log_bg.wasm");
export const smallWasmPath = join(
  bench,
  "rust",
  "pkg-small",
  "latex_log_bg.wasm",
);

/** Builds the Go benchmark binary and returns its path. */
export function goBinary() {
  mkdirSync(buildDirectory, { recursive: true });
  const binary = join(buildDirectory, "latexlog-bench");
  const result = Bun.spawnSync(["go", "build", "-o", binary, "./cmd/bench"], {
    cwd: join(bench, "go"),
    env: { ...process.env, GOWORK: "off" },
    stderr: "inherit",
  });
  if (!result.success) throw new Error("go build failed");
  return binary;
}

/**
 * Loads the WASM module built by rust/build.sh, or with `small`, the
 * size-optimized one from rust/build.sh --small.
 */
export async function loadWasm(small = false) {
  const path = small ? smallWasmPath : wasmPath;
  if (!existsSync(path))
    throw new Error(
      `Run "bash bench/rust/build.sh${small ? " --small" : ""}" first: ${path} is missing`,
    );
  const module = small
    ? await import("./rust/pkg-small/latex_log.js")
    : await import("./rust/pkg/latex_log.js");
  const exports = module.initSync({ module: readFileSync(path) });
  module.init();
  return {
    /** The module's linear memory, which grows but never shrinks. */
    memory: exports.memory,
    parse: (testCase: Case) =>
      JSON.parse(
        module.parse(
          testCase.log,
          testCase.paths,
          testCase.mainFile,
          testCase.hints,
        ),
      ),
  };
}
