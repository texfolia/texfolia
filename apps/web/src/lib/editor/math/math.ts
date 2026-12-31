import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { MATH_ENVS } from "@texfolia/codemirror-lang-latex";
import { parseSyntax, type SyntaxNode as LatexNode } from "@texfolia/lint";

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

const definitions = new Set([
  "newcommand",
  "renewcommand",
  "providecommand",
  "DeclareMathOperator",
]);
const definesMacros = new RegExp(`\\\\(?:${[...definitions].join("|")})`);
const spacing = new Set(["space", "newline", "comment"]);

/**
 * The macros the source defines, for the math renderer. In a browser,
 * `initLint` from `@texfolia/lint` has to finish first.
 */
export function extractLatexMacros(source: string): LatexMacroMap {
  const macros: LatexMacroMap = {};
  // Parsing a long chapter takes far longer than seeing that it defines none.
  if (!definesMacros.test(source)) return macros;
  const visit = (nodes: readonly LatexNode[]) => {
    for (const [index, node] of nodes.entries()) {
      if (node.kind !== "command" || !definitions.has(node.name)) {
        visit(node.children);
        continue;
      }
      // Arguments after a space are siblings, not children.
      const [first, ...others] = [
        ...node.children,
        ...nodes.slice(index + 1, index + 8),
      ].filter(({ kind }) => !spacing.has(kind));
      const name = first?.kind === "group" ? first.children[0] : first;
      if (!first || name?.kind !== "command") continue;
      // `\newcommand\name{...}` makes the rest arguments of `\name`.
      const rest = name === first ? [...name.children, ...others] : others;
      const at = rest.findIndex(({ kind }) => kind === "group");
      const body = rest[at];
      // KaTeX has no optional arguments, so only `[1]` may come between.
      const between = rest
        .slice(0, Math.max(at, 0))
        .map(({ from, to }) => source.slice(from, to))
        .join("");
      if (!body || !/^\s*(?:\[\s*\d+\s*\]\s*)?$/.test(between)) continue;
      const text = source.slice(body.inner.from, body.inner.to);
      const starred = source[node.from + node.name.length + 1] === "*";
      macros[`\\${name.name}`] =
        node.name === "DeclareMathOperator"
          ? `\\operatorname${starred ? "*" : ""}{${text}}`
          : text;
    }
  };
  visit(parseSyntax(source));
  return macros;
}
