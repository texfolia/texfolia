import type { SyntaxNode } from "@lezer/common";

import type { Rule } from "../rule.js";

// Operators LaTeX defines as commands, so they're set upright and spaced.
const OPERATORS = new Set([
  "arccos",
  "arcsin",
  "arctan",
  "arg",
  "cos",
  "cosh",
  "cot",
  "coth",
  "csc",
  "deg",
  "det",
  "dim",
  "exp",
  "gcd",
  "hom",
  "inf",
  "ker",
  "lg",
  "lim",
  "liminf",
  "limsup",
  "ln",
  "log",
  "max",
  "min",
  "Pr",
  "sec",
  "sin",
  "sinh",
  "sup",
  "tan",
  "tanh",
]);

/** Whether a node is a sub- or superscript: right after `_` or `^`, or braced after one. */
function isScript(node: SyntaxNode): boolean {
  const target = node.parent?.name === "BracedGroup" ? node.parent : node;
  const before = target.prevSibling;
  return (
    before?.name === "MathOperator" &&
    before.to === target.from &&
    before.from + 1 === before.to
  );
}

export const mathOperator: Rule = {
  code: "math-operator",
  category: "style",
  level: "warning",
  fix: "safe",
  description:
    "Finds operators such as sin, log and max typed as plain letters in math, which LaTeX sets in italics as a product of variables (ChkTeX 35).",
  check(document, report) {
    for (const { node, text } of document.mathTokens) {
      if (node.name !== "Text" || !OPERATORS.has(text)) continue;
      // `x_{max}` is a label, not the operator.
      if (isScript(node)) continue;
      report({
        from: node.from,
        to: node.to,
        message: `Use \\${text}; plain ${text} is set in italics as a product of variables`,
        fix: {
          title: `Use \\${text}`,
          edits: [{ from: node.from, to: node.from, text: "\\" }],
          safe: true,
        },
      });
    }
  },
};

export const scriptBraces: Rule = {
  code: "script-braces",
  category: "suspicious",
  level: "warning",
  fix: "safe",
  description:
    "Finds ^ or _ followed by several digits without braces, such as 10^10, where only the first digit is raised or lowered (ChkTeX 25). Letters are left alone: x_ij is often meant as x_i j.",
  check(document, report) {
    for (const { node, text } of document.mathTokens) {
      if (node.name !== "MathOperator" || (text !== "^" && text !== "_"))
        continue;
      const next = node.nextSibling;
      if (next?.name !== "Number" || next.from !== node.to) continue;
      if (next.to - next.from < 2) continue;
      const digits = document.text.slice(next.from, next.to);
      const [position, verb] =
        text === "^" ? ["raised", "raise"] : ["lowered", "lower"];
      report({
        from: node.from,
        to: next.to,
        message: `Only “${digits[0]}” is ${position}; write ${text}{${digits}} to ${verb} all of it`,
        fix: {
          title: `Write ${text}{${digits}}`,
          edits: [
            { from: next.from, to: next.from, text: "{" },
            { from: next.to, to: next.to, text: "}" },
          ],
          safe: true,
        },
      });
    }
  },
};

export const displayMathDollars: Rule = {
  code: "display-math-dollars",
  category: "deprecated",
  level: "warning",
  fix: "safe",
  description:
    "Finds display math in $$ … $$, which is plain TeX and spaces equations inconsistently in LaTeX; \\[ … \\] is LaTeX's (ChkTeX 45, l2tabu).",
  check(document, report) {
    for (const node of document.displayMath) {
      const open = node.firstChild;
      const close = node.lastChild;
      if (open?.name !== "DoubleDollar" || close?.name !== "DoubleDollar")
        continue;
      if (open.from === close.from || close.to - close.from !== 2) continue;
      report({
        from: open.from,
        to: open.to,
        message:
          "Use \\[ … \\] for display math; $$ is plain TeX and spaces equations inconsistently",
        fix: {
          title: "Use \\[ … \\]",
          edits: [
            { from: open.from, to: open.to, text: "\\[" },
            { from: close.from, to: close.to, text: "\\]" },
          ],
          safe: true,
        },
      });
    }
  },
};
