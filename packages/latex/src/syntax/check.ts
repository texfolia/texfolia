import type { Tree } from "@lezer/common";

import type { RuleLevel } from "../config.js";
import { type Diagnostic, LineIndex, rangeOf } from "../diagnostics.js";
import { parser } from "./parser.js";

/** The codes of the problems `checkSyntax` finds. */
export const syntaxCodes = [
  "unmatched-environment",
  "unmatched-brace",
  "unmatched-math",
] as const;
export type SyntaxCode = (typeof syntaxCodes)[number];

export type CheckSyntaxOptions = {
  /** A tree of `text` from this package's `parser`, if you already have one. */
  tree?: Tree;
  /** Set on each diagnostic. */
  path?: string;
  /**
   * Levels by code, such as a `texfolia.toml`'s `[lint.rules]`. Codes not
   * listed are errors; other rules' codes are ignored.
   */
  rules?: Readonly<Partial<Record<string, RuleLevel>>>;
};

type Open = { name: string; from: number; to: number };

const SKIP_NODES = new Set([
  "Comment",
  "InlineVerbatim",
  "VerbatimContent",
  "EscapedChar",
]);

/**
 * Finds unbalanced `\begin`/`\end` environments, `{}` braces and math
 * delimiters in a LaTeX document, skipping comments, escapes, `\verb|...|`
 * and verbatim environments.
 */
export function checkSyntax(
  text: string,
  options: CheckSyntaxOptions = {},
): Diagnostic[] {
  const tree = options.tree ?? parser.parse(text);
  const level = (code: SyntaxCode) => options.rules?.[code] ?? "error";
  const checkEnvironments = level("unmatched-environment") !== "off";
  const checkBraces = level("unmatched-brace") !== "off";
  const checkMath = level("unmatched-math") !== "off";
  const slice = (from: number, to: number) => text.slice(from, to);

  let index: LineIndex | undefined;
  const diagnostics: Diagnostic[] = [];
  const report = (
    code: SyntaxCode,
    from: number,
    to: number,
    message: string,
  ) => {
    const severity = level(code);
    if (severity === "off") return;
    index ??= new LineIndex(text);
    diagnostics.push({
      source: "syntax",
      code,
      severity,
      message,
      ...(options.path === undefined ? {} : { path: options.path }),
      ...rangeOf(index, from, to),
    });
  };

  const envStack: Open[] = [];
  const braceStack: number[] = [];
  // Open math, innermost last. Math can open again inside a group in math, as
  // in `\(\text{3$\times$3}\)`; `depth` is the group it opened in.
  const mathStack: (Open & { depth: number })[] = [];
  let depth = 0;
  const unclosedMath = (open: Open) =>
    report(
      "unmatched-math",
      open.from,
      open.to,
      `Unclosed math delimiter ${open.name}`,
    );

  function endEnvironment(name: string, from: number, to: number) {
    if (!checkEnvironments) return;
    const top = envStack.at(-1);
    if (!top) {
      report(
        "unmatched-environment",
        from,
        to,
        `Unexpected \\end{${name}} without matching \\begin`,
      );
    } else if (top.name === name) {
      envStack.pop();
    } else {
      const match = envStack.findLastIndex((entry) => entry.name === name);
      if (match === -1) {
        report(
          "unmatched-environment",
          from,
          to,
          `Mismatched \\end{${name}}; expected \\end{${top.name}}`,
        );
        return;
      }
      while (envStack.length - 1 > match) {
        const unclosed = envStack.pop()!;
        report(
          "unmatched-environment",
          unclosed.from,
          unclosed.to,
          `Unclosed environment “${unclosed.name}”`,
        );
      }
      envStack.pop();
    }
  }

  tree.iterate({
    enter(ref) {
      if (SKIP_NODES.has(ref.name)) return false;
      // Skip zero-width synthetic tokens inserted by Lezer error recovery.
      if (ref.from === ref.to) return;

      switch (ref.name) {
        case "BeginEnv":
        case "BeginMathEnv":
        case "BeginVerbatimEnv": {
          const name = environmentName(slice, ref.node);
          if (checkEnvironments && name)
            envStack.push({ name, from: ref.from, to: ref.to });
          // Braces around the environment name are part of the directive itself.
          return false;
        }

        case "EndEnv": {
          const name = environmentName(slice, ref.node);
          if (name) endEnvironment(name, ref.from, ref.to);
          return false;
        }

        case "EndCommand": {
          // Orphan `\end{...}` at top level sits inside an error node rather than EndEnv.
          const parent = ref.node.parent;
          if (parent && parent.name !== "EndEnv") {
            const after = slice(ref.to, Math.min(text.length, ref.to + 80));
            const match = /^[ \t]*\{([^}\n]+)\}/.exec(after);
            if (match)
              endEnvironment(
                match[1]!.trim(),
                ref.from,
                ref.to + match[0].length,
              );
          }
          return false;
        }

        case "{": {
          if (checkBraces) {
            const isOrphanEndBrace =
              ref.node.parent?.name === "⚠" &&
              ref.node.prevSibling?.name === "EndCommand";
            if (!isOrphanEndBrace) braceStack.push(ref.from);
          }
          return;
        }

        case "}": {
          if (checkBraces) {
            const isOrphanEndBrace =
              ref.node.parent?.name === "⚠" &&
              ref.node.prevSibling?.prevSibling?.prevSibling?.name ===
                "EndCommand";
            if (isOrphanEndBrace) return;
            if (braceStack.length === 0)
              report(
                "unmatched-brace",
                ref.from,
                ref.to,
                "Unmatched closing brace “}”",
              );
            else braceStack.pop();
          }
          return;
        }

        case "OpenInlineMath":
        case "OpenDisplayMath": {
          if (!checkMath) return;
          const delim = ref.name === "OpenInlineMath" ? "\\(" : "\\[";
          const openMath = mathStack.at(-1);
          if (openMath?.depth === depth)
            report(
              "unmatched-math",
              ref.from,
              ref.to,
              `Nested math delimiter ${delim} inside unclosed ${openMath.name}`,
            );
          else
            mathStack.push({ name: delim, from: ref.from, to: ref.to, depth });
          return;
        }

        case "CloseInlineMath":
        case "CloseDisplayMath": {
          if (!checkMath) return;
          const closeChar = ref.name === "CloseInlineMath" ? ")" : "]";
          const expected = ref.name === "CloseInlineMath" ? "\\(" : "\\[";
          const openMath = mathStack.at(-1);
          if (openMath?.depth !== depth) {
            report(
              "unmatched-math",
              ref.from,
              ref.to,
              `Unexpected closing math delimiter \\${closeChar}`,
            );
          } else {
            if (openMath.name !== expected)
              report(
                "unmatched-math",
                ref.from,
                ref.to,
                `Mismatched math delimiter: expected closing for ${openMath.name}, found \\${closeChar}`,
              );
            mathStack.pop();
          }
          return;
        }

        case "SingleDollar":
        case "DoubleDollar": {
          if (!checkMath) return;
          const delim = ref.name === "DoubleDollar" ? "$$" : "$";
          const openMath = mathStack.at(-1);
          if (openMath?.depth !== depth) {
            mathStack.push({ name: delim, from: ref.from, to: ref.to, depth });
          } else {
            if (openMath.name !== delim)
              report(
                "unmatched-math",
                ref.from,
                ref.to,
                `Mismatched math delimiter: expected ${openMath.name}, found ${delim}`,
              );
            mathStack.pop();
          }
          return;
        }

        case "BracedGroup":
          depth++;
          return;
      }
    },
    leave(ref) {
      if (ref.name !== "BracedGroup" || ref.from === ref.to) return;
      // Math opened in the group and not closed in it is unclosed.
      while (mathStack.at(-1)?.depth === depth) unclosedMath(mathStack.pop()!);
      depth--;
    },
  });

  for (const unclosed of envStack)
    report(
      "unmatched-environment",
      unclosed.from,
      unclosed.to,
      `Unclosed environment “${unclosed.name}”`,
    );
  for (const from of braceStack)
    report("unmatched-brace", from, from + 1, "Unclosed brace “{”");
  for (const open of mathStack) unclosedMath(open);

  return diagnostics;
}

function environmentName(
  slice: (from: number, to: number) => string,
  node: { getChild: (name: string) => { from: number; to: number } | null },
): string | null {
  const name = node.getChild("EnvName");
  if (!name || name.from === name.to) return null;
  return slice(name.from, name.to).trim();
}
