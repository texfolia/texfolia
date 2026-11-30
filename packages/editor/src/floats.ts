import { EditorSelection, type StateCommand } from "@codemirror/state";

import type { TableAlign, TableRuleStyle } from "./table.js";

/**
 * A float placement specifier, such as `"htbp"`, `"H"` or `""` for none. `H`
 * comes from the `float` package and can't be combined with other letters.
 */
export type FloatPlacement = string;

export const defaultFloatPlacement = "htbp";
export const defaultFigureWidth = "0.8\\linewidth";

/** Text to insert, with where the cursor goes and the packages it needs. */
export type LatexSnippet = {
  text: string;
  /** Offset into `text` where typing continues. */
  cursor: number;
  /** Packages the snippet needs, in the order they should be suggested. */
  packages: string[];
};

type FloatOptions = {
  caption?: string;
  label?: string;
  placement?: FloatPlacement;
  /** `figure*` or `table*`, which spans both columns. */
  starred?: boolean;
  /** Indentation inside the environment. Defaults to two spaces. */
  indent?: string;
};

export type FigureOptions = FloatOptions & {
  /** Graphics path as `\includegraphics` takes it; empty leaves the cursor there. */
  path?: string;
  /** A length such as `0.8\linewidth` or `6cm`; empty keeps the natural size. */
  width?: string;
  centering?: boolean;
};

export type TableSnippetOptions = FloatOptions & {
  rows: number;
  columns: number;
  /** Whether the first row is a header, ruled off from the body. */
  header?: boolean;
  align?: TableAlign;
  rules?: TableRuleStyle;
  centering?: boolean;
};

const placementPattern = /^(?:!?[htbp]{1,4}|H)$/;

/** Whether `placement` is a placement specifier LaTeX accepts. */
export function validFloatPlacement(placement: string, starred = false) {
  if (placement === "") return true;
  if (!placementPattern.test(placement)) return false;
  const letters = placement.replace("!", "");
  // Two-column floats can't go here or at the bottom of a page.
  if (starred && /[Hhb]/.test(letters)) return false;
  return new Set(letters).size === letters.length;
}

const lengthPattern =
  /^(?:(?:\d+(?:\.\d*)?|\.\d+)?\\(?:linewidth|textwidth|columnwidth|textheight|paperwidth)|(?:\d+(?:\.\d*)?|\.\d+)\s*(?:cm|mm|in|pt|bp|pc|em|ex|dd|cc|sp))$/;

/** Whether `width` is a TeX length the figure form accepts. */
export function validLength(width: string) {
  return lengthPattern.test(width.trim());
}

/** Whether braces in `text` close in order, ignoring escaped ones. */
function balancedBraces(text: string) {
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === "\\") index++;
    else if (character === "{") depth++;
    else if (character === "}" && --depth < 0) return false;
  }
  return depth === 0;
}

const captionEscapes: Record<string, string> = {
  "%": "\\%",
  "&": "\\&",
  "#": "\\#",
  _: "\\_",
  "^": "\\textasciicircum{}",
};

/**
 * Makes a caption typed as text safe to compile. Commands, groups and `$…$`
 * math are kept as LaTeX, so `\emph{a}` and `$x_1$` still work, while `%`,
 * `&`, `#`, `_` and `^` outside math are escaped.
 */
export function latexCaption(caption: string) {
  let result = "";
  let math = false;
  for (let index = 0; index < caption.length; index++) {
    const character = caption[index]!;
    if (character === "\\") {
      result += caption.slice(index, index + 2);
      index++;
    } else if (character === "$") {
      math = !math;
      result += character;
    } else if (!math && character in captionEscapes) {
      result += captionEscapes[character];
    } else if (character === "\n" || character === "\r") {
      result += " ";
    } else {
      result += character;
    }
  }
  return result.trim();
}

/** Why a caption can't be inserted as typed, or `undefined`. */
export function captionProblem(caption: string) {
  if (!balancedBraces(caption)) return "Braces in the caption don't match.";
  const dollars = caption.replaceAll(/\\./g, "").split("$").length - 1;
  if (dollars % 2) return "Math in the caption is missing a closing $.";
  return undefined;
}

/** Characters LaTeX labels may hold without trouble in `\ref` and hyperref. */
const labelPattern = /^[A-Za-z0-9:._\-/+]+$/;

/** Whether `label` can be used in `\label{…}` and `\ref{…}`. */
export function validLabel(label: string) {
  return labelPattern.test(label);
}

/** A label such as `fig:growth-by-region` made from a caption. */
export function labelFromCaption(prefix: "fig" | "tab", caption: string) {
  const words = caption
    .replaceAll(/\$[^$]*\$/g, " ")
    .replaceAll(/\\[A-Za-z]+\*?/g, " ")
    .normalize("NFKD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let slug = "";
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > 32 && slug) break;
    slug = next.slice(0, 32);
  }
  return slug ? `${prefix}:${slug}` : "";
}

/** `label`, or the first `label-2`, `label-3`, … not in `taken`. */
export function uniqueLabel(label: string, taken: Iterable<string>) {
  const used = new Set(taken);
  if (!used.has(label)) return label;
  const stem = label.replace(/-\d+$/, "");
  for (let suffix = 2; ; suffix++) {
    const candidate = `${stem}-${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** The path `\includegraphics` needs for a project file, from the main file's folder. */
export function graphicsPath(imagePath: string, mainPath?: string) {
  const from = (mainPath ?? "").split("/").slice(0, -1);
  const to = imagePath.split("/");
  let shared = 0;
  while (
    shared < from.length &&
    shared < to.length - 1 &&
    from[shared] === to[shared]
  )
    shared++;
  return [...from.slice(shared).map(() => ".."), ...to.slice(shared)].join("/");
}

function placementSuffix(placement: string) {
  return placement ? `[${placement}]` : "";
}

function floatPackages(placement: string) {
  return placement === "H" ? ["float"] : [];
}

const cursorMarker = "\u0000";

/** Joins lines and finds where the cursor marker landed. */
function joinLines(lines: string[]): { text: string; cursor: number } {
  const text = lines.join("\n");
  const cursor = text.indexOf(cursorMarker);
  if (cursor === -1) return { text, cursor: text.length };
  return { text: text.replace(cursorMarker, ""), cursor };
}

/**
 * A `figure` environment around `\includegraphics`. Without a path, the
 * cursor waits in its braces, where path completion offers project images.
 */
export function figureSnippet({
  path = "",
  caption = "",
  label = "",
  placement = defaultFloatPlacement,
  width = defaultFigureWidth,
  centering = true,
  starred = false,
  indent = "  ",
}: FigureOptions = {}): LatexSnippet {
  const environment = starred ? "figure*" : "figure";
  const size = width.trim() ? `[width=${width.trim()}]` : "";
  const target = path.trim() || cursorMarker;
  const lines = [
    `\\begin{${environment}}${placementSuffix(placement)}`,
    ...(centering ? [`${indent}\\centering`] : []),
    `${indent}\\includegraphics${size}{${target}}`,
    ...(caption.trim() ? [`${indent}\\caption{${latexCaption(caption)}}`] : []),
    ...(label.trim() ? [`${indent}\\label{${label.trim()}}`] : []),
    `\\end{${environment}}`,
  ];
  return {
    ...joinLines(lines),
    packages: ["graphicx", ...floatPackages(placement)],
  };
}

/**
 * A `table` environment holding an empty `tabular`, with the caption above as
 * booktabs recommends and the cursor in the first cell.
 */
export function tableSnippet({
  rows,
  columns,
  header = true,
  align = "l",
  rules = "booktabs",
  caption = "",
  label = "",
  placement = defaultFloatPlacement,
  centering = true,
  starred = false,
  indent = "  ",
}: TableSnippetOptions): LatexSnippet {
  const rowCount = Math.max(1, Math.floor(rows));
  const columnCount = Math.max(1, Math.floor(columns));
  const environment = starred ? "table*" : "table";
  const booktabs = rules === "booktabs";
  const rule = {
    top: booktabs ? "\\toprule" : "\\hline",
    mid: booktabs ? "\\midrule" : "\\hline",
    bottom: booktabs ? "\\bottomrule" : "\\hline",
  };
  const inner = indent + indent;
  const row = (first: boolean) =>
    `${inner}${first ? cursorMarker : ""}${" &".repeat(columnCount - 1)} \\\\`;
  const body: string[] = [];
  for (let index = 0; index < rowCount; index++) {
    body.push(row(index === 0));
    if (index === 0 && header && rowCount > 1) body.push(`${inner}${rule.mid}`);
  }
  const lines = [
    `\\begin{${environment}}${placementSuffix(placement)}`,
    ...(centering ? [`${indent}\\centering`] : []),
    ...(caption.trim() ? [`${indent}\\caption{${latexCaption(caption)}}`] : []),
    ...(label.trim() ? [`${indent}\\label{${label.trim()}}`] : []),
    `${indent}\\begin{tabular}{${align.repeat(columnCount)}}`,
    `${inner}${rule.top}`,
    ...body,
    `${inner}${rule.bottom}`,
    `${indent}\\end{tabular}`,
    `\\end{${environment}}`,
  ];
  return {
    ...joinLines(lines),
    packages: [...(booktabs ? ["booktabs"] : []), ...floatPackages(placement)],
  };
}

/**
 * Replaces the main selection with `snippet` in one transaction, so a single
 * undo removes it. The snippet starts and ends on lines of its own, takes the
 * indentation of the line it lands on, and leaves the cursor at its marker.
 */
export function insertLatexSnippet(snippet: LatexSnippet): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const { from, to } = state.selection.main;
    const startLine = state.doc.lineAt(from);
    const endLine = state.doc.lineAt(to);
    const before = startLine.text.slice(0, from - startLine.from);
    const after = endLine.text.slice(to - endLine.from);
    const blankBefore = /^\s*$/.test(before);
    const lineIndent = /^\s*/.exec(before)?.[0] ?? "";
    const lineBreak = state.lineBreak;
    // The marker rides along through indentation and line breaks.
    const body = (
      snippet.text.slice(0, snippet.cursor) +
      cursorMarker +
      snippet.text.slice(snippet.cursor)
    )
      .split("\n")
      .map((line, index) => (index && line ? lineIndent + line : line))
      .join(lineBreak);
    const lead = blankBefore ? "" : lineBreak + lineIndent;
    const trail = after.trim() ? lineBreak + lineIndent : "";
    const marked = lead + body + trail;
    const cursor = marked.indexOf(cursorMarker);
    dispatch(
      state.update({
        changes: { from, to, insert: marked.replace(cursorMarker, "") },
        selection: EditorSelection.cursor(from + cursor),
        userEvent: "input.insert",
        scrollIntoView: true,
      }),
    );
    return true;
  };
}
