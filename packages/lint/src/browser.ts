import type { Diagnostic } from "@texfolia/latex";

import {
  lintConfigDiagnostics,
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
  LatexDocument as WasmLatexDocument,
} from "./wasm/texfolia_wasm.js";

export {
  lintConfigDiagnostics,
  offsetFixEdits,
  ruleLevel,
  rules,
  rulesByCode,
  unknownRules,
};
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

async function resolveDefaultWasmInput(): Promise<InitInput> {
  return new URL("./wasm/texfolia_wasm_bg.wasm", import.meta.url);
}

/**
 * Lazily loads and initializes the `texfolia_wasm` WebAssembly module.
 * Safe to call multiple times; subsequent calls reuse the initial promise.
 */
export function initLint(options: LintInitOptions = {}): Promise<void> {
  if (ready) return Promise.resolve();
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
  return ready;
}

function assertReady() {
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
 * Lints and applies fixes until none apply, at most ten rounds.
 */
export function fix(text: string, options: FixOptions = {}): FixResult {
  return runFix(lint, text, options);
}
