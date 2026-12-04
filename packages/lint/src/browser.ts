import type { Diagnostic, ParseConfigResult } from "@texfolia/latex";

import {
  offsetFixEdits,
  ruleLevel,
  rules,
  rulesByCode,
  runFix,
  serializeRules,
  stringToUtf16,
  unknownRules,
} from "./shared.js";
import type {
  FixOptions,
  FixResult,
  LintInitOptions,
  LintOptions,
  LintSession,
  OffsetDiagnostic,
} from "./types.js";
import initWasm, {
  type InitInput,
  initSync,
  LatexDocument as WasmLatexDocument,
  parseConfig as wasmParseConfig,
} from "./wasm/texfolia_wasm.js";

export { offsetFixEdits, ruleLevel, rules, rulesByCode, unknownRules };
export type {
  ApplyFixesOptions,
  FixOptions,
  FixResult,
  LintInitOptions,
  LintOptions,
  LintSession,
  OffsetDiagnostic,
  OffsetEdit,
  OffsetFix,
  Rule,
  RuleCategory,
  RuleFixKind,
  RuleMeta,
} from "./types.js";

let ready = false;
let initialized: Promise<void> | undefined;
/** A module the runtime already compiled, instantiated on first use. */
let bundledModule: WebAssembly.Module | undefined;

/**
 * Supplies the compiled module for runtimes that import `.wasm` files as
 * modules, such as Cloudflare Workers, so the linter starts on first use
 * without `initLint()`. The `workerd` entry calls it.
 */
export function provideLintWasmModule(module: WebAssembly.Module): void {
  bundledModule = module;
}

async function resolveDefaultWasmInput(): Promise<InitInput> {
  return new URL("./wasm/texfolia_wasm_bg.wasm", import.meta.url);
}

/**
 * Lazily loads and initializes the `texfolia_wasm` WebAssembly module.
 * Safe to call multiple times; subsequent calls reuse the initial promise.
 */
export function initLint(options: LintInitOptions = {}): Promise<void> {
  if (ready) return Promise.resolve();
  if (bundledModule && !options.wasmModule && !options.wasmUrl) {
    assertReady();
    return Promise.resolve();
  }
  initialized ??= (async () => {
    const input =
      options.wasmModule ??
      options.wasmUrl ??
      (await resolveDefaultWasmInput());
    await initWasm({ module_or_path: input });
    ready = true;
  })().catch((error: unknown) => {
    initialized = undefined;
    throw error;
  });
  return initialized;
}

/** True once the WebAssembly linter module has finished initializing. */
export function isLintReady(): boolean {
  return ready || bundledModule !== undefined;
}

function assertReady() {
  if (!ready && bundledModule) {
    initSync({ module: bundledModule });
    ready = true;
  }
  if (!ready) {
    throw new Error(
      "@texfolia/lint WebAssembly module is not initialized. Call initLint() first.",
    );
  }
}

/**
 * Creates an incremental UTF-16 LaTeX lint document in WebAssembly memory.
 * Call `dispose()` when the editor or document closes.
 */
export function createLintDocument(text: string): LintSession {
  assertReady();
  const doc = new WasmLatexDocument(stringToUtf16(text));
  let disposed = false;
  return {
    replace(from, to, replacement) {
      if (disposed) return;
      doc.replace(from, to, stringToUtf16(replacement));
    },
    diagnostics(options = {}) {
      if (disposed) return [];
      return JSON.parse(
        doc.offsetDiagnostics(serializeRules(options.rules), options.path),
      ) as OffsetDiagnostic[];
    },
    syntaxDiagnostics(options = {}) {
      if (disposed) return [];
      return JSON.parse(
        doc.offsetSyntaxDiagnostics(
          serializeRules(options.rules),
          options.path,
        ),
      ) as OffsetDiagnostic[];
    },
    scannedUnits() {
      return disposed ? 0 : doc.scannedUnits();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      doc.free();
    },
  };
}

/**
 * Lints a LaTeX document and returns its problems in source order.
 * In browsers, call `await initLint()` once before calling `lint()`.
 */
export function lint(text: string, options: LintOptions = {}): Diagnostic[] {
  assertReady();
  const doc = new WasmLatexDocument(stringToUtf16(text));
  try {
    return JSON.parse(
      doc.diagnostics(serializeRules(options.rules), options.path),
    ) as Diagnostic[];
  } finally {
    doc.free();
  }
}

/**
 * Reads a `texfolia.toml` with the Rust core's parser, the one the
 * `texfolia` command and its language server use, so every tool reports the
 * same settings and the same problems. In browsers, call `await initLint()`
 * once first.
 */
export function parseConfig(text: string, path?: string): ParseConfigResult {
  assertReady();
  return JSON.parse(wasmParseConfig(text, path)) as ParseConfigResult;
}

/**
 * Lints and applies fixes until none apply, at most ten rounds.
 */
export function fix(text: string, options: FixOptions = {}): FixResult {
  return runFix(lint, text, options);
}
