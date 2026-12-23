import type { Diagnostic, ParseConfigResult, RuleLevel } from "@texfolia/latex";

import {
  createWasmAnalysisDocument,
  createWasmLintDocument,
  decodePackedDiagnostics,
  decodePackedOffsetDiagnostics,
  ruleLevel,
  rules,
  rulesByCode,
  stringToUtf16,
  unknownRules,
  wasmFix,
  wasmLint,
  wasmLintSplicedFiles,
  wasmParseConfigFile,
  wasmSyntaxTree,
} from "./shared.js";
import type {
  AnalysisDocument,
  FixOptions,
  FixResult,
  LintInitOptions,
  LintOptions,
  LintSession,
  OffsetDiagnostic,
  OffsetEdit,
  SplicedFileInput,
  SplicedSegment,
  SyntaxNode,
} from "./types.js";
import initWasm, { initSync } from "./wasm/texfolia_wasm.js";

export {
  decodePackedDiagnostics,
  decodePackedOffsetDiagnostics,
  ruleLevel,
  rules,
  rulesByCode,
  unknownRules,
};
export type {
  AnalysisDocument,
  DocumentSymbols,
  FixOptions,
  FixResult,
  IncludeSymbol,
  LintInitOptions,
  LintOptions,
  LintSession,
  OffsetDiagnostic,
  OffsetEdit,
  OffsetFix,
  OutlineItem,
  Rule,
  RuleCategory,
  RuleFixKind,
  RuleMeta,
  SplicedFileInput,
  SplicedSegment,
  SymbolAt,
  SyntaxKind,
  SyntaxNode,
} from "./types.js";

type NativeDocument = {
  replace(from: number, to: number, text: Uint16Array): void;
  diagnostics(rules?: Record<string, RuleLevel>, path?: string): Diagnostic[];
  offsetDiagnostics?(
    rules?: Record<string, RuleLevel>,
    path?: string,
  ): OffsetDiagnostic[];
  offsetSyntaxDiagnostics?(
    rules?: Record<string, RuleLevel>,
    path?: string,
  ): OffsetDiagnostic[];
  fixEdits(
    rules: Record<string, RuleLevel> | undefined,
    path: string | undefined,
    unsafeFixes: boolean,
  ): OffsetEdit[];
  scannedUnits?(): number;
};

type NativeBindings = {
  LatexDocument: new (text: Uint16Array) => NativeDocument;
  fix(
    text: string,
    rules: Record<string, RuleLevel> | undefined,
    path: string | undefined,
    unsafeFixes: boolean,
  ): FixResult;
  parseConfig?(text: string, path?: string): ParseConfigResult;
};

type BuiltinProcess = {
  env?: Record<string, string | undefined>;
  getBuiltinModule?: (id: string) => unknown;
};

const proc = (globalThis as { process?: BuiltinProcess }).process;

let native: NativeBindings | null | undefined;
let wasmReady = false;
let wasmInitPromise: Promise<void> | undefined;

function loadNative(): NativeBindings | null {
  if (native !== undefined) return native;
  const addonPath = proc?.env?.TEXFOLIA_NATIVE_ADDON;
  if (!addonPath || !proc?.getBuiltinModule) {
    native = null;
    return null;
  }
  try {
    const mod = proc.getBuiltinModule("node:module") as {
      createRequire: (url: string) => (id: string) => NativeBindings;
    };
    const loaded = mod.createRequire(import.meta.url)(addonPath);
    if (
      typeof loaded?.LatexDocument === "function" &&
      typeof loaded.LatexDocument.prototype?.offsetDiagnostics === "function" &&
      typeof loaded.LatexDocument.prototype.fixEdits === "function" &&
      typeof loaded.fix === "function"
    ) {
      native = loaded;
      return native;
    }
  } catch {
    // Fall back to the bundled WebAssembly build.
  }
  native = null;
  return null;
}

function ensureWasmSync(): void {
  if (wasmReady) return;
  const fs = proc?.getBuiltinModule?.("node:fs") as
    { readFileSync: (path: URL) => Uint8Array } | undefined;
  if (!fs) {
    throw new Error(
      "@texfolia/lint could not load the WebAssembly module synchronously. Call initLint() first.",
    );
  }
  const url = new URL("./wasm/texfolia_wasm_bg.wasm", import.meta.url);
  initSync({ module: fs.readFileSync(url) });
  wasmReady = true;
}

/**
 * Initializes the linter backend. In Node/Bun, native or WebAssembly bindings
 * initialize synchronously on first use, so calling `initLint()` is optional
 * unless passing a custom `wasmUrl` or `wasmModule`.
 */
export function initLint(options: LintInitOptions = {}): Promise<void> {
  if (!options.wasmModule && !options.wasmUrl) {
    if (loadNative()) return Promise.resolve();
    if (wasmReady) return Promise.resolve();
    ensureWasmSync();
    return Promise.resolve();
  }
  if (wasmReady) return Promise.resolve();
  wasmInitPromise ??= (async () => {
    const input = options.wasmModule ?? options.wasmUrl;
    await initWasm({ module_or_path: input });
    wasmReady = true;
  })().catch((error: unknown) => {
    wasmInitPromise = undefined;
    throw error;
  });
  return wasmInitPromise;
}

/** Returns undefined in Node/Bun where workers don't share browser WASM modules. */
export function getLintWasmModule(): Promise<WebAssembly.Module | undefined> {
  return Promise.resolve(undefined);
}

/** True when the linter backend is ready to use synchronously. */
export function isLintReady(): boolean {
  return wasmReady || loadNative() !== null;
}

function cleanRules(
  configured: LintOptions["rules"],
): Record<string, RuleLevel> | undefined {
  if (!configured) return undefined;
  const entries = Object.entries(configured).filter(
    (entry): entry is [string, RuleLevel] => entry[1] !== undefined,
  );
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/**
 * Creates an incremental UTF-16 LaTeX lint document backed by native bindings
 * (when configured) or the bundled WebAssembly core.
 */
export function createLintDocument(text: string): LintSession {
  const nativeBindings = loadNative();
  if (nativeBindings) {
    const doc = new nativeBindings.LatexDocument(stringToUtf16(text));
    let disposed = false;
    return {
      replace(from, to, replacement) {
        if (disposed) return;
        doc.replace(from, to, stringToUtf16(replacement));
      },
      diagnostics(options = {}) {
        if (disposed) return [];
        return doc.offsetDiagnostics!(cleanRules(options.rules), options.path);
      },
      syntaxDiagnostics(options = {}) {
        if (disposed) return [];
        return doc.offsetSyntaxDiagnostics!(
          cleanRules(options.rules),
          options.path,
        );
      },
      fixEdits(options = {}) {
        if (disposed) return [];
        return doc.fixEdits(
          cleanRules(options.rules),
          options.path,
          options.unsafe ?? false,
        );
      },
      scannedUnits() {
        return disposed ? 0 : (doc.scannedUnits?.() ?? 0);
      },
      dispose() {
        disposed = true;
      },
    };
  }

  ensureWasmSync();
  return createWasmLintDocument(text);
}

/**
 * Creates an incremental UTF-16 LaTeX analysis document backed by WebAssembly
 * that retains the event stream for symbol and outline extraction.
 */
export function createAnalysisDocument(text: string): AnalysisDocument {
  ensureWasmSync();
  return createWasmAnalysisDocument(text);
}

/**
 * Parses a LaTeX document into the Rust core's syntax tree, whose leaves cover
 * the source exactly.
 */
export function parseSyntax(text: string): SyntaxNode[] {
  ensureWasmSync();
  return wasmSyntaxTree(text);
}

/**
 * Reads a `texfolia.toml` with the Rust core's parser, the one the
 * `texfolia` command and its language server use, so every tool reports the
 * same settings and the same problems.
 */
export function parseConfig(text: string, path?: string): ParseConfigResult {
  const nativeBindings = loadNative();
  if (nativeBindings?.parseConfig)
    return nativeBindings.parseConfig(text, path);
  ensureWasmSync();
  return wasmParseConfigFile(text, path);
}

/** Lints a LaTeX document and returns its problems in source order. */
export function lint(text: string, options: LintOptions = {}): Diagnostic[] {
  const nativeBindings = loadNative();
  if (nativeBindings) {
    const doc = new nativeBindings.LatexDocument(stringToUtf16(text));
    return doc.diagnostics(cleanRules(options.rules), options.path);
  }
  ensureWasmSync();
  return wasmLint(text, options);
}

/**
 * Lints a spliced multi-file buffer in a single pass, attributing every
 * diagnostic and fix back to its originating file.
 */
export function lintSpliced(
  combined: string,
  segments: readonly SplicedSegment[],
  files: readonly SplicedFileInput[],
): Diagnostic[] {
  ensureWasmSync();
  return wasmLintSplicedFiles(combined, segments, files);
}

/** Lints and applies fixes until none apply, at most ten rounds. */
export function fix(text: string, options: FixOptions = {}): FixResult {
  const nativeBindings = loadNative();
  if (nativeBindings)
    return nativeBindings.fix(
      text,
      cleanRules(options.rules),
      options.path,
      options.unsafe ?? false,
    );
  ensureWasmSync();
  return wasmFix(text, options);
}
