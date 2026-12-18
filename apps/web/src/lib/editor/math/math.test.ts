import { describe, expect, test } from "bun:test";

import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { latex } from "@texfolia/codemirror-lang-latex";

import { extractLatexMacros, findMathRanges, mathRangeAt } from "./math";

// Creating a state only parses for a few milliseconds, which a cold CI runner
// can spend before reaching the end of the document, so finish the parse.
function createState(doc: string) {
  const state = EditorState.create({
    doc,
    extensions: [latex({ enableAutocomplete: false })],
  });
  if (!ensureSyntaxTree(state, doc.length, 5000))
    throw new Error("Parser did not finish");
  // A transaction publishes the completed parse to the immutable editor state.
  return state.update({}).state;
}

describe("findMathRanges", () => {
  test("finds inline math with $...$ and \\(...\\)", () => {
    const doc = String.raw`Energy is $E = mc^2$ and momentum is \(p = mv\).`;
    const ranges = findMathRanges(createState(doc));

    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toMatchObject({
      displayMode: false,
      delimiter: "$",
      tex: "E = mc^2",
    });
    expect(doc.slice(ranges[0]!.from, ranges[0]!.to)).toBe("$E = mc^2$");

    expect(ranges[1]).toMatchObject({
      displayMode: false,
      delimiter: "\\(",
      tex: "p = mv",
    });
    expect(doc.slice(ranges[1]!.from, ranges[1]!.to)).toBe(
      String.raw`\(p = mv\)`,
    );
  });

  test("finds display math with $$...$$ and \\[...\\]", () => {
    const doc = [
      "First:",
      "$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$",
      "Second:",
      "\\[",
      "  \\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}",
      "\\]",
    ].join("\n");
    const ranges = findMathRanges(createState(doc));

    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toMatchObject({
      displayMode: true,
      delimiter: "$$",
      tex: String.raw`\int_0^1 x^2\,dx = \frac{1}{3}`,
    });
    expect(ranges[1]).toMatchObject({
      displayMode: true,
      delimiter: "\\[",
      tex: "\n  \\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}\n",
    });
  });

  test("finds equation, align, gather, and starred math environments", () => {
    const doc = [
      "\\begin{equation}",
      "  a^2 + b^2 = c^2",
      "\\end{equation}",
      "\\begin{equation*}",
      "  e^{i\\pi} + 1 = 0",
      "\\end{equation*}",
      "\\begin{align}",
      "  x &= 1 \\\\",
      "  y &= 2",
      "\\end{align}",
      "\\begin{align*}",
      "  u &= v",
      "\\end{align*}",
      "\\begin{gather*}",
      "  p = q",
      "\\end{gather*}",
      "\\begin{multline}",
      "  a + b \\\\ + c",
      "\\end{multline}",
    ].join("\n");
    const ranges = findMathRanges(createState(doc));

    expect(ranges.map((r) => r.environment)).toEqual([
      "equation",
      "equation*",
      "align",
      "align*",
      "gather*",
      "multline",
    ]);

    for (const range of ranges) {
      expect(range.displayMode).toBe(true);
      expect(range.delimiter).toBe("environment");
      expect(range.tex).toBe(doc.slice(range.from, range.to));
    }
  });

  test("unwraps math and displaymath environments with appropriate displayMode", () => {
    const doc = [
      "Inline \\begin{math}x + 1\\end{math} and",
      "\\begin{displaymath}y + 2\\end{displaymath}",
    ].join("\n");
    const ranges = findMathRanges(createState(doc));

    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toMatchObject({
      displayMode: false,
      delimiter: "environment",
      environment: "math",
      tex: "x + 1",
    });
    expect(ranges[1]).toMatchObject({
      displayMode: true,
      delimiter: "environment",
      environment: "displaymath",
      tex: "y + 2",
    });
  });

  test("keeps nested math environments inside their enclosing math range", () => {
    const doc = [
      "\\begin{equation}",
      "\\begin{split}",
      "  f(x) &= \\begin{cases} 1 & x > 0 \\\\ 0 & x \\le 0 \\end{cases}",
      "\\end{split}",
      "\\end{equation}",
    ].join("\n");
    const ranges = findMathRanges(createState(doc));

    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toMatchObject({
      displayMode: true,
      delimiter: "environment",
      environment: "equation",
      tex: doc,
    });
  });

  test("ignores comments, verbatim blocks, non-math environments, and escaped dollars", () => {
    const doc = [
      "\\begin{document}",
      "Price is \\$5 and \\$10.",
      "% $commented = 1$",
      "\\verb|$verbatim = 2$|",
      "\\begin{verbatim}",
      "\\begin{equation}not math\\end{equation}",
      "\\end{verbatim}",
      "\\begin{itemize}\\item Real $x = 3$\\end{itemize}",
      "\\end{document}",
    ].join("\n");
    const ranges = findMathRanges(createState(doc));

    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toMatchObject({
      displayMode: false,
      delimiter: "$",
      tex: "x = 3",
    });
  });

  test("ignores empty or unclosed math delimiters", () => {
    const doc = [
      "Empty $ $ and \\[  \\] and \\begin{equation}  \\end{equation}.",
      "Unclosed \\begin{equation} x = 1",
    ].join("\n");
    const ranges = findMathRanges(createState(doc));

    expect(ranges).toHaveLength(0);
  });
});

describe("mathRangeAt", () => {
  test("resolves the enclosing math range at any interior offset", () => {
    const doc = "Before $x^2 + y^2$ after";
    const state = createState(doc);
    const start = doc.indexOf("$");
    const end = doc.lastIndexOf("$") + 1;

    expect(mathRangeAt(state, start - 1)).toBeNull();
    expect(mathRangeAt(state, start)?.tex).toBe("x^2 + y^2");
    expect(mathRangeAt(state, start + 3)?.tex).toBe("x^2 + y^2");
    expect(mathRangeAt(state, end)?.tex).toBe("x^2 + y^2");
    expect(mathRangeAt(state, end + 1)).toBeNull();

    // Strict mode excludes outer boundaries so typing prose after `$` dismisses preview.
    expect(mathRangeAt(state, start, { strict: true })).toBeNull();
    expect(mathRangeAt(state, start + 1, { strict: true })?.tex).toBe(
      "x^2 + y^2",
    );
    expect(mathRangeAt(state, end - 1, { strict: true })?.tex).toBe(
      "x^2 + y^2",
    );
    expect(mathRangeAt(state, end, { strict: true })).toBeNull();
  });

  test("returns the outermost range when cursor is inside a nested environment", () => {
    const doc = [
      "\\begin{align*}",
      "  M &= \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}",
      "\\end{align*}",
    ].join("\n");
    const state = createState(doc);
    const pos = doc.indexOf("1 & 2");

    const range = mathRangeAt(state, pos, { strict: true });

    expect(range).not.toBeNull();
    expect(range?.environment).toBe("align*");
    expect(range?.from).toBe(0);
    expect(range?.to).toBe(doc.length);
  });
});

describe("extractLatexMacros", () => {
  test("extracts newcommand, renewcommand, providecommand, and DeclareMathOperator", () => {
    const source = [
      "\\newcommand{\\R}{\\mathbb{R}}",
      "\\newcommand*{\\norm}[1]{\\left\\|#1\\right\\|}",
      "\\renewcommand\\vec[1]{\\mathbf{#1}}",
      "\\providecommand{\\inner}[2]{\\langle #1, #2 \\rangle}",
      "\\DeclareMathOperator{\\Tr}{Tr}",
      "\\DeclareMathOperator*{\\argmax}{arg\\,max}",
      "% \\newcommand{\\ignored}{commented}",
      "\\newcommand{\\withdefault}[2][x]{#1 + #2}",
    ].join("\n");

    expect(extractLatexMacros(source)).toEqual({
      "\\R": "\\mathbb{R}",
      "\\norm": "\\left\\|#1\\right\\|",
      "\\vec": "\\mathbf{#1}",
      "\\inner": "\\langle #1, #2 \\rangle",
      "\\Tr": "\\operatorname{Tr}",
      "\\argmax": "\\operatorname*{arg\\,max}",
    });
  });
});
