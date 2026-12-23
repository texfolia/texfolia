import type {
  Diagnostic,
  OffsetEdit,
  ParseConfigResult,
  RuleLevel,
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
  SplicedFileInput,
  SplicedSegment,
  SyntaxKind,
  SyntaxNode,
} from "./types.js";
import {
  fix as wasmFixText,
  LatexDocument as WasmLatexDocument,
  lintSpliced as wasmLintSpliced,
  parseConfig as wasmParseConfig,
  parseSyntax as wasmParseSyntax,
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

/** Decodes the buffer from packOffsetDiagnostics or packOffsetSyntaxDiagnostics. */
export function decodePackedOffsetDiagnostics(
  count: number,
  numbers: Uint32Array,
  strings: string,
  path: string | undefined,
): OffsetDiagnostic[] {
  return decodePacked(
    count,
    numbers,
    strings,
    path,
    (number, source, code, severity, message) => ({
      source,
      code,
      severity,
      message,
      from: number(),
      to: number(),
      line: number(),
    }),
    (number, text) => ({ from: number(), to: number(), text: text() }),
  );
}

/** Decodes the buffer from packDiagnostics or packSyntaxDiagnostics. */
export function decodePackedDiagnostics(
  count: number,
  numbers: Uint32Array,
  strings: string,
  path: string | undefined,
): Diagnostic[] {
  return decodePacked(
    count,
    numbers,
    strings,
    path,
    (number, source, code, severity, message) => ({
      source,
      code,
      severity,
      message,
      line: number(),
    }),
    (number, text) => ({
      line: number(),
      column: number(),
      endLine: number(),
      endColumn: number(),
      text: text(),
    }),
  );
}

type DiagnosticFields = Omit<Diagnostic, "fixes">;

function decodePacked<Fields extends DiagnosticFields, Edit>(
  count: number,
  numbers: Uint32Array,
  strings: string,
  path: string | undefined,
  readDiagnostic: (
    number: () => number,
    source: Diagnostic["source"],
    code: string,
    severity: Diagnostic["severity"],
    message: string,
  ) => Fields,
  readEdit: (number: () => number, text: () => string) => Edit,
) {
  type Fix = { title: string; edits: Edit[]; safe: boolean };
  type Decoded = Fields & { fixes?: Fix[] };
  const result: Decoded[] = [];
  let numberOffset = 0;
  let textOffset = 0;
  const number = () => numbers[numberOffset++]!;
  const text = () => {
    const length = number();
    const value = strings.slice(textOffset, textOffset + length);
    textOffset += length;
    return value;
  };

  for (let i = 0; i < count; i++) {
    const source = diagnosticSources[number()] ?? "lint";
    const codeId = number();
    const code = codeId === 0xffff_ffff ? text() : (rules[codeId]?.code ?? "");
    const severity = diagnosticSeverities[number()] ?? "warning";
    const message = text();
    const hasPath = number();
    const diagnostic: Decoded = readDiagnostic(
      number,
      source,
      code,
      severity,
      message,
    );
    const column = number();
    const endLine = number();
    const endColumn = number();
    const fixCount = number();
    if (hasPath && path !== undefined) diagnostic.path = path;
    if (column !== 0) diagnostic.column = column;
    if (endLine !== 0) diagnostic.endLine = endLine;
    if (endColumn !== 0) diagnostic.endColumn = endColumn;
    if (fixCount > 0) {
      diagnostic.fixes = [];
      for (let f = 0; f < fixCount; f++) {
        const safe = number() !== 0;
        const title = text();
        const editCount = number();
        const edits: Edit[] = [];
        for (let e = 0; e < editCount; e++) edits.push(readEdit(number, text));
        diagnostic.fixes.push({ title, edits, safe });
      }
    }
    result.push(diagnostic);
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
    fixEdits(options = {}) {
      if (disposed) return [];
      return JSON.parse(
        doc.fixEdits(
          serializeRules(options.rules),
          options.path,
          options.unsafe ?? false,
        ),
      ) as OffsetEdit[];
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
          commands: [],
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

// In the order of `SyntaxKind` in crates/texfolia_core/src/syntax.rs.
const syntaxKinds: readonly SyntaxKind[] = [
  "text",
  "space",
  "newline",
  "blank",
  "comment",
  "escape",
  "line-break",
  "accent",
  "verbatim",
  "command",
  "group",
  "option",
  "environment",
  "math-environment",
  "inline-math",
  "display-math",
  "stray",
];

/** The syntax tree of a document, parsed with WebAssembly. */
export function wasmSyntaxTree(text: string): SyntaxNode[] {
  const numbers = wasmParseSyntax(stringToUtf16(text));
  let index = 0;
  const siblings = (end: number) => {
    const nodes: SyntaxNode[] = [];
    while (index < end) {
      const at = index * 8;
      index++;
      nodes.push({
        kind: syntaxKinds[numbers[at]!]!,
        from: numbers[at + 1]!,
        to: numbers[at + 2]!,
        inner: { from: numbers[at + 3]!, to: numbers[at + 4]! },
        name: text.slice(numbers[at + 5], numbers[at + 6]),
        children: siblings(numbers[at + 7]!),
      });
    }
    return nodes;
  };
  return siblings(numbers.length / 8);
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

/** Lints and applies fixes with WebAssembly. */
export function wasmFix(text: string, options: FixOptions = {}): FixResult {
  return JSON.parse(
    wasmFixText(
      text,
      serializeRules(options.rules),
      options.path,
      options.unsafe ?? false,
    ),
  ) as FixResult;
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
