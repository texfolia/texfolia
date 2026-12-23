import type { Diagnostic, ParseConfigResult } from "@texfolia/latex";

import {
  createWasmAnalysisDocument,
  createWasmLintDocument,
  decodePackedDiagnostics,
  decodePackedOffsetDiagnostics,
  ruleLevel,
  rules,
  rulesByCode,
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
  SplicedFileInput,
  SplicedSegment,
  SyntaxNode,
} from "./types.js";
import initWasm, { type InitInput, initSync } from "./wasm/texfolia_wasm.js";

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
  return createWasmLintDocument(text);
}

/**
 * Creates an incremental UTF-16 LaTeX analysis document in WebAssembly memory
 * that retains the event stream for symbol and outline extraction.
 * Call `dispose()` when the file leaves the project.
 */
export function createAnalysisDocument(text: string): AnalysisDocument {
  assertReady();
  return createWasmAnalysisDocument(text);
}

/**
 * Lints a LaTeX document and returns its problems in source order.
 * In browsers, call `await initLint()` once before calling `lint()`.
 */
export function lint(text: string, options: LintOptions = {}): Diagnostic[] {
  assertReady();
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
  assertReady();
  return wasmLintSplicedFiles(combined, segments, files);
}

/**
 * Parses a LaTeX document into the Rust core's syntax tree, whose leaves cover
 * the source exactly. In browsers, call `await initLint()` once first.
 */
export function parseSyntax(text: string): SyntaxNode[] {
  assertReady();
  return wasmSyntaxTree(text);
}

/**
 * Reads a `texfolia.toml` with the Rust core's parser, the one the
 * `texfolia` command and its language server use, so every tool reports the
 * same settings and the same problems. In browsers, call `await initLint()`
 * once first.
 */
export function parseConfig(text: string, path?: string): ParseConfigResult {
  assertReady();
  return wasmParseConfigFile(text, path);
}

/**
 * Lints and applies fixes until none apply, at most ten rounds.
 */
export function fix(text: string, options: FixOptions = {}): FixResult {
  assertReady();
  return wasmFix(text, options);
}
