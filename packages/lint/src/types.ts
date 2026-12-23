import type {
  Diagnostic,
  LintConfig,
  OffsetEdit,
  RuleLevel,
} from "@texfolia/latex";

import type { InitInput } from "./wasm/texfolia_wasm.js";

export type { OffsetEdit };

/** What kind of problem a rule finds, as in oxlint and Biome. */
export type RuleCategory =
  "correctness" | "suspicious" | "style" | "deprecated" | "pedantic";

/** Which fixes a rule offers. */
export type RuleFixKind = "safe" | "unsafe" | "mixed" | "none";

export type RuleMeta = {
  /** The rule's code: its name in `[lint.rules]` and in suppressions. */
  code: string;
  category: RuleCategory;
  /** Its level when `[lint.rules]` doesn't set one. */
  level: RuleLevel;
  fix: RuleFixKind;
  /** What it checks, in one sentence or two. */
  description: string;
};

/** Alias kept for compatibility with callers importing `Rule`. */
export type Rule = RuleMeta;

export type LintOptions = {
  /** Levels by rule code, such as a `texfolia.toml`'s `[lint.rules]`. */
  rules?: LintConfig["rules"];
  /** Set on each diagnostic: the file, relative to the project root. */
  path?: string;
};

export type FixOptions = LintOptions & {
  /** Apply unsafe fixes too. Default false: only safe ones. */
  unsafe?: boolean;
};

export type FixResult = {
  /** The fixed text. */
  output: string;
  /** How many fixes were applied. */
  fixed: number;
  /** The problems left in `output`. */
  diagnostics: Diagnostic[];
};

export type LintInitOptions = {
  /** Custom URL to `texfolia_wasm_bg.wasm`. Defaults to the bundled WASM asset. */
  wasmUrl?: string | URL;
  /** Preloaded WASM bytes, Response, or compiled `WebAssembly.Module`. */
  wasmModule?: InitInput | Promise<InitInput>;
};

/** A fix with UTF-16 offset edits, ready for an editor such as CodeMirror. */
export type OffsetFix = {
  title: string;
  edits: OffsetEdit[];
  safe: boolean;
};

/** A diagnostic with both UTF-16 offsets and 1-based line/column positions. */
export type OffsetDiagnostic = {
  source: Diagnostic["source"];
  code: string;
  severity: Diagnostic["severity"];
  message: string;
  path?: string;
  from: number;
  to: number;
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  fixes?: OffsetFix[];
};

/**
 * An incremental LaTeX document backed by `texfolia_core`. Keeps its own
 * UTF-16 buffer so each keystroke only sends the edited slice.
 */
export type LintSession = {
  /** Replace the UTF-16 range `[from, to)` with `text` and incrementally rescan. */
  replace(from: number, to: number, text: string): void;
  /** Current lint and syntax diagnostics with UTF-16 offsets and fixes. */
  diagnostics(options?: LintOptions): OffsetDiagnostic[];
  /** Current syntax-only diagnostics with UTF-16 offsets. */
  syntaxDiagnostics(options?: LintOptions): OffsetDiagnostic[];
  /**
   * The edits that apply the first eligible fix of each current problem, in
   * UTF-16 offsets sorted by position, to apply as one change: "Fix all".
   * Overlapping fixes wait for the next call.
   */
  fixEdits(options?: FixOptions): OffsetEdit[];
  /** Number of UTF-16 units rescanned by the last edit or initial parse. */
  scannedUnits(): number;
  /** Release the underlying document memory. */
  dispose(): void;
};

/** A symbol key with its UTF-16 offsets in the document. */
export type SymbolAt = {
  key: string;
  from: number;
  to: number;
};

/** An include-like directive extracted from a LaTeX file. */
export type IncludeSymbol = SymbolAt & {
  command: string;
};

/** One outline marker in document order: a section heading or an include. */
export type OutlineItem =
  | { kind: "section"; line: number; level: number; title: string }
  | { kind: "include"; target: string };

/** Extracted project-analysis symbols and outline markers for one LaTeX document. */
export type DocumentSymbols = {
  labels: string[];
  citations: SymbolAt[];
  references: SymbolAt[];
  includes: IncludeSymbol[];
  graphicsPaths: string[];
  packages: string[];
  /** Commands the document defines, with their backslash. */
  commands: string[];
  outline: OutlineItem[];
};

/**
 * An incremental LaTeX analysis document backed by `texfolia_core`.
 * Retains the event stream so symbols and outline markers are extracted
 * without re-scanning unchanged chunks.
 */
export type AnalysisDocument = {
  /** Incrementally update the document to `text` via minimal prefix/suffix diff. */
  setText(text: string): void;
  /** Replace the UTF-16 range `[from, to)` with `text` and incrementally rescan. */
  replace(from: number, to: number, text: string): void;
  /** Extract labels, refs, citations, includes, graphicsPaths, packages, commands, and outline items. */
  symbols(): DocumentSymbols;
  /** Release the underlying document memory. */
  dispose(): void;
};

/** What a syntax node is. */
export type SyntaxKind =
  /** Words, numbers, punctuation and the spaces after them. */
  | "text"
  | "space"
  /** A line break and the next line's indentation. */
  | "newline"
  /** White space with a blank line in it, which ends a paragraph. */
  | "blank"
  | "comment"
  /** A control symbol, such as `\%`. */
  | "escape"
  /** `\\`, with its star and option. */
  | "line-break"
  /** An accent with what it applies to, such as `\'e`. */
  | "accent"
  /** `\verb` and the like, or the body of a verbatim environment. */
  | "verbatim"
  /** A command. Its arguments are its children. */
  | "command"
  | "group"
  /** An optional argument in brackets. */
  | "option"
  /** Its arguments are its first children, before `inner`. */
  | "environment"
  | "math-environment"
  | "inline-math"
  | "display-math"
  /** A brace, math delimiter, `\begin` or `\end` without its other half. */
  | "stray";

/** A node of a LaTeX syntax tree, in UTF-16 offsets. Siblings touch. */
export type SyntaxNode = {
  kind: SyntaxKind;
  from: number;
  to: number;
  /**
   * What is between the delimiters, after a command's name or after an
   * environment's arguments.
   */
  inner: { from: number; to: number };
  /** The name of a command, without its star, or of an environment. */
  name: string;
  children: SyntaxNode[];
};

/** One contiguous slice of a spliced multi-file buffer. */
export type SplicedSegment = {
  fileIndex: number;
  combinedFrom: number;
  combinedTo: number;
  fileOffset: number;
};

/** Metadata for one file participating in a spliced multi-file lint pass. */
export type SplicedFileInput = {
  text: string;
  path?: string;
  rules?: LintOptions["rules"];
};
