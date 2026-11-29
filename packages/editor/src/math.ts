import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { MATH_ENVS } from "@texfolia/codemirror-lang-latex";

import { maskLatexSource } from "./analysis.js";

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

export type MathDelimiter = "$" | "\\(" | "$$" | "\\[" | "environment";

export type MathRange = {
  /** Start offset in the document (inclusive, including opening delimiter/\\begin). */
  from: number;
  /** End offset in the document (exclusive, including closing delimiter/\\end). */
  to: number;
  /** Whether the formula should be rendered in display mode. */
  displayMode: boolean;
  /** Which delimiter or environment form wrapped this formula. */
  delimiter: MathDelimiter;
  /** Environment name when `delimiter === "environment"` (e.g. `equation`, `align*`). */
  environment?: string;
  /**
   * The TeX source ready to pass to a math renderer:
   * - Delimited math (`$...$`, `\(...\)`, `$$...$$`, `\[...\]`): inner body.
   * - `\begin{math}` / `\begin{displaymath}`: inner body.
   * - Other math environments (`equation`, `align*`, `gather`, ...): full `\begin{env}...\end{env}`.
   */
  tex: string;
};

export type LatexMacroMap = Record<string, string>;

const mathNodeNames = new Set(["InlineMath", "DisplayMath", "MathEnvironment"]);

function extractMathRange(
  state: EditorState,
  node: SyntaxNode,
): MathRange | null {
  const { name, from, to } = node;
  if (from >= to) return null;

  if (name === "InlineMath") {
    const first = node.firstChild;
    const last = node.lastChild;
    if (!first || !last || first === last) return null;

    if (
      first.name === "SingleDollar" &&
      last.name === "SingleDollar" &&
      first.to - first.from === 1 &&
      last.to - last.from === 1
    ) {
      const tex = state.sliceDoc(first.to, last.from);
      if (!tex.trim()) return null;
      return { from, to, displayMode: false, delimiter: "$", tex };
    }

    if (
      first.name === "OpenInlineMath" &&
      last.name === "CloseInlineMath" &&
      first.to - first.from === 2 &&
      last.to - last.from === 2
    ) {
      const tex = state.sliceDoc(first.to, last.from);
      if (!tex.trim()) return null;
      return { from, to, displayMode: false, delimiter: "\\(", tex };
    }

    return null;
  }

  if (name === "DisplayMath") {
    const first = node.firstChild;
    const last = node.lastChild;
    if (!first || !last || first === last) return null;

    if (
      first.name === "DoubleDollar" &&
      last.name === "DoubleDollar" &&
      first.to - first.from === 2 &&
      last.to - last.from === 2
    ) {
      const tex = state.sliceDoc(first.to, last.from);
      if (!tex.trim()) return null;
      return { from, to, displayMode: true, delimiter: "$$", tex };
    }

    if (
      first.name === "OpenDisplayMath" &&
      last.name === "CloseDisplayMath" &&
      first.to - first.from === 2 &&
      last.to - last.from === 2
    ) {
      const tex = state.sliceDoc(first.to, last.from);
      if (!tex.trim()) return null;
      return { from, to, displayMode: true, delimiter: "\\[", tex };
    }

    return null;
  }

  if (name === "MathEnvironment") {
    const begin = node.getChild("BeginMathEnv");
    const end = node.getChild("EndEnv");
    if (!begin || !end || end.from === end.to) return null;

    const envNameNode = begin.getChild("EnvName");
    if (!envNameNode) return null;
    const environment = state.sliceDoc(envNameNode.from, envNameNode.to).trim();
    if (!environment || !MATH_ENVS.has(environment)) return null;

    // Verify matching \end{env} name (not an error-recovered or mismatched end).
    const endNameNode = end.getChild("EnvName");
    if (!endNameNode) return null;
    const endName = state.sliceDoc(endNameNode.from, endNameNode.to).trim();
    if (endName !== environment) return null;

    const body = state.sliceDoc(begin.to, end.from);
    if (!body.trim()) return null;

    if (environment === "math") {
      return {
        from,
        to,
        displayMode: false,
        delimiter: "environment",
        environment,
        tex: body,
      };
    }

    if (environment === "displaymath") {
      return {
        from,
        to,
        displayMode: true,
        delimiter: "environment",
        environment,
        tex: body,
      };
    }

    return {
      from,
      to,
      displayMode: true,
      delimiter: "environment",
      environment,
      tex: state.sliceDoc(from, to),
    };
  }

  return null;
}

/**
 * Finds top-level math ranges (inline math, display math, and math environments)
 * in a CodeMirror state using the LaTeX syntax tree. Nested math environments
 * (such as `split` or `cases` inside `equation`) are included in their enclosing
 * math range rather than returned separately.
 */
export function findMathRanges(
  state: EditorState,
  from = 0,
  to = state.doc.length,
): MathRange[] {
  const ranges: MathRange[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter(nodeRef) {
      if (!mathNodeNames.has(nodeRef.name)) return;
      const range = extractMathRange(state, nodeRef.node);
      if (range) {
        ranges.push(range);
        return false;
      }
      return;
    },
  });
  return ranges;
}

function outermostMathNode(node: SyntaxNode | null): SyntaxNode | null {
  let outermost: SyntaxNode | null = null;
  for (let current = node; current; current = current.parent) {
    if (mathNodeNames.has(current.name)) outermost = current;
  }
  return outermost;
}

/**
 * Returns the outermost math range containing `pos`, or `null` if `pos` is not
 * inside a math formula.
 *
 * When `strict` is true (useful for cursor-triggered previews), positions right
 * on the outer boundary (`pos === from` or `pos === to`) are excluded so typing
 * prose immediately before or after `$...$` does not keep the preview open.
 */
export function mathRangeAt(
  state: EditorState,
  pos: number,
  options?: { strict?: boolean },
): MathRange | null {
  const tree = syntaxTree(state);
  const candidate =
    outermostMathNode(tree.resolveInner(pos, 1)) ??
    outermostMathNode(tree.resolveInner(pos, -1));
  if (!candidate) return null;

  const range = extractMathRange(state, candidate);
  if (!range) return null;

  if (options?.strict) {
    if (pos <= range.from || pos >= range.to) return null;
  } else if (pos < range.from || pos > range.to) {
    return null;
  }

  return range;
}

function skipWhitespace(source: string, index: number): number {
  let i = index;
  while (i < source.length && /\s/.test(source[i]!)) i++;
  return i;
}

/** Reads a balanced `{...}` group starting at `index`, returning its inner content and next offset. */
function readBalancedBraces(
  source: string,
  index: number,
): { value: string; next: number } | null {
  if (source[index] !== "{") return null;
  let depth = 0;
  let i = index;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      // Skip escaped character (e.g. \{ or \}).
      i += 2;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return { value: source.slice(index + 1, i), next: i + 1 };
      }
    }
    i++;
  }
  return null;
}

/** Reads a `[...]` bracket group starting at `index`. */
function readBrackets(
  source: string,
  index: number,
): { value: string; next: number } | null {
  if (source[index] !== "[") return null;
  let depth = 0;
  let i = index;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        return { value: source.slice(index + 1, i), next: i + 1 };
      }
    }
    i++;
  }
  return null;
}

/** Reads a macro name like `{\R}` or `\R` starting at `index`. */
function readMacroName(
  source: string,
  index: number,
): { name: string; next: number } | null {
  const i = skipWhitespace(source, index);
  if (source[i] === "{") {
    const braced = readBalancedBraces(source, i);
    if (!braced) return null;
    const trimmed = braced.value.trim();
    if (!/^\\[a-zA-Z@]+$/.test(trimmed)) return null;
    return { name: trimmed, next: braced.next };
  }
  const match = /^\\[a-zA-Z@]+/.exec(source.slice(i));
  if (!match) return null;
  return { name: match[0], next: i + match[0].length };
}

/**
 * Extracts user-defined math macros (`\newcommand`, `\renewcommand`,
 * `\providecommand`, and `\DeclareMathOperator`) from LaTeX source into a
 * KaTeX-compatible macro map.
 *
 * Comments and verbatim environments are ignored. Macros with optional default
 * arguments (`\newcommand{\foo}[2][default]{...}`) are skipped because KaTeX's
 * macro map does not model LaTeX optional defaults directly.
 */
export function extractLatexMacros(source: string): LatexMacroMap {
  const masked = maskLatexSource(source);
  const macros: LatexMacroMap = {};

  const pattern =
    /\\(newcommand|renewcommand|providecommand|DeclareMathOperator)(\*?)(?![a-zA-Z@])/g;

  for (const match of masked.matchAll(pattern)) {
    const kind = match[1];
    const starred = match[2] === "*";
    let cursor = match.index + match[0].length;

    const macroName = readMacroName(masked, cursor);
    if (!macroName) continue;
    cursor = skipWhitespace(masked, macroName.next);

    if (kind === "DeclareMathOperator") {
      const body = readBalancedBraces(masked, cursor);
      if (!body) continue;
      const op = starred ? "\\operatorname*" : "\\operatorname";
      macros[macroName.name] = `${op}{${body.value}}`;
      continue;
    }

    // Optional argument count: [n]
    if (masked[cursor] === "[") {
      const argCount = readBrackets(masked, cursor);
      if (!argCount) continue;
      if (!/^\s*\d+\s*$/.test(argCount.value)) continue;
      cursor = skipWhitespace(masked, argCount.next);

      // Optional default argument: [default] -> skip unsupported form.
      if (masked[cursor] === "[") continue;
    }

    const body = readBalancedBraces(masked, cursor);
    if (!body) continue;
    macros[macroName.name] = body.value;
  }

  return macros;
}
