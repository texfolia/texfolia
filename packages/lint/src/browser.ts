import type { Diagnostic, ParseConfigResult } from "@texfolia/latex";

import {
  decodePackedDiagnostics,
  decodePackedOffsetDiagnostics,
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
  AnalysisDocument,
  DocumentSymbols,
  FixOptions,
  FixResult,
  LintInitOptions,
  LintOptions,
  LintSession,
  SplicedFileInput,
  SplicedSegment,
} from "./types.js";
import initWasm, {
  type InitInput,
  initSync,
  LatexDocument as WasmLatexDocument,
  lintSpliced as wasmLintSpliced,
  parseConfig as wasmParseConfig,
} from "./wasm/texfolia_wasm.js";

export {
  decodePackedDiagnostics,
  decodePackedOffsetDiagnostics,
  offsetFixEdits,
  ruleLevel,
  rules,
  rulesByCode,
  unknownRules,
};
export type {
  AnalysisDocument,
  ApplyFixesOptions,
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
} from "./types.js";

let ready = false;
let initialized: Promise<void> | undefined;
/** A module the runtime already compiled, instantiated on first use. */
let bundledModule: WebAssembly.Module | undefined;
/** A module compiled once in this realm and shared with workers. */
let compiledModule: WebAssembly.Module | undefined;
let compilingModule: Promise<WebAssembly.Module> | undefined;

/**
 * Supplies the compiled module for runtimes that import `.wasm` files as
 * modules, such as Cloudflare Workers, so the linter starts on first use
 * without `initLint()`. The `workerd` entry calls it.
 */
export function provideLintWasmModule(module: WebAssembly.Module): void {
  bundledModule = module;
  compiledModule = module;
}

async function resolveDefaultWasmInput(): Promise<URL> {
  return new URL("./wasm/texfolia_wasm_bg.wasm", import.meta.url);
}

/**
 * Fetches and compiles the `texfolia_wasm` WebAssembly module once, caching
 * the `WebAssembly.Module` so workers can instantiate it without re-fetching
 * or recompiling.
 */
export function getLintWasmModule(): Promise<WebAssembly.Module> {
  if (compiledModule) return Promise.resolve(compiledModule);
  if (bundledModule) return Promise.resolve(bundledModule);
  compilingModule ??= (async () => {
    const url = await resolveDefaultWasmInput();
    const mod =
      typeof WebAssembly.compileStreaming === "function"
        ? await WebAssembly.compileStreaming(fetch(url)).catch(async () =>
            WebAssembly.compile(await (await fetch(url)).arrayBuffer()),
          )
        : await WebAssembly.compile(await (await fetch(url)).arrayBuffer());
    compiledModule = mod;
    return mod;
  })().catch((error: unknown) => {
    compilingModule = undefined;
    throw error;
  });
  return compilingModule;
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
    const input: InitInput =
      options.wasmModule ?? options.wasmUrl ?? (await getLintWasmModule());
    if (input instanceof WebAssembly.Module) compiledModule = input;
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
      const count = doc.packOffsetDiagnostics(
        serializeRules(options.rules),
        options.path,
      );
      if (count === 0) return [];
      return decodePackedOffsetDiagnostics(
        count,
        doc.packedNumbers(),
        doc.packedStrings(),
        options.path,
      );
    },
    syntaxDiagnostics(options = {}) {
      if (disposed) return [];
      const count = doc.packOffsetSyntaxDiagnostics(
        serializeRules(options.rules),
        options.path,
      );
      if (count === 0) return [];
      return decodePackedOffsetDiagnostics(
        count,
        doc.packedNumbers(),
        doc.packedStrings(),
        options.path,
      );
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
 * Creates an incremental UTF-16 LaTeX analysis document in WebAssembly memory
 * that retains the event stream for symbol and outline extraction.
 * Call `dispose()` when the file leaves the project.
 */
export function createAnalysisDocument(text: string): AnalysisDocument {
  assertReady();
  const doc = WasmLatexDocument.forAnalysis(stringToUtf16(text));
  let disposed = false;
  return {
    setText(next) {
      if (disposed) return;
      doc.setText(stringToUtf16(next));
    },
    replace(from, to, replacement) {
      if (disposed) return;
      doc.replace(from, to, stringToUtf16(replacement));
    },
    symbols() {
      if (disposed) {
        return {
          labels: [],
          citations: [],
          references: [],
          includes: [],
          graphicsPaths: [],
          packages: [],
          outline: [],
        };
      }
      return JSON.parse(doc.symbols()) as DocumentSymbols;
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
    const count = doc.packDiagnostics(
      serializeRules(options.rules),
      options.path,
    );
    if (count === 0) return [];
    return decodePackedDiagnostics(
      count,
      doc.packedNumbers(),
      doc.packedStrings(),
      options.path,
    );
  } finally {
    doc.free();
  }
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
  assertReady();
  if (!files.length || !segments.length) return [];
  const flatSegments = new Uint32Array(segments.length * 4);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    flatSegments[i * 4] = seg.fileIndex;
    flatSegments[i * 4 + 1] = seg.combinedFrom;
    flatSegments[i * 4 + 2] = seg.combinedTo;
    flatSegments[i * 4 + 3] = seg.fileOffset;
  }
  const fileTexts = files.map((file) => file.text);
  const filePaths = files.map((file) => file.path ?? "");
  const fileRules = files.map((file) => serializeRules(file.rules) ?? "");
  return JSON.parse(
    wasmLintSpliced(combined, flatSegments, fileTexts, filePaths, fileRules),
  ) as Diagnostic[];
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
