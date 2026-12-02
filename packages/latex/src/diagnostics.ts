import * as v from "valibot";

/** How serious a diagnostic is, matching CodeMirror's and LSP's levels. */
export const diagnosticSeveritySchema = v.picklist([
  "error",
  "warning",
  "info",
  "hint",
]);
export type DiagnosticSeverity = v.InferOutput<typeof diagnosticSeveritySchema>;

/**
 * The tool that reported a diagnostic. `compile` is for TeX's own messages,
 * which the Texfolia compiler reads from the build log. `project` is for
 * checks across a project's files, such as undefined labels and citations.
 */
export const diagnosticSourceSchema = v.picklist([
  "syntax",
  "lint",
  "fmt",
  "prose",
  "config",
  "compile",
  "project",
]);
export type DiagnosticSource = v.InferOutput<typeof diagnosticSourceSchema>;

const line = v.pipe(v.number(), v.integer(), v.minValue(1));
const column = v.pipe(v.number(), v.integer(), v.minValue(1));

/** A replacement of the text from `line:column` up to `endLine:endColumn`. */
export const textEditSchema = v.object({
  line,
  column,
  endLine: line,
  endColumn: column,
  /** The text that replaces the range. Empty deletes it. */
  text: v.string(),
});
export type TextEdit = v.InferOutput<typeof textEditSchema>;

/** A change that resolves a diagnostic, applied as one step. */
export const diagnosticFixSchema = v.object({
  /** What the fix does, such as `Close the environment`. */
  title: v.string(),
  /** Edits to the diagnostic's file. They don't overlap. */
  edits: v.array(textEditSchema),
  /**
   * True when the fix only corrects the problem reported and keeps what the
   * author meant. `texfolia lint --fix` applies safe fixes; the others need
   * `--unsafe-fixes`. Absent means unsafe.
   */
  safe: v.optional(v.boolean()),
});
export type DiagnosticFix = v.InferOutput<typeof diagnosticFixSchema>;

/**
 * One problem in a source file, in the format every Texfolia toolchain tool
 * reports: the editor, the CLI and the language server all read this shape.
 *
 * Lines and columns are 1-based. Columns count UTF-16 code units, as
 * JavaScript strings, CodeMirror and LSP's default encoding do. The range ends
 * before `endLine:endColumn`. Without `column`, the diagnostic covers whole
 * lines, from `line` to `endLine` (or just `line`): compile diagnostics only
 * know a line.
 */
export const diagnosticSchema = v.object({
  source: diagnosticSourceSchema,
  /**
   * A stable id for the kind of problem, such as a lint rule's name
   * (`unmatched-brace`). Config files and suppressions refer to it.
   */
  code: v.string(),
  severity: diagnosticSeveritySchema,
  /** One sentence, without a trailing period. */
  message: v.string(),
  /** The file, relative to the project root. Absent for unnamed input. */
  path: v.optional(v.string()),
  line,
  column: v.optional(column),
  endLine: v.optional(line),
  endColumn: v.optional(column),
  /** Ways to fix the problem, best first. */
  fixes: v.optional(v.array(diagnosticFixSchema)),
  /**
   * Facts about the problem that actions on it need, as JSON values, such as
   * the undefined key of an `unknown-citation`. Each code defines its own,
   * like LSP's `Diagnostic.data`.
   */
  data: v.optional(v.record(v.string(), v.unknown())),
});
export type Diagnostic = v.InferOutput<typeof diagnosticSchema>;

/** A diagnostic in a named file, as a project's tools report them. */
export type FileDiagnostic = Diagnostic & { path: string };

/** A line and column, both 1-based; the column counts UTF-16 code units. */
export type Position = { line: number; column: number };

/**
 * Converts between string offsets and positions in one text. Build it once
 * per text: each lookup is a binary search over the line starts.
 */
export class LineIndex {
  // The offset where each line starts, and where its text ends (before the
  // line break: "\n", "\r" or "\r\n").
  readonly #starts: number[] = [0];
  readonly #ends: number[] = [];

  constructor(text: string) {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code !== 10 && code !== 13) continue;
      this.#ends.push(i);
      if (code === 13 && text.charCodeAt(i + 1) === 10) i++;
      this.#starts.push(i + 1);
    }
    this.#ends.push(text.length);
  }

  /** The number of lines; an empty text has one. */
  get lines(): number {
    return this.#starts.length;
  }

  /** The position of `offset`, clamped to the text. */
  position(offset: number): Position {
    const at = Math.max(0, Math.min(offset, this.#ends.at(-1)!));
    let low = 0;
    let high = this.#starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.#starts[mid]! <= at) low = mid;
      else high = mid - 1;
    }
    return { line: low + 1, column: at - this.#starts[low]! + 1 };
  }

  /**
   * The offset of a position. Lines past the end clamp to the last line, and
   * columns past a line's end clamp to the end of its text.
   */
  offset({ line, column }: Position): number {
    const index = this.#index(line);
    return Math.min(
      this.#starts[index]! + Math.max(column, 1) - 1,
      this.#ends[index]!,
    );
  }

  /** The offset of the start of a 1-based line. */
  lineStart(line: number): number {
    return this.#starts[this.#index(line)]!;
  }

  /** The offset of the end of a 1-based line's text, before its line break. */
  lineEnd(line: number): number {
    return this.#ends[this.#index(line)]!;
  }

  #index(line: number): number {
    return Math.max(0, Math.min(line, this.#starts.length) - 1);
  }
}

type Range = Pick<Diagnostic, "line" | "column" | "endLine" | "endColumn">;

/** The range of the text from offset `from` up to `to`. */
export function rangeOf(
  index: LineIndex,
  from: number,
  to: number,
): Required<Range> {
  const start = index.position(from);
  const end = index.position(Math.max(from, to));
  return {
    line: start.line,
    column: start.column,
    endLine: end.line,
    endColumn: end.column,
  };
}

/**
 * The offsets a diagnostic or edit covers in its text. Without `column`, it
 * covers its lines' text, up to the last line's break.
 */
export function offsetsOf(
  index: LineIndex,
  range: Range,
): { from: number; to: number } {
  const endLine = range.endLine ?? range.line;
  if (range.column === undefined)
    return { from: index.lineStart(range.line), to: index.lineEnd(endLine) };
  const from = index.offset({ line: range.line, column: range.column });
  const to =
    range.endColumn === undefined
      ? index.lineEnd(endLine)
      : index.offset({ line: endLine, column: range.endColumn });
  return { from, to: Math.max(from, to) };
}

/**
 * A diagnostic as a Language Server Protocol `Diagnostic`, with 0-based
 * positions in UTF-16 code units. A whole-line diagnostic needs the text's
 * `LineIndex` to find where its last line ends.
 */
export function toLspDiagnostic(diagnostic: Diagnostic, index?: LineIndex) {
  const endLine = diagnostic.endLine ?? diagnostic.line;
  const endCharacter =
    diagnostic.column !== undefined && diagnostic.endColumn !== undefined
      ? diagnostic.endColumn - 1
      : index
        ? index.lineEnd(endLine) - index.lineStart(endLine)
        : 0;
  const end =
    diagnostic.column === undefined && !index
      ? { line: endLine, character: 0 }
      : { line: endLine - 1, character: endCharacter };
  return {
    range: {
      start: {
        line: diagnostic.line - 1,
        character: (diagnostic.column ?? 1) - 1,
      },
      end,
    },
    severity: lspSeverity[diagnostic.severity],
    code: diagnostic.code,
    source: `texfolia ${diagnostic.source}`,
    message: diagnostic.message,
  };
}

const lspSeverity = { error: 1, warning: 2, info: 3, hint: 4 } as const;

/**
 * A diagnostic as one line of command-line output:
 * `path:line:column: severity[code]: message`.
 */
export function formatDiagnostic(diagnostic: Diagnostic): string {
  const where = [
    diagnostic.path ?? "<input>",
    diagnostic.line,
    ...(diagnostic.column === undefined ? [] : [diagnostic.column]),
  ].join(":");
  return `${where}: ${diagnostic.severity}[${diagnostic.code}]: ${diagnostic.message}`;
}

export type ApplyFixesOptions = {
  /** Apply unsafe fixes too. Default false: only fixes marked `safe`. */
  unsafe?: boolean;
};

/** An edit by string offsets, as editors such as CodeMirror take them. */
export type OffsetEdit = { from: number; to: number; text: string };

/**
 * The edits of the first applicable fix of each diagnostic, by offset in
 * `text`, the text the diagnostics were reported for, sorted by position. A
 * fix whose edits overlap one already chosen is left out; run the tool again
 * on the result to get it.
 */
export function fixEdits(
  text: string,
  diagnostics: readonly Diagnostic[],
  options: ApplyFixesOptions = {},
): { edits: OffsetEdit[]; applied: number } {
  const index = new LineIndex(text);
  const chosen: OffsetEdit[] = [];
  // Two insertions at one offset conflict too: their order would be a guess.
  const overlap = (a: OffsetEdit, b: OffsetEdit) =>
    a.from === b.from || (a.from < b.to && b.from < a.to);
  let applied = 0;
  for (const diagnostic of diagnostics) {
    const fix = diagnostic.fixes?.find((fix) => fix.safe || options.unsafe);
    if (!fix) continue;
    const edits = fix.edits.map((edit) => ({
      ...offsetsOf(index, edit),
      text: edit.text,
    }));
    if (edits.some((edit) => chosen.some((other) => overlap(edit, other))))
      continue;
    chosen.push(...edits);
    applied++;
  }
  return { edits: chosen.sort((a, b) => a.from - b.from), applied };
}

/**
 * Applies the first applicable fix of each diagnostic to `text`, as
 * `fixEdits` chooses them. Returns the new text and how many fixes were
 * applied.
 */
export function applyFixes(
  text: string,
  diagnostics: readonly Diagnostic[],
  options: ApplyFixesOptions = {},
): { output: string; applied: number } {
  const { edits, applied } = fixEdits(text, diagnostics, options);
  const parts: string[] = [];
  let at = 0;
  for (const edit of edits) {
    parts.push(text.slice(at, edit.from), edit.text);
    at = edit.to;
  }
  parts.push(text.slice(at));
  return { output: parts.join(""), applied };
}
