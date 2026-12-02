import type { Tree } from "@lezer/common";
import {
  applyFixes,
  type Config,
  CONFIG_FILENAME,
  type Diagnostic,
  LineIndex,
  type LintConfig,
  rangeOf,
  type RuleLevel,
} from "@texfolia/latex";
import { checkSyntax, parser } from "@texfolia/latex/syntax";

import { LintDocument } from "./document.js";
import type { LintProblem, Rule } from "./rule.js";
import { rules, rulesByCode, unusedSuppression } from "./rules/index.js";
import {
  applySuppressions,
  findSuppressions,
  unusedSuppressions,
} from "./suppressions.js";

export type LintOptions = {
  /** Levels by rule code, such as a `texfolia.toml`'s `[lint.rules]`. */
  rules?: LintConfig["rules"];
  /** Set on each diagnostic: the file, relative to the project root. */
  path?: string;
  /** A tree of the text from `@texfolia/latex/syntax`'s `parser`, if you have one. */
  tree?: Tree;
};

/** A rule's level: the configured one, or its default. */
export function ruleLevel(
  code: string,
  configured?: LintOptions["rules"],
): RuleLevel {
  return configured?.[code] ?? rulesByCode.get(code)?.level ?? "off";
}

/**
 * Lints a LaTeX document and returns its problems in source order: the syntax
 * checks from `@texfolia/latex/syntax`, then every rule that is on, minus
 * what `% texfolia-ignore` comments suppress.
 */
export function lint(text: string, options: LintOptions = {}): Diagnostic[] {
  const tree = options.tree ?? parser.parse(text);
  const document = new LintDocument(text, tree);
  const level = (code: string) => ruleLevel(code, options.rules);
  const path = options.path === undefined ? {} : { path: options.path };

  const toDiagnostic = (rule: Rule, problem: LintProblem): Diagnostic => {
    const severity = level(rule.code) as Diagnostic["severity"];
    const { fix } = problem;
    return {
      source: "lint",
      code: rule.code,
      severity,
      message: problem.message,
      ...path,
      ...rangeOf(document.index, problem.from, problem.to),
      ...(fix && {
        fixes: [
          {
            title: fix.title,
            edits: fix.edits.map((edit) => ({
              ...rangeOf(document.index, edit.from, edit.to),
              text: edit.text,
            })),
            safe: fix.safe,
          },
        ],
      }),
    };
  };

  const found: Diagnostic[] = checkSyntax(text, {
    tree,
    ...path,
    rules: Object.fromEntries(
      ["unmatched-environment", "unmatched-brace", "unmatched-math"].map(
        (code) => [code, level(code)],
      ),
    ),
  });
  for (const rule of rules) {
    if (!rule.check || level(rule.code) === "off") continue;
    rule.check(document, (problem) => found.push(toDiagnostic(rule, problem)));
  }

  const suppressions = findSuppressions(document);
  const diagnostics = applySuppressions(suppressions, found);
  if (level(unusedSuppression.code) !== "off")
    for (const problem of unusedSuppressions(
      document,
      suppressions,
      (code) => rulesByCode.has(code),
      (code) => level(code) !== "off",
    ))
      diagnostics.push(toDiagnostic(unusedSuppression, problem));

  return diagnostics.sort(
    (a, b) =>
      a.line - b.line ||
      (a.column ?? 0) - (b.column ?? 0) ||
      a.code.localeCompare(b.code),
  );
}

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

/**
 * Lints and applies fixes until none apply, at most ten rounds: one fix can
 * reveal another, and overlapping fixes wait for the next round.
 */
export function fix(text: string, options: FixOptions = {}): FixResult {
  let output = text;
  let fixed = 0;
  let diagnostics = lint(output, options);
  for (let round = 0; round < 10; round++) {
    const result = applyFixes(output, diagnostics, { unsafe: options.unsafe });
    if (!result.applied || result.output === output) break;
    output = result.output;
    fixed += result.applied;
    // The caller's tree is for the original text only.
    diagnostics = lint(output, { ...options, tree: undefined });
  }
  return { output, fixed, diagnostics };
}

/** The codes in a `[lint.rules]` table that no rule has. */
export function unknownRules(configured: LintOptions["rules"]): string[] {
  return Object.keys(configured ?? {}).filter((code) => !rulesByCode.has(code));
}

/**
 * `config` warnings for codes in `[lint.rules]` that no rule has, pointing at
 * them in the config's text. The config itself is still used: a rule added in
 * a later version shouldn't stop an older one.
 */
export function lintConfigDiagnostics(
  text: string,
  config: Config,
  path: string = CONFIG_FILENAME,
): Diagnostic[] {
  const unknown = unknownRules(config.lint?.rules);
  if (!unknown.length) return [];
  const index = new LineIndex(text);
  return unknown.map((code) => {
    // Codes are kebab-case, so only "-" needs escaping. The key may be quoted
    // and may sit in an inline table.
    const key = code.replaceAll("-", String.raw`\-`);
    const match = new RegExp(
      String.raw`(?:^|[{,])[ \t]*("${key}"|'${key}'|${key})[ \t]*=`,
      "m",
    ).exec(text);
    const from = match ? match.index + match[0].indexOf(match[1]!) : 0;
    return {
      source: "config",
      code: "unknown-rule",
      severity: "warning",
      message: `lint.rules: No rule is named “${code}”`,
      path,
      ...(match ? rangeOf(index, from, from + match[1]!.length) : { line: 1 }),
    } satisfies Diagnostic;
  });
}
