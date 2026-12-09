import {
  applyFixes,
  type ApplyFixesOptions,
  type Diagnostic,
  type DiagnosticFix,
  type OffsetEdit,
  type ParseConfigResult,
  type RuleLevel,
  type TextEdit,
} from "@texfolia/latex";

import { rules, rulesByCode } from "./rules.js";
import type {
  AnalysisDocument,
  DocumentSymbols,
  FixOptions,
  FixResult,
  LintOptions,
  LintSession,
  OffsetDiagnostic,
  OffsetFix,
  SplicedFileInput,
  SplicedSegment,
} from "./types.js";
import {
  LatexDocument as WasmLatexDocument,
  lintSpliced as wasmLintSpliced,
  parseConfig as wasmParseConfig,
} from "./wasm/texfolia_wasm.js";

export { rules, rulesByCode };

/** Encode a JS string into a `Uint16Array` preserving exact UTF-16 code units. */
export function stringToUtf16(text: string): Uint16Array {
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) units[i] = text.charCodeAt(i);
  return units;
}

/** A rule's level: the configured one, or its default. */
export function ruleLevel(
  code: string,
  configured?: LintOptions["rules"],
): RuleLevel {
  return configured?.[code] ?? rulesByCode.get(code)?.level ?? "off";
}

/** The codes in a `[lint.rules]` table that no rule has. */
export function unknownRules(configured: LintOptions["rules"]): string[] {
  return Object.keys(configured ?? {}).filter((code) => !rulesByCode.has(code));
}

/**
 * Computes non-overlapping offset edits for the first applicable fix of each
 * diagnostic, sorted by position. Avoids line/column conversion for editors
 * that already have `OffsetDiagnostic[]`.
 */
export function offsetFixEdits(
  diagnostics: readonly OffsetDiagnostic[],
  options: ApplyFixesOptions = {},
): { edits: OffsetEdit[]; applied: number } {
  const chosen: OffsetEdit[] = [];
  const overlap = (a: OffsetEdit, b: OffsetEdit) =>
    a.from === b.from || (a.from < b.to && b.from < a.to);
  let applied = 0;
  for (const diagnostic of diagnostics) {
    const fix = diagnostic.fixes?.find((fix) => fix.safe || options.unsafe);
    if (!fix || !fix.edits.length) continue;
    if (fix.edits.some((edit) => chosen.some((other) => overlap(edit, other))))
      continue;
    chosen.push(...fix.edits);
    applied++;
  }
  return { edits: chosen.sort((a, b) => a.from - b.from), applied };
}

/**
 * Lints and applies fixes until none apply, at most ten rounds: one fix can
 * reveal another, and overlapping fixes wait for the next round.
 */
export function runFix(
  lintFn: (text: string, options?: LintOptions) => Diagnostic[],
  text: string,
  options: FixOptions = {},
): FixResult {
  let output = text;
  let fixed = 0;
  let diagnostics = lintFn(output, options);
  for (let round = 0; round < 10; round++) {
    const result = applyFixes(output, diagnostics, { unsafe: options.unsafe });
    if (!result.applied || result.output === output) break;
    output = result.output;
    fixed += result.applied;
    diagnostics = lintFn(output, options);
  }
  return { output, fixed, diagnostics };
}

const serializedRulesCache = new WeakMap<object, string | undefined>();

/** Serialize configured rule levels for WASM, omitting undefined entries. */
export function serializeRules(
  configured: LintOptions["rules"],
): string | undefined {
  if (!configured) return undefined;
  if (serializedRulesCache.has(configured)) {
    return serializedRulesCache.get(configured);
  }
  const entries = Object.entries(configured).filter(
    (entry): entry is [string, RuleLevel] => entry[1] !== undefined,
  );
  const serialized = entries.length
    ? JSON.stringify(Object.fromEntries(entries))
    : undefined;
  serializedRulesCache.set(configured, serialized);
  return serialized;
}

const diagnosticSources: readonly Diagnostic["source"][] = [
  "lint",
  "syntax",
  "project",
  "compile",
  "config",
];

const diagnosticSeverities: readonly Diagnostic["severity"][] = [
  "error",
  "warning",
  "info",
  "hint",
];

/**
 * Decodes the compact flat numeric + string representation emitted by
 * `LatexDocument.packOffsetDiagnostics` / `packOffsetSyntaxDiagnostics`.
 */
export function decodePackedOffsetDiagnostics(
  count: number,
  numbers: Uint32Array,
  strings: string,
  path: string | undefined,
): OffsetDiagnostic[] {
  if (count === 0) return [];
  const result: OffsetDiagnostic[] = [];
  let ni = 0;
  let si = 0;
  for (let i = 0; i < count; i++) {
    const source = diagnosticSources[numbers[ni++]!] ?? "lint";
    const codeId = numbers[ni++]!;
    let code: string;
    if (codeId === 0xffff_ffff) {
      const codeLen = numbers[ni++]!;
      code = strings.slice(si, si + codeLen);
      si += codeLen;
    } else {
      code = rules[codeId]?.code ?? "";
    }
    const severity = diagnosticSeverities[numbers[ni++]!] ?? "warning";
    const messageLen = numbers[ni++]!;
    const message = strings.slice(si, si + messageLen);
    si += messageLen;
    const hasPath = numbers[ni++]!;
    const from = numbers[ni++]!;
    const to = numbers[ni++]!;
    const line = numbers[ni++]!;
    const column = numbers[ni++]!;
    const endLine = numbers[ni++]!;
    const endColumn = numbers[ni++]!;
    const fixCount = numbers[ni++]!;

    const diag: OffsetDiagnostic = {
      source,
      code,
      severity,
      message,
      from,
      to,
      line,
    };
    if (hasPath && path !== undefined) diag.path = path;
    if (column !== 0) diag.column = column;
    if (endLine !== 0) diag.endLine = endLine;
    if (endColumn !== 0) diag.endColumn = endColumn;

    if (fixCount > 0) {
      const fixes: OffsetFix[] = [];
      for (let f = 0; f < fixCount; f++) {
        const safe = numbers[ni++]! !== 0;
        const titleLen = numbers[ni++]!;
        const title = strings.slice(si, si + titleLen);
        si += titleLen;
        const editCount = numbers[ni++]!;
        const edits: OffsetEdit[] = [];
        for (let e = 0; e < editCount; e++) {
          const editFrom = numbers[ni++]!;
          const editTo = numbers[ni++]!;
          const textLen = numbers[ni++]!;
          const text = strings.slice(si, si + textLen);
          si += textLen;
          edits.push({ from: editFrom, to: editTo, text });
        }
        fixes.push({ title, edits, safe });
      }
      diag.fixes = fixes;
    }
    result.push(diag);
  }
  return result;
}

/**
 * Decodes the compact flat numeric + string representation emitted by
 * `LatexDocument.packDiagnostics` / `packSyntaxDiagnostics`.
 */
export function decodePackedDiagnostics(
  count: number,
  numbers: Uint32Array,
  strings: string,
  path: string | undefined,
): Diagnostic[] {
  if (count === 0) return [];
  const result: Diagnostic[] = [];
  let ni = 0;
  let si = 0;
  for (let i = 0; i < count; i++) {
    const source = diagnosticSources[numbers[ni++]!] ?? "lint";
    const codeId = numbers[ni++]!;
    let code: string;
    if (codeId === 0xffff_ffff) {
      const codeLen = numbers[ni++]!;
      code = strings.slice(si, si + codeLen);
      si += codeLen;
    } else {
      code = rules[codeId]?.code ?? "";
    }
    const severity = diagnosticSeverities[numbers[ni++]!] ?? "warning";
    const messageLen = numbers[ni++]!;
    const message = strings.slice(si, si + messageLen);
    si += messageLen;
    const hasPath = numbers[ni++]!;
    const line = numbers[ni++]!;
    const column = numbers[ni++]!;
    const endLine = numbers[ni++]!;
    const endColumn = numbers[ni++]!;
    const fixCount = numbers[ni++]!;

    const diag: Diagnostic = {
      source,
      code,
      severity,
      message,
      line,
    };
    if (hasPath && path !== undefined) diag.path = path;
    if (column !== 0) diag.column = column;
    if (endLine !== 0) diag.endLine = endLine;
    if (endColumn !== 0) diag.endColumn = endColumn;

    if (fixCount > 0) {
      const fixes: DiagnosticFix[] = [];
      for (let f = 0; f < fixCount; f++) {
        const safe = numbers[ni++]! !== 0;
        const titleLen = numbers[ni++]!;
        const title = strings.slice(si, si + titleLen);
        si += titleLen;
        const editCount = numbers[ni++]!;
        const edits: TextEdit[] = [];
        for (let e = 0; e < editCount; e++) {
          const editLine = numbers[ni++]!;
          const editCol = numbers[ni++]!;
          const editEndLine = numbers[ni++]!;
          const editEndCol = numbers[ni++]!;
          const textLen = numbers[ni++]!;
          const text = strings.slice(si, si + textLen);
          si += textLen;
          const edit: TextEdit = {
            line: editLine,
            column: editCol,
            endLine: editEndLine,
            endColumn: editEndCol,
            text,
          };
          edits.push(edit);
        }
        fixes.push({ title, edits, safe });
      }
      diag.fixes = fixes;
    }
    result.push(diag);
  }
  return result;
}

// The WebAssembly backend, shared by the browser and Node entries. Callers
// initialize the module first.

/** An incremental UTF-16 lint document in WebAssembly memory. */
export function createWasmLintDocument(text: string): LintSession {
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
 * An incremental UTF-16 analysis document in WebAssembly memory that keeps
 * the event stream for symbol and outline extraction.
 */
export function createWasmAnalysisDocument(text: string): AnalysisDocument {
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

/** Lints a document with WebAssembly. */
export function wasmLint(
  text: string,
  options: LintOptions = {},
): Diagnostic[] {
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

/** Lints a spliced multi-file buffer with WebAssembly. */
export function wasmLintSplicedFiles(
  combined: string,
  segments: readonly SplicedSegment[],
  files: readonly SplicedFileInput[],
): Diagnostic[] {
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

/** Reads a `texfolia.toml` with WebAssembly. */
export function wasmParseConfigFile(
  text: string,
  path?: string,
): ParseConfigResult {
  return JSON.parse(wasmParseConfig(text, path)) as ParseConfigResult;
}
